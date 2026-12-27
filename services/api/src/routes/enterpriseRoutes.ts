/**
 * Stages 8–11 Centralized Enterprise Route Handler (Pure Web Standard).
 * Covers:
 *   - Stage 8: Admin Backend API, analytics, refunds, coupons, wallets, tickets, staff, CSV export
 *   - Stage 9: Account Security Center (safe user projection, session revoke, alerts, retention prune)
 *   - Stage 10: Sandboxed Website Builder, themes, drafts, publish, rollback, CSP preview HTML
 *   - Stage 11: Reseller Hub & API-key authenticated catalog/order endpoints
 */

import type { AuthRepository } from '../auth/store';
import type { UserRecord } from '../auth/types';
import {
  constantTimeEqual,
  decryptDigitalCode,
  generateRandomKeyBase64Url,
  sha256Hex,
} from '../crypto';
import type { CustomerRepository } from '../db/customerRepository';
import type { EnterpriseRepository } from '../db/enterpriseRepository';
import type { OrderRepository } from '../db/ordersRepository';
import type { MarketplaceRepository } from '../db/repository';
import {
  DEFAULT_STORE_SETTINGS,
  DEFAULT_THEME_CONFIG,
  THEME_TEMPLATES,
  buildCsvDocument,
  buildSandboxedPreviewHtml,
  computeResellerUnitPriceCents,
  isSeasonalEventId,
  sanitizeCustomCss,
  validateApiKeyScopes,
  validateCouponCreateInput,
  validateResellerApplyInput,
  validateRolesList,
  validateSecurityNotificationInput,
  validateThemeConfig,
  type ResellerStatus,
  type ResellerTier,
  type StoreSettings,
} from '../enterprise';
import {
  AppError,
  badRequest,
  conflict,
  forbidden,
  notFound,
  unauthorized,
  validationError,
} from '../errors';
import { jsonResponse, readJsonBody } from '../middleware';
import { normalizeOrderItemsInput } from '../orders';
import { requirePermission } from '../rbac';
import type { AccountStatus, AuthContext, RoleName, WorkerEnv } from '../types';
import { isPlainObject, parsePositiveInt } from '../validation';
import type { TicketStatus } from '../customer';

export interface EnterpriseRouteDeps {
  request: Request;
  method: string;
  pathname: string;
  url: URL;
  headers: Headers;
  requestId: string;
  env: WorkerEnv;
  repo: MarketplaceRepository;
  authRepo?: AuthRepository;
  orderRepo?: OrderRepository;
  customerRepo?: CustomerRepository;
  enterpriseRepo?: EnterpriseRepository;
  resolveAuth: (request: Request) => Promise<AuthContext | null>;
  getVaultKeys: () => { encryptionKey: string; hmacKey: string };
  onTokenDispatch?: (dispatch: {
    type: 'email_verify' | 'password_reset';
    email: string;
    rawToken: string;
  }) => void | Promise<void>;
}

const VALID_ACCOUNT_STATUSES = new Set<AccountStatus>(['ACTIVE', 'SUSPENDED', 'BANNED', 'LOCKED']);
const VALID_TICKET_STATUSES = new Set<TicketStatus>(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED']);
const VALID_RESELLER_STATUSES = new Set<ResellerStatus>([
  'PENDING',
  'APPROVED',
  'REJECTED',
  'SUSPENDED',
]);
const VALID_RESELLER_TIERS = new Set<ResellerTier>(['STANDARD', 'SILVER', 'GOLD', 'ENTERPRISE']);

const TIER_DEFAULT_DISCOUNT_BPS: Record<ResellerTier, number> = {
  STANDARD: 500,
  SILVER: 800,
  GOLD: 1200,
  ENTERPRISE: 1600,
};

const TIER_DEFAULT_COMMISSION_BPS: Record<ResellerTier, number> = {
  STANDARD: 300,
  SILVER: 450,
  GOLD: 600,
  ENTERPRISE: 800,
};

/** Safe user projection — explicitly omits passwordHash and raw credentials. */
function projectSafeUser(user: UserRecord, roles: RoleName[]) {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    status: user.status,
    roles,
    emailVerifiedAt: user.emailVerifiedAt,
    mfaEnabled: user.mfaEnabled,
    failedLoginAttempts: user.failedLoginAttempts,
    lockedUntil: user.lockedUntil,
    lastLoginAt: user.lastLoginAt,
    lastLoginIp: user.lastLoginIp,
    approxLocation: user.approxLocation,
    lastLoginDevice: user.lastLoginDevice,
    lastBrowser: user.lastBrowser,
    lastOs: user.lastOs,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

function csvDownloadResponse(filename: string, csv: string, baseHeaders: Headers): Response {
  const headers = new Headers(baseHeaders);
  headers.set('Content-Type', 'text/csv; charset=utf-8');
  headers.set('Content-Disposition', `attachment; filename="${filename}"`);
  headers.set('Cache-Control', 'no-store');
  headers.set('X-Content-Type-Options', 'nosniff');
  return new Response(csv, { status: 200, headers });
}

async function readStoreSettings(repo: MarketplaceRepository): Promise<StoreSettings> {
  const saved = await repo.getSystemSetting('store_settings');
  if (saved && isPlainObject(saved.value)) {
    return { ...DEFAULT_STORE_SETTINGS, ...(saved.value as Partial<StoreSettings>) };
  }
  return { ...DEFAULT_STORE_SETTINGS };
}

/**
 * Resolves either a hashed Reseller API key (`Authorization: Bearer nkr_...`)
 * or a signed-in approved reseller / admin session.
 */
async function resolveResellerAuth(
  deps: EnterpriseRouteDeps,
  requiredScope: 'catalog:read' | 'orders:create' | 'orders:read',
): Promise<{
  viaApiKey: boolean;
  userId: string;
  resellerId: string | null;
  discountBps: number;
  roles: RoleName[];
}> {
  const { request, enterpriseRepo, authRepo, resolveAuth } = deps;
  if (!enterpriseRepo) {
    throw new AppError(503, 'INTERNAL_ERROR', 'Enterprise repository is not configured');
  }

  const authHeader = request.headers.get('Authorization') ?? '';
  if (authHeader.startsWith('Bearer nkr_')) {
    const rawKey = authHeader.slice('Bearer '.length).trim();
    const keyHash = await sha256Hex(rawKey);
    const keyRecord = await enterpriseRepo.getApiKeyByHash(keyHash);
    if (!keyRecord || keyRecord.revokedAt) {
      throw unauthorized('Invalid or revoked reseller API key');
    }
    if (!keyRecord.scopes.includes(requiredScope)) {
      throw forbidden(`API key is missing required scope: ${requiredScope}`);
    }
    const reseller = await enterpriseRepo.getResellerById(keyRecord.resellerId);
    if (!reseller || reseller.status !== 'APPROVED') {
      throw forbidden('Reseller account is not approved for API access');
    }
    const user = authRepo ? await authRepo.getUserById(reseller.userId) : null;
    if (user && user.status !== 'ACTIVE') {
      throw forbidden('Associated reseller user account is not active');
    }
    await enterpriseRepo.touchApiKey(keyRecord.id);
    return {
      viaApiKey: true,
      userId: reseller.userId,
      resellerId: reseller.id,
      discountBps: reseller.discountBps,
      roles: authRepo ? await authRepo.getUserRoles(reseller.userId) : ['RESELLER'],
    };
  }

  const auth = await resolveAuth(request);
  if (!auth) {
    throw unauthorized('Authentication or valid reseller API key required');
  }
  const reseller = await enterpriseRepo.getResellerByUserId(auth.userId);
  if (reseller && reseller.status === 'APPROVED') {
    return {
      viaApiKey: false,
      userId: auth.userId,
      resellerId: reseller.id,
      discountBps: reseller.discountBps,
      roles: auth.roles,
    };
  }
  if (auth.roles.includes('SUPER_ADMIN') || auth.roles.includes('PRODUCT_ADMIN')) {
    return {
      viaApiKey: false,
      userId: auth.userId,
      resellerId: reseller?.id ?? null,
      discountBps: 0,
      roles: auth.roles,
    };
  }
  throw forbidden('An approved reseller account is required to access this endpoint');
}

function isSuperAdminRole(roles: RoleName[]): boolean {
  return roles.includes('SUPER_ADMIN');
}

export async function handleEnterpriseRoutes(deps: EnterpriseRouteDeps): Promise<Response | null> {
  const {
    request,
    method,
    pathname,
    url,
    headers,
    requestId,
    env,
    repo,
    authRepo,
    orderRepo,
    customerRepo,
    enterpriseRepo,
    resolveAuth,
    getVaultKeys,
  } = deps;

  // ══════════════════════════════════════════════════════════════════════════
  // PUBLIC SAFE THEME CONFIG (Stage 10)
  // ══════════════════════════════════════════════════════════════════════════
  if (method === 'GET' && pathname === '/api/v1/store/theme') {
    const published = enterpriseRepo ? await enterpriseRepo.getPublishedTheme() : null;
    const settings = await readStoreSettings(repo);
    return jsonResponse(
      {
        theme: published
          ? {
              id: published.id,
              name: published.name,
              versionNumber: published.versionNumber,
              config: published.config,
              customCss: sanitizeCustomCss(published.customCss),
              publishedAt: published.publishedAt,
            }
          : {
              id: 'default',
              name: 'Obsidian Vault (Default)',
              versionNumber: 1,
              config: DEFAULT_THEME_CONFIG,
              customCss: '',
              publishedAt: null,
            },
        storeSettings: {
          brandName: settings.brandName,
          seoTitle: settings.seoTitle,
          seoDescription: settings.seoDescription,
          defaultCurrency: settings.defaultCurrency,
          maintenanceMode: settings.maintenanceMode,
          activeEventId: isSeasonalEventId(settings.activeEventId)
            ? settings.activeEventId
            : 'christmas',
        },
      },
      200,
      headers,
    );
  }

  // ══════════════════════════════════════════════════════════════════════════
  // SAFE BOOTSTRAP STATUS & ONE-TIME FIRST-RUN CLAIM
  // ══════════════════════════════════════════════════════════════════════════
  if (method === 'GET' && pathname === '/api/v1/admin/bootstrap-status') {
    if (!authRepo) {
      return jsonResponse({ superAdminClaimed: true, bootstrapEnabled: false }, 200, headers);
    }
    const users = await authRepo.listUsers({ limit: 200 });
    let claimed = false;
    for (const u of users) {
      const roles = await authRepo.getUserRoles(u.id);
      if (roles.includes('SUPER_ADMIN')) {
        claimed = true;
        break;
      }
    }
    const isProd = env.ENVIRONMENT === 'production';
    const hasPasscode = Boolean(env.ADMIN_BOOTSTRAP_PASSCODE && env.ADMIN_BOOTSTRAP_PASSCODE.length >= 12);
    return jsonResponse(
      {
        superAdminClaimed: claimed,
        bootstrapEnabled: !claimed && (!isProd || hasPasscode),
        requiresPasscode: isProd,
      },
      200,
      headers,
    );
  }

  if (method === 'POST' && pathname === '/api/v1/admin/bootstrap-claim') {
    const auth = await resolveAuth(request);
    if (!auth) throw unauthorized('Please sign in before claiming Super Admin access');
    if (!authRepo) throw new AppError(503, 'INTERNAL_ERROR', 'Auth repository not configured');

    const isProd = env.ENVIRONMENT === 'production';
    if (isProd) {
      const expected = env.ADMIN_BOOTSTRAP_PASSCODE ?? '';
      if (!expected || expected.length < 12) {
        throw forbidden('Admin bootstrap is disabled in production without ADMIN_BOOTSTRAP_PASSCODE');
      }
      const body = await readJsonBody(request).catch(() => ({}));
      const provided =
        isPlainObject(body) && typeof body.passcode === 'string' ? body.passcode : '';
      if (!provided || !constantTimeEqual(provided, expected)) {
        throw forbidden('Invalid bootstrap passcode');
      }
    }

    const users = await authRepo.listUsers({ limit: 200 });
    for (const u of users) {
      const roles = await authRepo.getUserRoles(u.id);
      if (roles.includes('SUPER_ADMIN')) {
        throw conflict('A Super Admin account has already been claimed. Bootstrap is permanently locked.');
      }
    }

    const currentRoles = await authRepo.getUserRoles(auth.userId);
    const nextRoles = Array.from(new Set<RoleName>([...currentRoles, 'SUPER_ADMIN']));
    await authRepo.setUserRoles(auth.userId, nextRoles);

    await repo.appendAuditLog({
      actorId: auth.userId,
      actorRole: 'SUPER_ADMIN',
      surface: 'ADMIN',
      action: 'SUPER_ADMIN_BOOTSTRAP_CLAIMED',
      targetType: 'user',
      targetId: auth.userId,
      requestId,
      summary: { environment: env.ENVIRONMENT ?? 'development' },
    });

    return jsonResponse(
      {
        claimed: true,
        userId: auth.userId,
        roles: nextRoles,
        message: 'Super Admin role granted. Please enable TOTP two-factor authentication for staff actions.',
      },
      200,
      headers,
    );
  }

  // ══════════════════════════════════════════════════════════════════════════
  // STAGE 8: ADMIN BACKEND API
  // ══════════════════════════════════════════════════════════════════════════
  if (method === 'GET' && pathname === '/api/v1/admin/analytics') {
    requirePermission(await resolveAuth(request), 'orders:read_all');
    const orders = orderRepo ? await orderRepo.listAllOrders(200) : [];
    const inventory = await repo.listInventoryOverview();
    const users = authRepo ? await authRepo.listUsers({ limit: 200 }) : [];
    const tickets = customerRepo ? await customerRepo.listAllTickets(200) : [];
    const resellers = enterpriseRepo ? await enterpriseRepo.listResellers() : [];
    const settings = await readStoreSettings(repo);

    const deliveredOrders = orders.filter((o) => o.status === 'DELIVERED');
    const refundedOrders = orders.filter((o) => o.status === 'REFUNDED');
    const pendingOrders = orders.filter((o) => o.status === 'PENDING_PAYMENT');
    const grossRevenueCents = deliveredOrders.reduce((s, o) => s + o.totalCents, 0);
    const refundedCents = refundedOrders.reduce((s, o) => s + o.totalCents, 0);
    const netRevenueCents = Math.max(0, grossRevenueCents - refundedCents);
    const estimatedExpensesCents = Math.round((netRevenueCents * settings.expenseRatioBps) / 10_000);
    const estimatedProfitCents = netRevenueCents - estimatedExpensesCents;

    const totalCodesAvailable = inventory.reduce((s, i) => s + i.available, 0);
    const totalCodesSold = inventory.reduce((s, i) => s + i.sold, 0);
    const lowStockProducts = inventory.filter((i) => i.available <= settings.lowStockThreshold).length;

    const salesByProduct = new Map<string, { productId: string; title: string; units: number; revenueCents: number }>();
    for (const order of deliveredOrders) {
      for (const item of order.items) {
        const cur = salesByProduct.get(item.productId) ?? {
          productId: item.productId,
          title: item.productTitle ?? item.productId,
          units: 0,
          revenueCents: 0,
        };
        cur.units += item.quantity;
        cur.revenueCents += item.unitPriceCents * item.quantity;
        salesByProduct.set(item.productId, cur);
      }
    }

    return jsonResponse(
      {
        kpis: {
          grossRevenueCents,
          refundedCents,
          netRevenueCents,
          estimatedExpensesCents,
          estimatedProfitCents,
          totalOrders: orders.length,
          deliveredOrders: deliveredOrders.length,
          pendingOrders: pendingOrders.length,
          refundedOrders: refundedOrders.length,
          totalUsers: users.length,
          openTickets: tickets.filter((t) => t.status === 'OPEN' || t.status === 'IN_PROGRESS').length,
          totalCodesAvailable,
          totalCodesSold,
          lowStockProducts,
          approvedResellers: resellers.filter((r) => r.status === 'APPROVED').length,
          pendingResellers: resellers.filter((r) => r.status === 'PENDING').length,
        },
        topProducts: Array.from(salesByProduct.values())
          .sort((a, b) => b.revenueCents - a.revenueCents)
          .slice(0, 6),
        lowStockItems: inventory
          .filter((i) => i.available <= settings.lowStockThreshold)
          .map((i) => ({
            productId: i.product.id,
            title: i.product.title,
            sku: i.product.sku,
            available: i.available,
          })),
      },
      200,
      headers,
    );
  }

  if (method === 'GET' && pathname === '/api/v1/admin/orders') {
    requirePermission(await resolveAuth(request), 'orders:read_all');
    if (!orderRepo) return jsonResponse({ items: [], total: 0 }, 200, headers);
    const limit = parsePositiveInt(url.searchParams.get('limit'), 100, 1, 200);
    const statusFilter = url.searchParams.get('status')?.trim().toUpperCase();
    const all = await orderRepo.listAllOrders(limit);
    const items = statusFilter ? all.filter((o) => o.status === statusFilter) : all;
    return jsonResponse({ items, total: items.length }, 200, headers);
  }

  const refundMatch = pathname.match(/^\/api\/v1\/admin\/orders\/([^/]+)\/refund$/);
  if (method === 'POST' && refundMatch) {
    const auth = requirePermission(await resolveAuth(request), 'orders:refund', { requireMfa: true });
    if (!orderRepo || !customerRepo) {
      throw new AppError(503, 'INTERNAL_ERROR', 'Order or wallet repository is not configured');
    }
    const orderId = decodeURIComponent(refundMatch[1]);
    const order = await orderRepo.getOrderById(orderId);
    if (!order) throw notFound('Order not found');
    if (order.status === 'REFUNDED') {
      throw conflict('Order has already been refunded');
    }
    if (order.status !== 'DELIVERED' && order.status !== 'PAID' && order.status !== 'FAILED_DELIVERY') {
      throw badRequest(`Cannot refund order in status ${order.status}`);
    }

    const body = await readJsonBody(request).catch(() => ({}));
    const reason =
      isPlainObject(body) && typeof body.reason === 'string' && body.reason.trim()
        ? body.reason.trim().slice(0, 240)
        : 'Admin order refund';

    const walletRes = await customerRepo.applyWalletEntry({
      userId: order.userId,
      currency: order.currency,
      entryType: 'REFUND_CREDIT',
      amountCents: order.totalCents,
      referenceType: 'order',
      referenceId: order.id,
      idempotencyKey: `refund:${order.id}`,
      actorId: auth.userId,
      note: `Refund for ${order.orderNumber}: ${reason}`,
    });
    await orderRepo.updateOrderStatus(order.id, 'REFUNDED');

    await repo.appendAuditLog({
      actorId: auth.userId,
      actorRole: auth.roles[0] ?? null,
      surface: 'ADMIN',
      action: 'ORDER_REFUNDED',
      targetType: 'order',
      targetId: order.id,
      requestId,
      summary: { orderNumber: order.orderNumber, amountCents: order.totalCents, reason },
    });

    return jsonResponse(
      {
        orderId: order.id,
        status: 'REFUNDED',
        refundedCents: order.totalCents,
        walletBalanceCents: walletRes.wallet.balanceCents,
        replayed: walletRes.replayed,
      },
      200,
      headers,
    );
  }

  if (method === 'GET' && pathname === '/api/v1/admin/coupons') {
    requirePermission(await resolveAuth(request), 'catalog:manage');
    const items = enterpriseRepo ? await enterpriseRepo.listCoupons() : [];
    return jsonResponse({ items, total: items.length }, 200, headers);
  }

  if (method === 'POST' && pathname === '/api/v1/admin/coupons') {
    const auth = requirePermission(await resolveAuth(request), 'catalog:manage', { requireMfa: true });
    if (!enterpriseRepo) throw new AppError(503, 'INTERNAL_ERROR', 'Enterprise repository unavailable');
    const input = validateCouponCreateInput(await readJsonBody(request));
    const coupon = await enterpriseRepo.createCoupon(input);
    await repo.appendAuditLog({
      actorId: auth.userId,
      actorRole: auth.roles[0] ?? null,
      surface: 'ADMIN',
      action: 'COUPON_CREATED',
      targetType: 'coupon',
      targetId: coupon.id,
      requestId,
      summary: { code: coupon.code, discountType: coupon.discountType, discountValue: coupon.discountValue },
    });
    return jsonResponse({ coupon }, 201, headers);
  }

  const couponPatchMatch = pathname.match(/^\/api\/v1\/admin\/coupons\/([^/]+)$/);
  if (method === 'PATCH' && couponPatchMatch) {
    const auth = requirePermission(await resolveAuth(request), 'catalog:manage', { requireMfa: true });
    if (!enterpriseRepo) throw new AppError(503, 'INTERNAL_ERROR', 'Enterprise repository unavailable');
    const couponId = decodeURIComponent(couponPatchMatch[1]);
    const body = await readJsonBody(request);
    if (!isPlainObject(body) || typeof body.isActive !== 'boolean') {
      throw validationError('isActive boolean is required', { isActive: 'Expected boolean' });
    }
    const coupon = await enterpriseRepo.setCouponActive(couponId, body.isActive);
    await repo.appendAuditLog({
      actorId: auth.userId,
      actorRole: auth.roles[0] ?? null,
      surface: 'ADMIN',
      action: 'COUPON_UPDATED',
      targetType: 'coupon',
      targetId: coupon.id,
      requestId,
      summary: { isActive: coupon.isActive },
    });
    return jsonResponse({ coupon }, 200, headers);
  }

  const walletAdjMatch = pathname.match(/^\/api\/v1\/admin\/wallets\/([^/]+)\/adjust$/);
  if (method === 'POST' && walletAdjMatch) {
    const auth = requirePermission(await resolveAuth(request), 'wallet:adjust', { requireMfa: true });
    if (!customerRepo) throw new AppError(503, 'INTERNAL_ERROR', 'Customer repository unavailable');
    const targetUserId = decodeURIComponent(walletAdjMatch[1]);
    const body = await readJsonBody(request);
    if (!isPlainObject(body)) throw badRequest('Request body must be a JSON object');
    const amountCents = Number(body.amountCents);
    if (!Number.isInteger(amountCents) || amountCents === 0 || Math.abs(amountCents) > 100_000_00) {
      throw validationError('amountCents must be a non-zero integer within ±100,000.00 USD', {
        amountCents: 'Invalid adjustment amount',
      });
    }
    const note =
      typeof body.note === 'string' && body.note.trim()
        ? body.note.trim().slice(0, 200)
        : 'Admin balance adjustment';
    const idemKey =
      typeof body.idempotencyKey === 'string' && body.idempotencyKey.trim()
        ? body.idempotencyKey.trim().slice(0, 80)
        : `adj:${targetUserId}:${requestId}`;

    const res = await customerRepo.applyWalletEntry({
      userId: targetUserId,
      entryType: 'ADMIN_ADJUST',
      amountCents,
      referenceType: 'admin_adjustment',
      referenceId: auth.userId,
      idempotencyKey: idemKey,
      actorId: auth.userId,
      note,
    });

    await repo.appendAuditLog({
      actorId: auth.userId,
      actorRole: auth.roles[0] ?? null,
      surface: 'ADMIN',
      action: 'WALLET_ADJUSTED',
      targetType: 'wallet',
      targetId: targetUserId,
      requestId,
      summary: { amountCents, note },
    });

    return jsonResponse({ wallet: res.wallet, entry: res.entry }, 200, headers);
  }

  if (method === 'GET' && pathname === '/api/v1/admin/tickets') {
    requirePermission(await resolveAuth(request), 'support:manage');
    const items = customerRepo ? await customerRepo.listAllTickets(150) : [];
    return jsonResponse({ items, total: items.length }, 200, headers);
  }

  const adminTicketMatch = pathname.match(/^\/api\/v1\/admin\/tickets\/([^/]+)$/);
  if (method === 'PATCH' && adminTicketMatch) {
    const auth = requirePermission(await resolveAuth(request), 'support:manage');
    if (!customerRepo) throw new AppError(503, 'INTERNAL_ERROR', 'Customer repository unavailable');
    const ticketId = decodeURIComponent(adminTicketMatch[1]);
    const body = await readJsonBody(request);
    if (!isPlainObject(body)) throw badRequest('Body must be an object');
    let updated = await customerRepo.getTicketById(ticketId);
    if (!updated) throw notFound('Support ticket not found');

    if (typeof body.reply === 'string' && body.reply.trim()) {
      updated = await customerRepo.addTicketMessage({
        ticketId,
        senderId: auth.userId,
        senderRole: auth.roles[0] ?? 'CUSTOMER_SUPPORT',
        isStaff: true,
        body: body.reply.trim().slice(0, 2000),
      });
    }
    if (typeof body.status === 'string' && VALID_TICKET_STATUSES.has(body.status as TicketStatus)) {
      updated = await customerRepo.updateTicketStatus(ticketId, body.status as TicketStatus);
    }

    await repo.appendAuditLog({
      actorId: auth.userId,
      actorRole: auth.roles[0] ?? null,
      surface: 'ADMIN',
      action: 'SUPPORT_TICKET_UPDATED',
      targetType: 'ticket',
      targetId: ticketId,
      requestId,
      summary: { status: updated.status },
    });

    return jsonResponse({ ticket: updated }, 200, headers);
  }

  if (method === 'GET' && pathname === '/api/v1/admin/staff') {
    requirePermission(await resolveAuth(request), 'staff:manage');
    if (!authRepo) return jsonResponse({ items: [], total: 0 }, 200, headers);
    const users = await authRepo.listUsers({ limit: 200 });
    const items = await Promise.all(
      users.map(async (u) => projectSafeUser(u, await authRepo.getUserRoles(u.id))),
    );
    return jsonResponse({ items, total: items.length }, 200, headers);
  }

  const staffRoleMatch = pathname.match(/^\/api\/v1\/admin\/staff\/([^/]+)\/roles$/);
  if (method === 'PATCH' && staffRoleMatch) {
    const auth = requirePermission(await resolveAuth(request), 'staff:manage', { requireMfa: true });
    if (!authRepo) throw new AppError(503, 'INTERNAL_ERROR', 'Auth repository unavailable');
    const targetUserId = decodeURIComponent(staffRoleMatch[1]);
    const target = await authRepo.getUserById(targetUserId);
    if (!target) throw notFound('User not found');

    const body = await readJsonBody(request);
    if (!isPlainObject(body)) throw badRequest('Body must be an object');
    const roles = validateRolesList(body.roles);

    if (targetUserId === auth.userId && !roles.includes('SUPER_ADMIN') && auth.roles.includes('SUPER_ADMIN')) {
      throw badRequest('You cannot remove your own SUPER_ADMIN role');
    }

    await authRepo.setUserRoles(targetUserId, roles);
    await repo.appendAuditLog({
      actorId: auth.userId,
      actorRole: auth.roles[0] ?? null,
      surface: 'ADMIN',
      action: 'USER_ROLES_UPDATED',
      targetType: 'user',
      targetId: targetUserId,
      requestId,
      summary: { roles },
    });
    return jsonResponse({ user: projectSafeUser(target, roles) }, 200, headers);
  }

  if (method === 'GET' && pathname === '/api/v1/admin/settings') {
    requirePermission(await resolveAuth(request), 'catalog:manage');
    const settings = await readStoreSettings(repo);
    return jsonResponse({ settings }, 200, headers);
  }

  if (method === 'PATCH' && pathname === '/api/v1/admin/settings') {
    const auth = requirePermission(await resolveAuth(request), 'staff:manage', { requireMfa: true });
    const body = await readJsonBody(request);
    if (!isPlainObject(body)) throw badRequest('Body must be an object');
    const current = await readStoreSettings(repo);
    const next: StoreSettings = {
      brandName:
        typeof body.brandName === 'string' && body.brandName.trim()
          ? body.brandName.trim().slice(0, 60)
          : current.brandName,
      seoTitle:
        typeof body.seoTitle === 'string' && body.seoTitle.trim()
          ? body.seoTitle.trim().slice(0, 80)
          : current.seoTitle,
      seoDescription:
        typeof body.seoDescription === 'string' && body.seoDescription.trim()
          ? body.seoDescription.trim().slice(0, 200)
          : current.seoDescription,
      defaultCurrency:
        body.defaultCurrency === 'EUR' ||
        body.defaultCurrency === 'GBP' ||
        body.defaultCurrency === 'KHR' ||
        body.defaultCurrency === 'USD'
          ? body.defaultCurrency
          : current.defaultCurrency,
      maintenanceMode:
        typeof body.maintenanceMode === 'boolean' ? body.maintenanceMode : current.maintenanceMode,
      lowStockThreshold:
        Number.isInteger(Number(body.lowStockThreshold)) && Number(body.lowStockThreshold) >= 0
          ? Math.min(100, Number(body.lowStockThreshold))
          : current.lowStockThreshold,
      expenseRatioBps:
        Number.isInteger(Number(body.expenseRatioBps)) &&
        Number(body.expenseRatioBps) >= 0 &&
        Number(body.expenseRatioBps) <= 9500
          ? Number(body.expenseRatioBps)
          : current.expenseRatioBps,
      activeEventId: isSeasonalEventId(body.activeEventId)
        ? body.activeEventId
        : current.activeEventId,
    };
    await repo.setSystemSetting('store_settings', next, auth.userId);
    await repo.appendAuditLog({
      actorId: auth.userId,
      actorRole: auth.roles[0] ?? null,
      surface: 'ADMIN',
      action: 'STORE_SETTINGS_UPDATED',
      targetType: 'setting',
      targetId: 'store_settings',
      requestId,
      summary: {
        brandName: next.brandName,
        maintenanceMode: next.maintenanceMode,
        activeEventId: next.activeEventId,
      },
    });
    return jsonResponse({ settings: next }, 200, headers);
  }

  if (method === 'POST' && pathname === '/api/v1/admin/products/bulk-status') {
    const auth = requirePermission(await resolveAuth(request), 'catalog:manage', { requireMfa: true });
    const body = await readJsonBody(request);
    if (!isPlainObject(body) || !Array.isArray(body.productIds) || typeof body.isActive !== 'boolean') {
      throw validationError('productIds[] and isActive boolean are required', {
        productIds: 'Expected array of IDs',
      });
    }
    const updatedIds: string[] = [];
    for (const rawId of body.productIds.slice(0, 50)) {
      if (typeof rawId !== 'string') continue;
      try {
        await repo.updateProduct(rawId, { isActive: body.isActive });
        updatedIds.push(rawId);
      } catch {
        // skip unknown product ID
      }
    }
    await repo.appendAuditLog({
      actorId: auth.userId,
      actorRole: auth.roles[0] ?? null,
      surface: 'ADMIN',
      action: 'PRODUCTS_BULK_STATUS_UPDATED',
      targetType: 'product',
      requestId,
      summary: { count: updatedIds.length, isActive: body.isActive },
    });
    return jsonResponse({ updatedCount: updatedIds.length, updatedIds }, 200, headers);
  }

  if (method === 'GET' && pathname === '/api/v1/admin/categories') {
    requirePermission(await resolveAuth(request), 'catalog:manage');
    const items = await repo.listCategories();
    return jsonResponse({ items, total: items.length }, 200, headers);
  }

  const exportMatch = pathname.match(/^\/api\/v1\/admin\/export\/(orders|inventory|customers)$/);
  if (method === 'GET' && exportMatch) {
    const dataset = exportMatch[1];
    const auth = requirePermission(
      await resolveAuth(request),
      dataset === 'customers' ? 'security:read_users' : 'orders:read_all',
      { requireMfa: true },
    );

    let csv = '';
    if (dataset === 'orders') {
      const orders = orderRepo ? await orderRepo.listAllOrders(200) : [];
      csv = buildCsvDocument(
        ['Order Number', 'Status', 'Currency', 'Subtotal USD', 'Discount USD', 'Total USD', 'Created At'],
        orders.map((o) => [
          o.orderNumber,
          o.status,
          o.currency,
          (o.subtotalCents / 100).toFixed(2),
          (o.discountCents / 100).toFixed(2),
          (o.totalCents / 100).toFixed(2),
          o.createdAt,
        ]),
      );
    } else if (dataset === 'inventory') {
      const inv = await repo.listInventoryOverview();
      csv = buildCsvDocument(
        ['SKU', 'Title', 'Region', 'Price USD', 'Available', 'Reserved', 'Sold', 'Revoked'],
        inv.map((i) => [
          i.product.sku,
          i.product.title,
          i.product.region,
          (i.product.priceCents / 100).toFixed(2),
          i.available,
          i.reserved,
          i.sold,
          i.revoked,
        ]),
      );
    } else {
      const users = authRepo ? await authRepo.listUsers({ limit: 200 }) : [];
      const rows = await Promise.all(
        users.map(async (u) => {
          const roles = authRepo ? await authRepo.getUserRoles(u.id) : [];
          return [
            u.id,
            u.username,
            u.email,
            u.status,
            roles.join('|'),
            u.mfaEnabled ? 'YES' : 'NO',
            u.createdAt,
          ];
        }),
      );
      csv = buildCsvDocument(
        ['User ID', 'Username', 'Email', 'Status', 'Roles', 'MFA Enabled', 'Created At'],
        rows,
      );
    }

    await repo.appendAuditLog({
      actorId: auth.userId,
      actorRole: auth.roles[0] ?? null,
      surface: 'ADMIN',
      action: 'CSV_EXPORT_DOWNLOADED',
      targetType: 'export',
      targetId: dataset,
      requestId,
      summary: { dataset },
    });

    return csvDownloadResponse(`novakey-${dataset}-${Date.now()}.csv`, csv, headers);
  }

  // ══════════════════════════════════════════════════════════════════════════
  // STAGE 9: ACCOUNT SECURITY CENTER
  // ══════════════════════════════════════════════════════════════════════════
  if (method === 'GET' && pathname === '/api/v1/security/users') {
    requirePermission(await resolveAuth(request), 'security:read_users');
    if (!authRepo) return jsonResponse({ items: [], total: 0 }, 200, headers);
    const query = url.searchParams.get('q') ?? undefined;
    const statusRaw = url.searchParams.get('status')?.toUpperCase() as AccountStatus | undefined;
    const status = statusRaw && VALID_ACCOUNT_STATUSES.has(statusRaw) ? statusRaw : undefined;
    const users = await authRepo.listUsers({ query, status, limit: 150 });
    const items = await Promise.all(
      users.map(async (u) => {
        const [roles, sessions] = await Promise.all([
          authRepo.getUserRoles(u.id),
          authRepo.listActiveSessions(u.id),
        ]);
        return {
          ...projectSafeUser(u, roles),
          activeSessionCount: sessions.length,
        };
      }),
    );
    return jsonResponse({ items, total: items.length }, 200, headers);
  }

  const secUserDetailMatch = pathname.match(/^\/api\/v1\/security\/users\/([^/]+)$/);
  if (method === 'GET' && secUserDetailMatch) {
    requirePermission(await resolveAuth(request), 'security:read_users');
    if (!authRepo) throw new AppError(503, 'INTERNAL_ERROR', 'Auth repository unavailable');
    const userId = decodeURIComponent(secUserDetailMatch[1]);
    const user = await authRepo.getUserById(userId);
    if (!user) throw notFound('User not found');
    const [roles, sessions, events, notifications] = await Promise.all([
      authRepo.getUserRoles(userId),
      authRepo.listActiveSessions(userId),
      authRepo.listAuthEvents(userId, 50),
      enterpriseRepo ? enterpriseRepo.listSecurityNotifications(userId, 20) : Promise.resolve([]),
    ]);
    return jsonResponse(
      {
        user: projectSafeUser(user, roles),
        sessions: sessions.map((s) => ({
          id: s.id,
          audience: s.audience,
          deviceLabel: s.deviceLabel,
          approxLocation: s.approxLocation,
          mfaVerified: s.mfaVerified,
          createdAt: s.createdAt,
          expiresAt: s.expiresAt,
        })),
        events,
        notifications,
      },
      200,
      headers,
    );
  }

  const secStatusMatch = pathname.match(/^\/api\/v1\/security\/users\/([^/]+)\/status$/);
  if (method === 'POST' && secStatusMatch) {
    const auth = requirePermission(await resolveAuth(request), 'security:manage_accounts', {
      requireMfa: true,
    });
    if (!authRepo) throw new AppError(503, 'INTERNAL_ERROR', 'Auth repository unavailable');
    const userId = decodeURIComponent(secStatusMatch[1]);
    const user = await authRepo.getUserById(userId);
    if (!user) throw notFound('User not found');
    if (userId === auth.userId) {
      throw badRequest('You cannot suspend or ban your own account');
    }
    const body = await readJsonBody(request);
    if (!isPlainObject(body) || typeof body.status !== 'string') {
      throw validationError('status is required', { status: 'ACTIVE | SUSPENDED | BANNED | LOCKED' });
    }
    const status = body.status.toUpperCase() as AccountStatus;
    if (!VALID_ACCOUNT_STATUSES.has(status)) {
      throw validationError('Invalid account status', { status: 'ACTIVE | SUSPENDED | BANNED | LOCKED' });
    }
    await authRepo.setUserStatus(userId, status);
    let revokedSessions = 0;
    if (status !== 'ACTIVE') {
      revokedSessions = await authRepo.revokeAllUserSessions(userId, auth.userId);
    }
    await authRepo.appendAuthEvent({
      userId,
      eventType:
        status === 'ACTIVE'
          ? 'ACCOUNT_UNLOCKED'
          : status === 'BANNED'
            ? 'ACCOUNT_BANNED'
            : 'ACCOUNT_SUSPENDED',
      ipMasked: null,
      metadata: { action: 'SECURITY_STATUS_CHANGE', status, actorId: auth.userId, revokedSessions },
    });
    await repo.appendAuditLog({
      actorId: auth.userId,
      actorRole: auth.roles[0] ?? null,
      surface: 'SECURITY',
      action: 'USER_ACCOUNT_STATUS_CHANGED',
      targetType: 'user',
      targetId: userId,
      requestId,
      summary: { previousStatus: user.status, nextStatus: status, revokedSessions },
    });
    const roles = await authRepo.getUserRoles(userId);
    return jsonResponse(
      { user: projectSafeUser({ ...user, status }, roles), revokedSessions },
      200,
      headers,
    );
  }

  const secRevokeMatch = pathname.match(/^\/api\/v1\/security\/users\/([^/]+)\/revoke-sessions$/);
  if (method === 'POST' && secRevokeMatch) {
    const auth = requirePermission(await resolveAuth(request), 'security:revoke_sessions', {
      requireMfa: true,
    });
    if (!authRepo) throw new AppError(503, 'INTERNAL_ERROR', 'Auth repository unavailable');
    const userId = decodeURIComponent(secRevokeMatch[1]);
    const user = await authRepo.getUserById(userId);
    if (!user) throw notFound('User not found');
    const revokedCount = await authRepo.revokeAllUserSessions(userId, auth.userId);
    await authRepo.appendAuthEvent({
      userId,
      eventType: 'SESSION_REVOKE',
      ipMasked: null,
      metadata: { revokedBy: auth.userId, revokedCount },
    });
    await repo.appendAuditLog({
      actorId: auth.userId,
      actorRole: auth.roles[0] ?? null,
      surface: 'SECURITY',
      action: 'USER_SESSIONS_REVOKED',
      targetType: 'user',
      targetId: userId,
      requestId,
      summary: { revokedCount },
    });
    return jsonResponse({ userId, revokedCount }, 200, headers);
  }

  const secResetMatch = pathname.match(/^\/api\/v1\/security\/users\/([^/]+)\/password-reset$/);
  if (method === 'POST' && secResetMatch) {
    const auth = requirePermission(await resolveAuth(request), 'security:manage_accounts', {
      requireMfa: true,
    });
    if (!authRepo) throw new AppError(503, 'INTERNAL_ERROR', 'Auth repository unavailable');
    const userId = decodeURIComponent(secResetMatch[1]);
    const user = await authRepo.getUserById(userId);
    if (!user) throw notFound('User not found');

    const rawToken = generateRandomKeyBase64Url(32);
    const tokenHash = await sha256Hex(rawToken);
    const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
    await authRepo.createPasswordResetToken(userId, tokenHash, expiresAt);
    await authRepo.revokeAllUserSessions(userId, auth.userId);

    if (deps.onTokenDispatch) {
      await deps.onTokenDispatch({
        type: 'password_reset',
        email: user.email,
        rawToken,
      });
    }
    if (enterpriseRepo) {
      await enterpriseRepo.createSecurityNotification({
        userId,
        severity: 'WARNING',
        title: 'Password reset requested',
        message: 'A security administrator initiated a password reset and signed out active sessions.',
        sentBy: auth.userId,
      });
    }
    await repo.appendAuditLog({
      actorId: auth.userId,
      actorRole: auth.roles[0] ?? null,
      surface: 'SECURITY',
      action: 'PASSWORD_RESET_TRIGGERED',
      targetType: 'user',
      targetId: userId,
      requestId,
      summary: { expiresAt },
    });
    return jsonResponse({ triggered: true, expiresAt, userId }, 200, headers);
  }

  const secNotifyMatch = pathname.match(/^\/api\/v1\/security\/users\/([^/]+)\/notify$/);
  if (method === 'POST' && secNotifyMatch) {
    const auth = requirePermission(await resolveAuth(request), 'security:manage_accounts', {
      requireMfa: true,
    });
    if (!authRepo || !enterpriseRepo) {
      throw new AppError(503, 'INTERNAL_ERROR', 'Security notification store unavailable');
    }
    const userId = decodeURIComponent(secNotifyMatch[1]);
    const user = await authRepo.getUserById(userId);
    if (!user) throw notFound('User not found');
    const input = validateSecurityNotificationInput(await readJsonBody(request));
    const notification = await enterpriseRepo.createSecurityNotification({
      userId,
      severity: input.severity,
      title: input.title,
      message: input.message,
      sentBy: auth.userId,
    });
    await repo.appendAuditLog({
      actorId: auth.userId,
      actorRole: auth.roles[0] ?? null,
      surface: 'SECURITY',
      action: 'SECURITY_NOTIFICATION_SENT',
      targetType: 'user',
      targetId: userId,
      requestId,
      summary: { severity: input.severity, title: input.title },
    });
    return jsonResponse({ notification }, 201, headers);
  }

  if (method === 'GET' && pathname === '/api/v1/security/events') {
    requirePermission(await resolveAuth(request), 'security:read_users');
    if (!authRepo) return jsonResponse({ items: [], total: 0 }, 200, headers);
    const limit = parsePositiveInt(url.searchParams.get('limit'), 80, 1, 200);
    const items = await authRepo.listRecentAuthEvents(limit);
    return jsonResponse({ items, total: items.length }, 200, headers);
  }

  if (method === 'POST' && pathname === '/api/v1/security/retention/prune') {
    const auth = requirePermission(await resolveAuth(request), 'security:retention', {
      requireMfa: true,
    });
    if (!authRepo) throw new AppError(503, 'INTERNAL_ERROR', 'Auth repository unavailable');
    const existing = await repo.getSystemSetting('auth_log_retention_days');
    const retentionDays =
      existing && typeof existing.value === 'number'
        ? existing.value
        : Number.parseInt(env.AUTH_LOG_RETENTION_DAYS ?? '90', 10) || 90;
    const cutoffIso = new Date(Date.now() - retentionDays * 86_400_000).toISOString();
    const prunedCount = await authRepo.pruneAuthEventsOlderThan(cutoffIso);
    await repo.appendAuditLog({
      actorId: auth.userId,
      actorRole: auth.roles[0] ?? null,
      surface: 'SECURITY',
      action: 'AUTH_LOG_RETENTION_PRUNED',
      targetType: 'auth_events',
      requestId,
      summary: { retentionDays, cutoffIso, prunedCount },
    });
    return jsonResponse({ retentionDays, cutoffIso, prunedCount }, 200, headers);
  }

  // ══════════════════════════════════════════════════════════════════════════
  // STAGE 10: SANDBOXED WEBSITE BUILDER & THEMES
  // ══════════════════════════════════════════════════════════════════════════
  if (method === 'GET' && pathname === '/api/v1/builder/templates') {
    requirePermission(await resolveAuth(request), 'builder:draft');
    return jsonResponse({ items: THEME_TEMPLATES }, 200, headers);
  }

  if (method === 'GET' && pathname === '/api/v1/builder/versions') {
    requirePermission(await resolveAuth(request), 'builder:draft');
    if (!enterpriseRepo) return jsonResponse({ items: [], total: 0 }, 200, headers);
    const items = await enterpriseRepo.listThemeVersions();
    return jsonResponse({ items, total: items.length }, 200, headers);
  }

  if (method === 'POST' && pathname === '/api/v1/builder/drafts') {
    const auth = requirePermission(await resolveAuth(request), 'builder:draft', { requireMfa: true });
    if (!enterpriseRepo) throw new AppError(503, 'INTERNAL_ERROR', 'Enterprise repository unavailable');
    const body = await readJsonBody(request);
    if (!isPlainObject(body)) throw badRequest('Body must be an object');
    const name =
      typeof body.name === 'string' && body.name.trim()
        ? body.name.trim().slice(0, 80)
        : `Draft ${new Date().toISOString().slice(0, 16)}`;
    const config = validateThemeConfig(body.config ?? DEFAULT_THEME_CONFIG);
    const customCss = typeof body.customCss === 'string' ? sanitizeCustomCss(body.customCss) : '';
    const customHtml = typeof body.customHtml === 'string' ? body.customHtml.slice(0, 16_000) : '';
    const customJs = typeof body.customJs === 'string' ? body.customJs.slice(0, 8_000) : '';

    if ((customHtml.trim() || customJs.trim()) && !auth.permissions.has('builder:publish_custom_js')) {
      throw forbidden('Only SUPER_ADMIN may attach custom HTML or JavaScript to a theme version');
    }

    const version = await enterpriseRepo.createThemeDraft({
      name,
      config,
      customCss,
      customHtml,
      customJs,
      createdBy: auth.userId,
    });
    await repo.appendAuditLog({
      actorId: auth.userId,
      actorRole: auth.roles[0] ?? null,
      surface: 'ADMIN',
      action: 'THEME_DRAFT_CREATED',
      targetType: 'theme_version',
      targetId: version.id,
      requestId,
      summary: { name: version.name, hasCustomJs: Boolean(customJs.trim()) },
    });
    return jsonResponse({ version }, 201, headers);
  }

  const publishMatch = pathname.match(/^\/api\/v1\/builder\/versions\/([^/]+)\/publish$/);
  if (method === 'POST' && publishMatch) {
    const auth = requirePermission(await resolveAuth(request), 'builder:publish', { requireMfa: true });
    if (!enterpriseRepo) throw new AppError(503, 'INTERNAL_ERROR', 'Enterprise repository unavailable');
    const versionId = decodeURIComponent(publishMatch[1]);
    const versions = await enterpriseRepo.listThemeVersions();
    const target = versions.find((v) => v.id === versionId);
    if (!target) throw notFound('Theme version not found');
    if (
      (target.customHtml.trim() || target.customJs.trim()) &&
      !auth.permissions.has('builder:publish_custom_js')
    ) {
      throw forbidden('Only SUPER_ADMIN may publish themes containing custom HTML or JavaScript');
    }
    const published = await enterpriseRepo.publishThemeVersion(versionId, auth.userId);
    await repo.appendAuditLog({
      actorId: auth.userId,
      actorRole: auth.roles[0] ?? null,
      surface: 'ADMIN',
      action: 'THEME_VERSION_PUBLISHED',
      targetType: 'theme_version',
      targetId: published.id,
      requestId,
      summary: { name: published.name, versionNumber: published.versionNumber },
    });
    return jsonResponse({ version: published }, 200, headers);
  }

  const rollbackMatch = pathname.match(/^\/api\/v1\/builder\/versions\/([^/]+)\/rollback$/);
  if (method === 'POST' && rollbackMatch) {
    const auth = requirePermission(await resolveAuth(request), 'builder:publish', { requireMfa: true });
    if (!enterpriseRepo) throw new AppError(503, 'INTERNAL_ERROR', 'Enterprise repository unavailable');
    const versionId = decodeURIComponent(rollbackMatch[1]);
    const restored = await enterpriseRepo.publishThemeVersion(versionId, auth.userId);
    await repo.appendAuditLog({
      actorId: auth.userId,
      actorRole: auth.roles[0] ?? null,
      surface: 'ADMIN',
      action: 'THEME_VERSION_ROLLED_BACK',
      targetType: 'theme_version',
      targetId: restored.id,
      requestId,
      summary: { name: restored.name, versionNumber: restored.versionNumber },
    });
    return jsonResponse({ version: restored }, 200, headers);
  }

  if (method === 'POST' && pathname === '/api/v1/builder/sandbox-preview') {
    requirePermission(await resolveAuth(request), 'builder:draft');
    const body = await readJsonBody(request);
    if (!isPlainObject(body)) throw badRequest('Body must be an object');
    const config = validateThemeConfig(body.config ?? DEFAULT_THEME_CONFIG);
    const customCss = typeof body.customCss === 'string' ? body.customCss : '';
    const customHtml = typeof body.customHtml === 'string' ? body.customHtml : '';
    const customJs = typeof body.customJs === 'string' ? body.customJs : '';
    const html = buildSandboxedPreviewHtml({ config, customCss, customHtml, customJs });
    return jsonResponse(
      {
        sandboxPolicy: 'allow-scripts',
        origin: 'opaque-null',
        previewOriginHint: env.SANDBOX_PREVIEW_ORIGIN ?? 'https://preview.sandbox.example.com',
        html,
      },
      200,
      headers,
    );
  }

  // ══════════════════════════════════════════════════════════════════════════
  // STAGE 11: RESELLER HUB & API KEY AUTOMATION
  // ══════════════════════════════════════════════════════════════════════════
  if (method === 'GET' && pathname === '/api/v1/reseller/profile') {
    const auth = await resolveAuth(request);
    if (!auth) throw unauthorized('Sign in required');
    if (!enterpriseRepo) throw new AppError(503, 'INTERNAL_ERROR', 'Enterprise repository unavailable');
    const account = await enterpriseRepo.getResellerByUserId(auth.userId);
    const apiKeys = account ? await enterpriseRepo.listResellerApiKeys(auth.userId) : [];
    const wallet = customerRepo ? await customerRepo.getOrCreateWallet(auth.userId) : null;
    return jsonResponse(
      {
        account,
        apiKeys,
        walletBalanceCents: wallet?.balanceCents ?? 0,
      },
      200,
      headers,
    );
  }

  if (method === 'POST' && pathname === '/api/v1/reseller/apply') {
    const auth = await resolveAuth(request);
    if (!auth) throw unauthorized('Sign in required');
    if (!enterpriseRepo) throw new AppError(503, 'INTERNAL_ERROR', 'Enterprise repository unavailable');
    const input = validateResellerApplyInput(await readJsonBody(request));
    const account = await enterpriseRepo.createResellerApplication(auth.userId, input.businessName);
    await repo.appendAuditLog({
      actorId: auth.userId,
      actorRole: auth.roles[0] ?? null,
      surface: 'STORE',
      action: 'RESELLER_APPLICATION_SUBMITTED',
      targetType: 'reseller',
      targetId: account.id,
      requestId,
      summary: { businessName: account.businessName },
    });
    return jsonResponse({ account }, 201, headers);
  }

  if (method === 'GET' && pathname === '/api/v1/reseller/api-keys') {
    const auth = await resolveAuth(request);
    if (!auth) throw unauthorized('Sign in required');
    if (!enterpriseRepo) throw new AppError(503, 'INTERNAL_ERROR', 'Enterprise repository unavailable');
    const items = await enterpriseRepo.listResellerApiKeys(auth.userId);
    return jsonResponse({ items, total: items.length }, 200, headers);
  }

  if (method === 'POST' && pathname === '/api/v1/reseller/api-keys') {
    const auth = await resolveAuth(request);
    if (!auth) throw unauthorized('Sign in required');
    if (!enterpriseRepo) throw new AppError(503, 'INTERNAL_ERROR', 'Enterprise repository unavailable');
    const reseller = await enterpriseRepo.getResellerByUserId(auth.userId);
    if (!reseller || reseller.status !== 'APPROVED') {
      throw forbidden('Your reseller application must be approved before creating API keys');
    }
    const body = await readJsonBody(request);
    if (!isPlainObject(body)) throw badRequest('Body must be an object');
    const label =
      typeof body.label === 'string' && body.label.trim()
        ? body.label.trim().slice(0, 60)
        : 'Production Key';
    const scopes = validateApiKeyScopes(body.scopes);

    const rawKey = `nkr_${generateRandomKeyBase64Url(24)}`;
    const keyPrefix = rawKey.slice(0, 12);
    const keyHash = await sha256Hex(rawKey);
    const apiKey = await enterpriseRepo.createResellerApiKey({
      resellerId: reseller.id,
      userId: auth.userId,
      label,
      keyPrefix,
      keyHash,
      scopes,
    });

    await repo.appendAuditLog({
      actorId: auth.userId,
      actorRole: auth.roles[0] ?? null,
      surface: 'API',
      action: 'RESELLER_API_KEY_CREATED',
      targetType: 'reseller_api_key',
      targetId: apiKey.id,
      requestId,
      summary: { label, keyPrefix, scopes },
    });

    // Raw key returned ONCE; never stored or retrievable again
    return jsonResponse({ apiKey, secretKey: rawKey }, 201, headers);
  }

  const delKeyMatch = pathname.match(/^\/api\/v1\/reseller\/api-keys\/([^/]+)$/);
  if (method === 'DELETE' && delKeyMatch) {
    const auth = await resolveAuth(request);
    if (!auth) throw unauthorized('Sign in required');
    if (!enterpriseRepo) throw new AppError(503, 'INTERNAL_ERROR', 'Enterprise repository unavailable');
    const keyId = decodeURIComponent(delKeyMatch[1]);
    const revoked = await enterpriseRepo.revokeResellerApiKey(keyId, auth.userId);
    if (!revoked) throw notFound('API key not found or already revoked');
    await repo.appendAuditLog({
      actorId: auth.userId,
      actorRole: auth.roles[0] ?? null,
      surface: 'API',
      action: 'RESELLER_API_KEY_REVOKED',
      targetType: 'reseller_api_key',
      targetId: keyId,
      requestId,
    });
    return jsonResponse({ revoked: true, id: keyId }, 200, headers);
  }

  if (method === 'GET' && pathname === '/api/v1/reseller/catalog') {
    const rAuth = await resolveResellerAuth(deps, 'catalog:read');
    const { items } = await repo.listProducts({ limit: 100, offset: 0 });
    return jsonResponse(
      {
        discountBps: rAuth.discountBps,
        viaApiKey: rAuth.viaApiKey,
        items: items.map((p) => {
          const retailCents = Math.max(0, p.priceCents - p.discountCents);
          return {
            id: p.id,
            sku: p.sku,
            title: p.title,
            region: p.region,
            currency: p.currency,
            stockAvailable: p.stockAvailable,
            retailUnitPriceCents: retailCents,
            resellerUnitPriceCents: computeResellerUnitPriceCents(retailCents, rAuth.discountBps),
          };
        }),
      },
      200,
      headers,
    );
  }

  if (method === 'POST' && pathname === '/api/v1/reseller/orders') {
    const rAuth = await resolveResellerAuth(deps, 'orders:create');
    if (!orderRepo || !customerRepo) {
      throw new AppError(503, 'INTERNAL_ERROR', 'Order or wallet repository unavailable');
    }
    const body = await readJsonBody(request);
    if (!isPlainObject(body)) throw badRequest('Body must be an object');
    const lines = normalizeOrderItemsInput(body.items);

    const prepared: Array<{
      productId: string;
      productTitle: string;
      quantity: number;
      unitPriceCents: number;
    }> = [];
    let totalCents = 0;

    for (const line of lines) {
      const product = await repo.getProductById(line.productId);
      if (!product || !product.isActive) {
        throw notFound(`Product not found or inactive: ${line.productId}`);
      }
      if (product.stockAvailable < line.quantity) {
        throw conflict(`Insufficient stock for ${product.title} (${product.stockAvailable} available)`);
      }
      const retailCents = Math.max(0, product.priceCents - product.discountCents);
      const unitPriceCents = computeResellerUnitPriceCents(retailCents, rAuth.discountBps);
      totalCents += unitPriceCents * line.quantity;
      prepared.push({
        productId: product.id,
        productTitle: product.title,
        quantity: line.quantity,
        unitPriceCents,
      });
    }

    const wallet = await customerRepo.getOrCreateWallet(rAuth.userId);
    if (wallet.balanceCents < totalCents) {
      throw conflict(
        `Insufficient reseller wallet balance ($${(wallet.balanceCents / 100).toFixed(2)} available, $${(totalCents / 100).toFixed(2)} required)`,
      );
    }

    const reservationRef = `rord_${requestId}`;
    const reservedItems: Array<{
      productId: string;
      productTitle: string;
      quantity: number;
      unitPriceCents: number;
      assignedCodeIds: string[];
    }> = [];
    for (const item of prepared) {
      const res = await repo.reserveDigitalCodes(reservationRef, item.productId, item.quantity, 300);
      reservedItems.push({ ...item, assignedCodeIds: res.reservedCodeIds });
    }

    const order = await orderRepo.createOrderWithItems({
      userId: rAuth.userId,
      currency: 'USD',
      subtotalCents: totalCents,
      discountCents: 0,
      totalCents,
      couponId: null,
      items: reservedItems,
    });

    // Re-tag reserved code holds from temporary ref to persisted order.id
    const allReservedCodeIds = reservedItems.flatMap((i) => i.assignedCodeIds);
    if (env.DB) {
      await env.DB.batch(
        allReservedCodeIds.map((codeId) =>
          env.DB!.prepare(
            `UPDATE digital_codes SET reserved_by_order_id = ?1 WHERE id = ?2 AND reserved_by_order_id = ?3`,
          ).bind(order.id, codeId, reservationRef),
        ),
      );
    } else if ('retagReservedCodes' in repo && typeof repo.retagReservedCodes === 'function') {
      await (
        repo as { retagReservedCodes: (ids: string[], fromOid: string, toOid: string) => Promise<void> }
      ).retagReservedCodes(allReservedCodeIds, reservationRef, order.id);
    }

    await customerRepo.applyWalletEntry({
      userId: rAuth.userId,
      currency: 'USD',
      entryType: 'PURCHASE',
      amountCents: -totalCents,
      referenceType: 'reseller_order',
      referenceId: order.id,
      idempotencyKey: `reseller_pay:${order.id}`,
      actorId: rAuth.userId,
      note: `Reseller order ${order.orderNumber}`,
    });
    const payment = await orderRepo.recordPaymentTransaction({
      orderId: order.id,
      provider: 'WALLET',
      providerTxId: `rsl_${order.id}`,
      amountCents: totalCents,
      currency: 'USD',
      status: 'CAPTURED',
      verifiedServerSideAt: new Date().toISOString(),
      webhookEventId: null,
    });
    await orderRepo.markCodesSoldAndDeliverOrder(order.id, rAuth.userId, payment.id);

    const { encryptionKey } = getVaultKeys();
    const deliveredCodes: Array<{ productId: string; productTitle: string; code: string }> = [];
    for (const item of reservedItems) {
      for (const codeId of item.assignedCodeIds) {
        const rec = await repo.getCodeRecordById(codeId);
        if (!rec) continue;
        const plain = await decryptDigitalCode(
          {
            ciphertext: rec.codeCiphertext,
            iv: rec.codeIv,
            authTag: rec.codeAuthTag,
            keyVersion: rec.keyVersion,
          },
          encryptionKey,
        );
        deliveredCodes.push({ productId: item.productId, productTitle: item.productTitle, code: plain });
      }
    }

    await repo.appendAuditLog({
      actorId: rAuth.userId,
      actorRole: isSuperAdminRole(rAuth.roles) ? 'SUPER_ADMIN' : 'RESELLER',
      surface: 'API',
      action: 'RESELLER_ORDER_DELIVERED',
      targetType: 'order',
      targetId: order.id,
      requestId,
      summary: { orderNumber: order.orderNumber, totalCents, viaApiKey: rAuth.viaApiKey },
    });

    return jsonResponse(
      {
        order: {
          id: order.id,
          orderNumber: order.orderNumber,
          status: 'DELIVERED',
          totalCents,
          discountBps: rAuth.discountBps,
        },
        deliveredCodes,
      },
      201,
      headers,
    );
  }

  if (method === 'GET' && pathname === '/api/v1/admin/resellers') {
    requirePermission(await resolveAuth(request), 'reseller:manage');
    if (!enterpriseRepo) return jsonResponse({ items: [], total: 0 }, 200, headers);
    const list = await enterpriseRepo.listResellers();
    const items = await Promise.all(
      list.map(async (r) => {
        const u = authRepo ? await authRepo.getUserById(r.userId) : null;
        return { ...r, username: u?.username ?? r.userId, email: u?.email ?? '' };
      }),
    );
    return jsonResponse({ items, total: items.length }, 200, headers);
  }

  const resellerPatchMatch = pathname.match(/^\/api\/v1\/admin\/resellers\/([^/]+)$/);
  if (method === 'PATCH' && resellerPatchMatch) {
    const auth = requirePermission(await resolveAuth(request), 'reseller:manage', { requireMfa: true });
    if (!enterpriseRepo) throw new AppError(503, 'INTERNAL_ERROR', 'Enterprise repository unavailable');
    const resellerId = decodeURIComponent(resellerPatchMatch[1]);
    const body = await readJsonBody(request);
    if (!isPlainObject(body)) throw badRequest('Body must be an object');

    const status =
      typeof body.status === 'string' && VALID_RESELLER_STATUSES.has(body.status as ResellerStatus)
        ? (body.status as ResellerStatus)
        : undefined;
    const tier =
      typeof body.tier === 'string' && VALID_RESELLER_TIERS.has(body.tier as ResellerTier)
        ? (body.tier as ResellerTier)
        : undefined;
    const discountBps =
      typeof body.discountBps === 'number' && Number.isInteger(body.discountBps)
        ? body.discountBps
        : tier
          ? TIER_DEFAULT_DISCOUNT_BPS[tier]
          : undefined;
    const commissionBps =
      typeof body.commissionBps === 'number' && Number.isInteger(body.commissionBps)
        ? body.commissionBps
        : tier
          ? TIER_DEFAULT_COMMISSION_BPS[tier]
          : undefined;

    const updated = await enterpriseRepo.updateReseller(resellerId, {
      status,
      tier,
      discountBps,
      commissionBps,
      approvedBy: auth.userId,
    });

    if (status === 'APPROVED' && authRepo) {
      const roles = await authRepo.getUserRoles(updated.userId);
      if (!roles.includes('RESELLER')) {
        await authRepo.setUserRoles(updated.userId, [...roles, 'RESELLER']);
      }
    }

    await repo.appendAuditLog({
      actorId: auth.userId,
      actorRole: auth.roles[0] ?? null,
      surface: 'ADMIN',
      action: 'RESELLER_UPDATED',
      targetType: 'reseller',
      targetId: resellerId,
      requestId,
      summary: { status: updated.status, tier: updated.tier, discountBps: updated.discountBps },
    });

    return jsonResponse({ reseller: updated }, 200, headers);
  }

  return null;
}
