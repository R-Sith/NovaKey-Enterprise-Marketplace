/**
 * Centralized NovaKey Enterprise Marketplace API (Stage 2 Foundation).
 * Pure Web Standard Request -> Response handler shared by:
 *   1. Cloudflare Workers + D1 + Durable Objects (`src/worker.ts`)
 *   2. Local Express preview server (`/server.ts`)
 */

import { createAuthService, type AuthTokenDispatch } from './auth/routes';
import type { AuthRepository } from './auth/store';
import type { exchangeOAuthCodeForProfile } from './auth/oauth';
import {
  computeCodeFingerprint,
  decryptDigitalCode,
  encryptDigitalCode,
  generateId,
  generateRandomKeyBase64Url,
  sha256Hex,
  verifyWebhookSignatureHex,
} from './crypto';
import type { MarketplaceRepository } from './db/repository';
import type { OrderRepository } from './db/ordersRepository';
import type { CustomerRepository } from './db/customerRepository';
import type { EnterpriseRepository } from './db/enterpriseRepository';
import { handleEnterpriseRoutes } from './routes/enterpriseRoutes';
import {
  computeAverageRating,
  validateCreateTicketInput,
  validateReviewInput,
  validateSandboxTopupCents,
  validateTicketMessageInput,
} from './customer';
import {
  AppError,
  badRequest,
  conflict,
  forbidden,
  notFound,
  serializeErrorResponse,
  unauthorized,
  validationError,
} from './errors';
import {
  computeCouponDiscountCents,
  normalizeOrderItemsInput,
  parsePaymentProvider,
} from './orders';
import {
  buildSecurityHeaders,
  getClientIp,
  jsonResponse,
  readJsonBody,
  verifyMutationOrigin,
} from './middleware';
import { RateLimiter } from './rateLimit';
import { requirePermission } from './rbac';
import type { AuthContext, WorkerEnv } from './types';
import { parseCodeCsv, parseCodeLines } from './inventory';
import {
  isPlainObject,
  parseCodeStatusFilter,
  parsePositiveInt,
  sanitizeSearchQuery,
  validateCodeImportInput,
  validateCreateProductInput,
  validateRawCsvImportInput,
  validateReserveCodesInput,
  validateUpdateProductInput,
} from './validation';

export type AuthResolver = (request: Request, env: WorkerEnv) => Promise<AuthContext | null>;

export interface ApiAppOptions {
  repo: MarketplaceRepository;
  authRepo?: AuthRepository;
  orderRepo?: OrderRepository;
  customerRepo?: CustomerRepository;
  enterpriseRepo?: EnterpriseRepository;
  env: WorkerEnv;
  rateLimiter?: RateLimiter;
  authResolver?: AuthResolver;
  onTokenDispatch?: (dispatch: AuthTokenDispatch) => void | Promise<void>;
  oauthExchangeOverride?: typeof exchangeOAuthCodeForProfile;
  runtimeName?: 'cloudflare-workers' | 'node-preview' | 'test';
  adapterName?: 'd1' | 'memory';
}

interface CryptoKeyCache {
  encryptionKey: string;
  hmacKey: string;
}

export function createApiApp(options: ApiAppOptions) {
  const { repo, orderRepo, customerRepo, enterpriseRepo, env } = options;
  const rateLimiter = options.rateLimiter ?? new RateLimiter();
  const runtimeName = options.runtimeName ?? 'cloudflare-workers';
  const adapterName = options.adapterName ?? (env.DB ? 'd1' : 'memory');

  // Ephemeral CSPRNG fallback strictly for non-production local/test runs when env keys are unset
  let ephemeralKeys: CryptoKeyCache | null = null;
  function getVaultKeys(): CryptoKeyCache {
    if (env.CODE_ENCRYPTION_KEY && env.CODE_HMAC_KEY) {
      return {
        encryptionKey: env.CODE_ENCRYPTION_KEY,
        hmacKey: env.CODE_HMAC_KEY,
      };
    }
    if (env.ENVIRONMENT === 'production') {
      throw new AppError(
        500,
        'INTERNAL_ERROR',
        'Vault encryption keys are not configured in the server environment.',
      );
    }
    if (!ephemeralKeys) {
      ephemeralKeys = {
        encryptionKey: generateRandomKeyBase64Url(32),
        hmacKey: generateRandomKeyBase64Url(32),
      };
    }
    return ephemeralKeys;
  }

  const authService = options.authRepo
    ? createAuthService({
        authRepo: options.authRepo,
        auditRepo: repo,
        env,
        rateLimiter,
        getVaultKey: () => getVaultKeys().encryptionKey,
        onTokenDispatch: options.onTokenDispatch,
        oauthExchangeOverride: options.oauthExchangeOverride,
      })
    : null;

  async function resolveAuth(request: Request): Promise<AuthContext | null> {
    if (options.authResolver) {
      return options.authResolver(request, env);
    }
    if (authService) {
      return authService.resolveSessionAuth(request);
    }
    return null;
  }

  async function handleRequest(request: Request): Promise<Response> {
    const requestId = request.headers.get('X-Request-Id')?.slice(0, 64) || generateId('req');
    const headers = buildSecurityHeaders(request, env, requestId);

    if (request.method.toUpperCase() === 'OPTIONS') {
      return new Response(null, { status: 204, headers });
    }

    try {
      const url = new URL(request.url);
      const pathname = url.pathname.replace(/\/+$/, '') || '/';
      const method = request.method.toUpperCase();
      const clientIp = getClientIp(request);

      verifyMutationOrigin(request, env);

      // Baseline IP rate limit (stricter limits apply per sensitive route)
      const rl = await rateLimiter.enforce(`global:${clientIp}`, 120, 60, env.RATE_LIMIT_KV);
      headers.set('X-RateLimit-Limit', String(rl.limit));
      headers.set('X-RateLimit-Remaining', String(rl.remaining));

      // ─── Stage 3 Authentication, OAuth Callback, MFA & Sessions ─────────
      if (authService) {
        const authResponse = await authService.handleAuthRoute(request, url.pathname, headers, requestId);
        if (authResponse) {
          return authResponse;
        }
      }

      // ─── Health & Stage Readiness ────────────────────────────────────────
      if (method === 'GET' && pathname === '/api/v1/health') {
        const rolesConfigured = await repo.countRoles();
        return jsonResponse(
          {
            status: 'ok',
            service: 'novakey-api',
            version: env.API_VERSION ?? 'v1',
            runtime: runtimeName,
            databaseAdapter: adapterName,
            durableObjectLock: Boolean(env.INVENTORY_LOCK),
            rolesConfigured,
            stage: 13,
            timestamp: new Date().toISOString(),
          },
          200,
          headers,
        );
      }

      // ─── Public Storefront Catalog ───────────────────────────────────────
      if (method === 'GET' && pathname === '/api/v1/store/categories') {
        const categories = await repo.listCategories();
        return jsonResponse({ items: categories, total: categories.length }, 200, headers);
      }

      if (method === 'GET' && pathname === '/api/v1/store/products') {
        const limit = parsePositiveInt(url.searchParams.get('limit'), 20, 1, 100);
        const offset = parsePositiveInt(url.searchParams.get('offset'), 0, 0, 10_000);
        const categorySlug = url.searchParams.get('category')?.trim() || undefined;
        const region = url.searchParams.get('region')?.trim().toUpperCase() || undefined;
        const search = sanitizeSearchQuery(url.searchParams.get('search')) || undefined;
        const featured = url.searchParams.get('featured') === 'true' ? true : undefined;
        const flashSale = url.searchParams.get('flashSale') === 'true' ? true : undefined;

        const result = await repo.listProducts({
          categorySlug,
          region,
          search,
          featured,
          flashSale,
          limit,
          offset,
        });

        return jsonResponse(
          { items: result.items, total: result.total, limit, offset },
          200,
          headers,
        );
      }

      const productSlugMatch = pathname.match(/^\/api\/v1\/store\/products\/([a-z0-9-]+)$/);
      if (method === 'GET' && productSlugMatch) {
        const product = await repo.getProductBySlug(productSlugMatch[1]);
        if (!product) {
          throw notFound('Product not found');
        }
        return jsonResponse({ item: product }, 200, headers);
      }

      // ─── Stage 6 Public Coupon Check ─────────────────────────────────────
      if (method === 'GET' && pathname === '/api/v1/store/coupons/check' && orderRepo) {
        const rawCode = url.searchParams.get('code')?.trim().toUpperCase() ?? '';
        const subtotalCents = parsePositiveInt(url.searchParams.get('subtotalCents'), 0, 0, 100_000_000);
        if (!rawCode) {
          throw validationError('Coupon code is required', { code: 'Required' });
        }
        const rawCoupon =
          (await orderRepo.getCouponByCode(rawCode)) ??
          (enterpriseRepo
            ? (await enterpriseRepo.listCoupons()).find((c) => c.code.toUpperCase() === rawCode) ?? null
            : null);
        const coupon = rawCoupon;
        if (!coupon) {
          return jsonResponse({ valid: false, discountCents: 0, reason: 'Coupon not found' }, 200, headers);
        }
        const evalResult = computeCouponDiscountCents(subtotalCents, coupon);
        return jsonResponse(
          {
            valid: evalResult.valid,
            code: coupon.code,
            discountCents: evalResult.discountCents,
            reason: evalResult.reason ?? null,
          },
          200,
          headers,
        );
      }

      // ─── Stage 6 Orders, Verified Payment Webhooks & Atomic Delivery ─────
      async function processVerifiedPayment(
        provider: string,
        externalEventId: string,
        orderId: string,
        providerTxId: string,
        amountCents: number,
        currency: string,
        payloadHash: string,
      ) {
        if (!orderRepo) {
          throw new AppError(500, 'INTERNAL_ERROR', 'Order repository not configured');
        }
        const order = await orderRepo.getOrderById(orderId);
        if (!order) {
          throw notFound('Order not found');
        }

        const eventRecord = await orderRepo.recordWebhookEvent({
          provider,
          externalEventId,
          signatureValid: true,
          payloadHash,
        });
        if (eventRecord.alreadyProcessed || order.status === 'DELIVERED') {
          return { idempotent: true, status: order.status, orderId: order.id };
        }

        if (amountCents !== order.totalCents || currency.toUpperCase() !== order.currency.toUpperCase()) {
          throw conflict('Payment amount or currency does not match server order total');
        }

        const verifiedProvider = parsePaymentProvider(provider);
        if (!verifiedProvider) {
          throw badRequest(`Unsupported payment provider: ${provider}`);
        }

        const payment = await orderRepo.recordPaymentTransaction({
          orderId: order.id,
          provider: verifiedProvider,
          providerTxId,
          amountCents,
          currency: order.currency,
          status: 'CAPTURED',
          verifiedServerSideAt: new Date().toISOString(),
          webhookEventId: eventRecord.id,
        });

        const delivery = await orderRepo.markCodesSoldAndDeliverOrder(
          order.id,
          order.userId,
          payment.id,
        );
        await orderRepo.markWebhookProcessed(eventRecord.id);

        await repo.appendAuditLog({
          actorId: order.userId,
          actorRole: 'CUSTOMER',
          surface: 'WEBHOOK',
          action: 'ORDER_PAID_AND_DELIVERED',
          targetType: 'order',
          targetId: order.id,
          requestId,
          summary: {
            provider: verifiedProvider,
            paymentId: payment.id,
            deliveredCount: delivery.deliveredCodeIds.length,
            amountCents,
          },
        });

        return {
          idempotent: false,
          status: delivery.status,
          orderId: order.id,
          paymentId: payment.id,
          deliveredCount: delivery.deliveredCodeIds.length,
        };
      }

      const webhookMatch = pathname.match(/^\/api\/v1\/webhooks\/payments\/([a-zA-Z0-9_-]+)$/);
      if (method === 'POST' && webhookMatch && orderRepo) {
        const provider = webhookMatch[1].toUpperCase();
        if (!parsePaymentProvider(provider)) {
          throw badRequest(`Unsupported payment provider: ${provider}`);
        }
        const rawBody = await request.text();
        if (rawBody.length > 128 * 1024) {
          throw badRequest('Webhook payload too large');
        }
        const signatureHex = request.headers.get('X-Webhook-Signature') ?? '';
        const webhookSecret =
          env.PAYMENT_WEBHOOK_SECRET ||
          (env.ENVIRONMENT !== 'production' ? getVaultKeys().hmacKey : '');
        if (!webhookSecret) {
          throw new AppError(500, 'INTERNAL_ERROR', 'PAYMENT_WEBHOOK_SECRET is not configured');
        }

        const sigValid =
          signatureHex.length > 0 &&
          (await verifyWebhookSignatureHex(rawBody, signatureHex, webhookSecret));
        const payloadHash = await sha256Hex(rawBody);

        if (!sigValid) {
          await repo.appendAuditLog({
            actorId: null,
            actorRole: null,
            surface: 'WEBHOOK',
            action: 'WEBHOOK_SIGNATURE_REJECTED',
            targetType: 'webhook',
            targetId: provider,
            requestId,
            summary: { provider, payloadHash },
          });
          throw unauthorized('Invalid webhook signature');
        }

        let payload: Record<string, unknown>;
        try {
          const parsed: unknown = JSON.parse(rawBody);
          if (!isPlainObject(parsed)) throw new Error('Expected JSON object');
          payload = parsed;
        } catch {
          throw badRequest('Invalid webhook JSON body');
        }

        const externalEventId = typeof payload.eventId === 'string' ? payload.eventId.trim() : '';
        const orderId = typeof payload.orderId === 'string' ? payload.orderId.trim() : '';
        const providerTxId =
          typeof payload.transactionId === 'string' ? payload.transactionId.trim() : generateId('tx');
        const amountCents = payload.amountCents;
        const currency = typeof payload.currency === 'string' ? payload.currency.trim().toUpperCase() : 'USD';
        if (!externalEventId || !orderId || typeof amountCents !== 'number' || !Number.isInteger(amountCents)) {
          throw validationError('Webhook requires eventId, orderId, and integer amountCents', {
            eventId: externalEventId ? '' : 'Required string',
            orderId: orderId ? '' : 'Required string',
            amountCents:
              typeof amountCents === 'number' && Number.isInteger(amountCents) ? '' : 'Required integer',
          });
        }

        const result = await processVerifiedPayment(
          provider,
          externalEventId,
          orderId,
          providerTxId,
          amountCents,
          currency,
          payloadHash,
        );
        return jsonResponse(result, 200, headers);
      }

      if (method === 'POST' && pathname === '/api/v1/orders' && orderRepo) {
        const auth = requirePermission(await resolveAuth(request), 'orders:create', {
          requireMfa: false,
        });
        const body = await readJsonBody(request);
        if (!isPlainObject(body)) {
          throw badRequest('Request body must be a JSON object');
        }
        const lines = normalizeOrderItemsInput(body.items);
        const provider = parsePaymentProvider(body.paymentProvider ?? 'STRIPE');
        if (!provider) {
          throw validationError('Unsupported paymentProvider', {
            paymentProvider: 'Choose STRIPE, PAYPAL, ABA_PAYWAY, BAKONG_KHQR, or WALLET',
          });
        }
        const couponCode =
          typeof body.couponCode === 'string' && body.couponCode.trim()
            ? body.couponCode.trim().toUpperCase()
            : null;

        // Recompute authoritative prices strictly from DB catalog (never trust client amounts)
        let subtotalCents = 0;
        const resolvedLines: Array<{
          productId: string;
          productTitle: string;
          quantity: number;
          unitPriceCents: number;
        }> = [];
        for (const line of lines) {
          const product = await repo.getProductById(line.productId);
          if (!product || !product.isActive) {
            throw notFound(`Product unavailable: ${line.productId}`);
          }
          const unitPriceCents = Math.max(0, product.priceCents - product.discountCents);
          subtotalCents += unitPriceCents * line.quantity;
          resolvedLines.push({
            productId: product.id,
            productTitle: product.title,
            quantity: line.quantity,
            unitPriceCents,
          });
        }

        let discountCents = 0;
        let couponId: string | null = null;
        if (couponCode) {
          const coupon =
            (await orderRepo.getCouponByCode(couponCode)) ??
            (enterpriseRepo
              ? (await enterpriseRepo.listCoupons()).find(
                  (c) => c.code.toUpperCase() === couponCode.toUpperCase(),
                ) ?? null
              : null);
          if (!coupon) {
            throw validationError(`Coupon code not found: ${couponCode}`, {
              couponCode: 'Invalid coupon code',
            });
          }
          const evaluated = computeCouponDiscountCents(subtotalCents, coupon);
          if (!evaluated.valid) {
            throw validationError(evaluated.reason ?? 'Coupon cannot be applied', {
              couponCode: evaluated.reason ?? 'Invalid coupon',
            });
          }
          discountCents = evaluated.discountCents;
          couponId = coupon.id;
        }

        const totalCents = Math.max(0, subtotalCents - discountCents);
        const tempOrderRef = generateId('ord_hold');
        const reservedEntries: Array<{ productId: string; codeIds: string[] }> = [];

        // Reserve codes atomically per SKU; roll back prior holds if any subsequent SKU fails
        try {
          for (const line of resolvedLines) {
            let reservedIds: string[];
            if (env.INVENTORY_LOCK) {
              const stubId = env.INVENTORY_LOCK.idFromName(line.productId);
              const stub = env.INVENTORY_LOCK.get(stubId);
              const doRes = await stub.fetch('https://inventory-lock.internal/reserve', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-Request-Id': requestId },
                body: JSON.stringify({
                  orderId: tempOrderRef,
                  productId: line.productId,
                  quantity: line.quantity,
                  ttlSeconds: 600,
                }),
              });
              if (!doRes.ok) {
                throw new AppError(409, 'INSUFFICIENT_STOCK', `Insufficient stock for ${line.productTitle}`);
              }
              const doPayload = (await doRes.json()) as { reservation: { reservedCodeIds: string[] } };
              reservedIds = doPayload.reservation.reservedCodeIds;
            } else {
              const res = await repo.reserveDigitalCodes(
                tempOrderRef,
                line.productId,
                line.quantity,
                600,
              );
              reservedIds = res.reservedCodeIds;
            }
            reservedEntries.push({ productId: line.productId, codeIds: reservedIds });
          }
        } catch (err) {
          // Best-effort rollback of any holds obtained before failure
          if ('releaseCodesByIds' in repo && typeof repo.releaseCodesByIds === 'function') {
            const rollbackIds = reservedEntries.flatMap((e) => e.codeIds);
            await (repo as { releaseCodesByIds: (ids: string[], oid: string, now: string) => Promise<number> })
              .releaseCodesByIds(rollbackIds, tempOrderRef, new Date().toISOString());
          }
          throw err;
        }

        const order = await orderRepo.createOrderWithItems({
          userId: auth.userId,
          currency: 'USD',
          subtotalCents,
          discountCents,
          totalCents,
          couponId,
          items: resolvedLines.map((line, idx) => ({
            productId: line.productId,
            productTitle: line.productTitle,
            quantity: line.quantity,
            unitPriceCents: line.unitPriceCents,
            assignedCodeIds: reservedEntries[idx].codeIds,
          })),
        });

        // Re-tag reserved code holds from temporary ref to persisted order.id
        if (env.DB) {
          await env.DB.batch(
            reservedEntries.flatMap((e) => e.codeIds).map((codeId) =>
              env.DB!.prepare(
                `UPDATE digital_codes SET reserved_by_order_id = ?1 WHERE id = ?2 AND reserved_by_order_id = ?3`,
              ).bind(order.id, codeId, tempOrderRef),
            ),
          );
        } else if ('retagReservedCodes' in repo && typeof repo.retagReservedCodes === 'function') {
          await (repo as { retagReservedCodes: (ids: string[], fromOid: string, toOid: string) => Promise<void> })
            .retagReservedCodes(reservedEntries.flatMap((e) => e.codeIds), tempOrderRef, order.id);
        }

        await repo.appendAuditLog({
          actorId: auth.userId,
          actorRole: auth.roles[0] ?? 'CUSTOMER',
          surface: 'STORE',
          action: 'ORDER_CREATED_AND_RESERVED',
          targetType: 'order',
          targetId: order.id,
          requestId,
          summary: {
            orderNumber: order.orderNumber,
            provider,
            totalCents: order.totalCents,
            itemCount: order.items.reduce((s, i) => s + i.quantity, 0),
          },
        });

        // Never return digital codes in PENDING_PAYMENT response
        return jsonResponse(
          {
            order: {
              ...order,
              items: order.items.map(({ assignedCodeIds: _hidden, ...rest }) => rest),
            },
            paymentSession: {
              provider,
              amountCents: order.totalCents,
              currency: order.currency,
              expiresInSeconds: 600,
              sandboxAllowed: env.ENVIRONMENT !== 'production',
            },
          },
          201,
          headers,
        );
      }

      if (method === 'GET' && pathname === '/api/v1/orders' && orderRepo) {
        const auth = requirePermission(await resolveAuth(request), 'orders:read_self', {
          requireMfa: false,
        });
        const items = await orderRepo.listOrdersByUser(auth.userId, 50);
        return jsonResponse(
          {
            items: items.map((order) => ({
              ...order,
              items: order.items.map(({ assignedCodeIds, ...rest }) => ({
                ...rest,
                codeCount: assignedCodeIds.length,
              })),
            })),
            total: items.length,
          },
          200,
          headers,
        );
      }

      const orderCodesMatch = pathname.match(/^\/api\/v1\/orders\/([a-zA-Z0-9_-]+)\/codes$/);
      if (method === 'GET' && orderCodesMatch && orderRepo) {
        const auth = requirePermission(await resolveAuth(request), 'orders:read_self', {
          requireMfa: false,
        });
        const order = await orderRepo.getOrderById(orderCodesMatch[1]);
        if (!order) {
          throw notFound('Order not found');
        }
        if (order.userId !== auth.userId) {
          throw forbidden('You can only access digital codes from your own orders');
        }
        if (order.status !== 'DELIVERED') {
          throw forbidden('Digital codes are only released after verified payment confirmation');
        }

        const keys = getVaultKeys();
        const delivered: Array<{
          codeId: string;
          productId: string;
          productTitle: string;
          plaintext: string;
          deliveredAt: string | null;
        }> = [];
        for (const item of order.items) {
          for (const codeId of item.assignedCodeIds) {
            const record = await repo.getCodeRecordById(codeId);
            if (!record || record.soldToUserId !== auth.userId || record.status !== 'SOLD') {
              continue;
            }
            const plaintext = await decryptDigitalCode(
              {
                ciphertext: record.codeCiphertext,
                iv: record.codeIv,
                authTag: record.codeAuthTag,
                keyVersion: record.keyVersion,
              },
              keys.encryptionKey,
            );
            delivered.push({
              codeId: record.id,
              productId: item.productId,
              productTitle: item.productTitle ?? item.productId,
              plaintext,
              deliveredAt: record.deliveredAt,
            });
          }
        }

        await repo.appendAuditLog({
          actorId: auth.userId,
          actorRole: auth.roles[0] ?? 'CUSTOMER',
          surface: 'STORE',
          action: 'DIGITAL_CODES_VIEWED',
          targetType: 'order',
          targetId: order.id,
          requestId,
          summary: { count: delivered.length },
        });

        headers.set('Cache-Control', 'no-store');
        return jsonResponse({ orderId: order.id, orderNumber: order.orderNumber, codes: delivered }, 200, headers);
      }

      const orderCancelMatch = pathname.match(/^\/api\/v1\/orders\/([a-zA-Z0-9_-]+)\/cancel$/);
      if (method === 'POST' && orderCancelMatch && orderRepo) {
        const auth = requirePermission(await resolveAuth(request), 'orders:create', {
          requireMfa: false,
        });
        const cancelled = await orderRepo.cancelPendingOrder(orderCancelMatch[1], auth.userId);
        await repo.appendAuditLog({
          actorId: auth.userId,
          actorRole: auth.roles[0] ?? 'CUSTOMER',
          surface: 'STORE',
          action: 'ORDER_CANCELLED_BY_CUSTOMER',
          targetType: 'order',
          targetId: cancelled.order.id,
          requestId,
          summary: { releasedCodes: cancelled.releasedCodeIds.length },
        });
        return jsonResponse({ order: cancelled.order, releasedCount: cancelled.releasedCodeIds.length }, 200, headers);
      }

      const orderSandboxPayMatch = pathname.match(
        /^\/api\/v1\/orders\/([a-zA-Z0-9_-]+)\/confirm-sandbox-payment$/,
      );
      if (method === 'POST' && orderSandboxPayMatch && orderRepo) {
        if (env.ENVIRONMENT === 'production') {
          throw forbidden('Sandbox payment confirmation is disabled in production');
        }
        const auth = requirePermission(await resolveAuth(request), 'orders:create', {
          requireMfa: false,
        });
        const order = await orderRepo.getOrderById(orderSandboxPayMatch[1]);
        if (!order) throw notFound('Order not found');
        if (order.userId !== auth.userId) throw forbidden('You do not own this order');

        const body = await readJsonBody(request).catch(() => ({}));
        const provider =
          isPlainObject(body) && parsePaymentProvider(body.provider)
            ? parsePaymentProvider(body.provider)!
            : 'STRIPE';

        const syntheticEventId = `sbx_evt_${order.id}`;
        const syntheticTxId = `sbx_tx_${order.id}`;
        const payloadHash = await sha256Hex(`${syntheticEventId}:${order.totalCents}`);
        const result = await processVerifiedPayment(
          provider,
          syntheticEventId,
          order.id,
          syntheticTxId,
          order.totalCents,
          order.currency,
          payloadHash,
        );
        return jsonResponse(result, 200, headers);
      }

      // ─── Stage 7: Atomic Wallet Payment for Pending Orders ───────────────
      const orderWalletPayMatch = pathname.match(
        /^\/api\/v1\/orders\/([a-zA-Z0-9_-]+)\/pay-with-wallet$/,
      );
      if (method === 'POST' && orderWalletPayMatch && orderRepo && customerRepo) {
        const auth = requirePermission(await resolveAuth(request), 'orders:create', {
          requireMfa: false,
        });
        const order = await orderRepo.getOrderById(orderWalletPayMatch[1]);
        if (!order) throw notFound('Order not found');
        if (order.userId !== auth.userId) throw forbidden('You do not own this order');

        if (order.status === 'DELIVERED') {
          const wallet = await customerRepo.getOrCreateWallet(auth.userId, order.currency);
          return jsonResponse(
            {
              idempotentReplay: true,
              status: order.status,
              orderId: order.id,
              walletBalanceCents: wallet.balanceCents,
            },
            200,
            headers,
          );
        }
        if (order.status !== 'PENDING_PAYMENT') {
          throw conflict(`Order cannot be paid from status ${order.status}`);
        }

        const debitResult = await customerRepo.applyWalletEntry({
          userId: auth.userId,
          currency: order.currency,
          entryType: 'PURCHASE',
          amountCents: -order.totalCents,
          referenceType: 'order',
          referenceId: order.id,
          idempotencyKey: `wallet_pay_${order.id}`,
          actorId: auth.userId,
          note: `Payment for order ${order.orderNumber}`,
        });

        try {
          const payment = await orderRepo.recordPaymentTransaction({
            orderId: order.id,
            provider: 'WALLET',
            providerTxId: `wtx_${order.id}`,
            amountCents: order.totalCents,
            currency: order.currency,
            status: 'CAPTURED',
            verifiedServerSideAt: new Date().toISOString(),
            webhookEventId: null,
          });
          await orderRepo.setOrderWalletApplied(order.id, order.totalCents);
          await orderRepo.updateOrderStatus(order.id, 'PAID');
          const delivery = await orderRepo.markCodesSoldAndDeliverOrder(
            order.id,
            order.userId,
            payment.id,
          );

          await repo.appendAuditLog({
            actorId: auth.userId,
            actorRole: auth.roles[0] ?? 'CUSTOMER',
            surface: 'STORE',
            action: 'ORDER_PAID_WITH_WALLET',
            targetType: 'order',
            targetId: order.id,
            requestId,
            summary: {
              orderNumber: order.orderNumber,
              amountCents: order.totalCents,
              deliveredCount: delivery.deliveredCodeIds.length,
              balanceAfterCents: debitResult.wallet.balanceCents,
            },
          });

          return jsonResponse(
            {
              status: delivery.status,
              orderId: order.id,
              paymentId: payment.id,
              deliveredCount: delivery.deliveredCodeIds.length,
              walletBalanceCents: debitResult.wallet.balanceCents,
            },
            200,
            headers,
          );
        } catch (deliveryErr) {
          // Automatic compensating credit if code delivery fails after wallet debit
          await customerRepo.applyWalletEntry({
            userId: auth.userId,
            currency: order.currency,
            entryType: 'REFUND_CREDIT',
            amountCents: order.totalCents,
            referenceType: 'order_refund',
            referenceId: order.id,
            idempotencyKey: `wallet_refund_fail_${order.id}`,
            actorId: 'system',
            note: `Automatic refund for failed delivery on ${order.orderNumber}`,
          });
          throw deliveryErr;
        }
      }

      // ─── Stage 7: Public Product Reviews ─────────────────────────────────
      const productReviewsMatch = pathname.match(
        /^\/api\/v1\/store\/products\/([a-zA-Z0-9_-]+)\/reviews$/,
      );
      if (method === 'GET' && productReviewsMatch && customerRepo) {
        const reviews = await customerRepo.listReviewsByProduct(productReviewsMatch[1]);
        const summary = computeAverageRating(reviews);
        return jsonResponse(
          {
            items: reviews.map(({ userId: _u, ...safe }) => safe),
            averageRating: summary.average,
            total: summary.count,
          },
          200,
          headers,
        );
      }

      // ─── Stage 7: Customer Dashboard, Wallet, Wishlist, Reviews, Referrals, Tickets ─
      if (method === 'GET' && pathname === '/api/v1/customer/overview' && customerRepo) {
        const auth = requirePermission(await resolveAuth(request), 'customer:self', {
          requireMfa: false,
        });
        const [wallet, wishlist, reviews, referrals, tickets, userOrders] = await Promise.all([
          customerRepo.getOrCreateWallet(auth.userId),
          customerRepo.listWishlist(auth.userId),
          customerRepo.listReviewsByUser(auth.userId),
          customerRepo.getOrCreateReferralSummary(auth.userId),
          customerRepo.listTicketsByUser(auth.userId),
          orderRepo ? orderRepo.listOrdersByUser(auth.userId, 200) : Promise.resolve([]),
        ]);
        const deliveredOrders = userOrders.filter((o) => o.status === 'DELIVERED');
        const deliveredKeysCount = deliveredOrders.reduce(
          (sum, o) => sum + o.items.reduce((s, i) => s + i.assignedCodeIds.length, 0),
          0,
        );
        const openTicketsCount = tickets.filter(
          (t) => t.status === 'OPEN' || t.status === 'IN_PROGRESS',
        ).length;
        return jsonResponse(
          {
            wallet,
            stats: {
              ordersTotal: userOrders.length,
              deliveredOrders: deliveredOrders.length,
              deliveredKeysCount,
              wishlistCount: wishlist.length,
              reviewsCount: reviews.length,
              openTicketsCount,
              referralsCount: referrals.totalReferrals,
            },
            referralCode: referrals.code,
          },
          200,
          headers,
        );
      }

      if (method === 'GET' && pathname === '/api/v1/customer/wallet' && customerRepo) {
        const auth = requirePermission(await resolveAuth(request), 'customer:self', {
          requireMfa: false,
        });
        const [wallet, entries] = await Promise.all([
          customerRepo.getOrCreateWallet(auth.userId),
          customerRepo.listWalletLedger(auth.userId, 100),
        ]);
        return jsonResponse(
          {
            wallet,
            entries,
            sandboxTopupEnabled: env.ENVIRONMENT !== 'production',
          },
          200,
          headers,
        );
      }

      if (method === 'POST' && pathname === '/api/v1/customer/wallet/sandbox-topup' && customerRepo) {
        if (env.ENVIRONMENT === 'production') {
          throw forbidden('Sandbox wallet top-ups are disabled in production');
        }
        const auth = requirePermission(await resolveAuth(request), 'customer:self', {
          requireMfa: false,
        });
        const body = await readJsonBody(request);
        if (!isPlainObject(body)) {
          throw badRequest('Request body must be a JSON object');
        }
        const amountCents = validateSandboxTopupCents(body.amountCents);
        const clientKey =
          typeof body.idempotencyKey === 'string' && body.idempotencyKey.trim()
            ? body.idempotencyKey.trim().slice(0, 120)
            : generateId('sbx_top');

        const result = await customerRepo.applyWalletEntry({
          userId: auth.userId,
          entryType: 'DEPOSIT',
          amountCents,
          referenceType: 'sandbox_topup',
          referenceId: clientKey,
          idempotencyKey: `topup_${auth.userId}_${clientKey}`,
          actorId: auth.userId,
          note: 'Sandbox wallet top-up',
        });

        if (!result.replayed) {
          await repo.appendAuditLog({
            actorId: auth.userId,
            actorRole: auth.roles[0] ?? 'CUSTOMER',
            surface: 'STORE',
            action: 'WALLET_SANDBOX_TOPUP',
            targetType: 'wallet',
            targetId: auth.userId,
            requestId,
            summary: { amountCents, balanceAfterCents: result.wallet.balanceCents },
          });
        }
        return jsonResponse(result, 200, headers);
      }

      if (method === 'GET' && pathname === '/api/v1/customer/wishlist' && customerRepo) {
        const auth = requirePermission(await resolveAuth(request), 'customer:self', {
          requireMfa: false,
        });
        const rows = await customerRepo.listWishlist(auth.userId);
        const hydrated = await Promise.all(
          rows.map(async (row) => {
            const product = await repo.getProductById(row.productId);
            return product ? { ...row, product } : null;
          }),
        );
        return jsonResponse(
          { items: hydrated.filter((item): item is NonNullable<typeof item> => Boolean(item)) },
          200,
          headers,
        );
      }

      const wishlistProductMatch = pathname.match(
        /^\/api\/v1\/customer\/wishlist\/([a-zA-Z0-9_-]+)$/,
      );
      if (method === 'POST' && wishlistProductMatch && customerRepo) {
        const auth = requirePermission(await resolveAuth(request), 'customer:self', {
          requireMfa: false,
        });
        const product = await repo.getProductById(wishlistProductMatch[1]);
        if (!product) throw notFound('Product not found');
        const item = await customerRepo.addWishlist(auth.userId, product.id);
        return jsonResponse({ item }, 200, headers);
      }
      if (method === 'DELETE' && wishlistProductMatch && customerRepo) {
        const auth = requirePermission(await resolveAuth(request), 'customer:self', {
          requireMfa: false,
        });
        const removed = await customerRepo.removeWishlist(auth.userId, wishlistProductMatch[1]);
        return jsonResponse({ removed }, 200, headers);
      }

      if (method === 'GET' && pathname === '/api/v1/customer/reviews' && customerRepo) {
        const auth = requirePermission(await resolveAuth(request), 'customer:self', {
          requireMfa: false,
        });
        const items = await customerRepo.listReviewsByUser(auth.userId);
        return jsonResponse({ items }, 200, headers);
      }

      if (method === 'POST' && pathname === '/api/v1/customer/reviews' && customerRepo) {
        const auth = requirePermission(await resolveAuth(request), 'customer:self', {
          requireMfa: false,
        });
        const body = await readJsonBody(request);
        if (!isPlainObject(body)) throw badRequest('Request body must be a JSON object');
        const input = validateReviewInput(body);
        const product = await repo.getProductById(input.productId);
        if (!product) throw notFound('Product not found');

        let verifiedPurchase = false;
        if (orderRepo) {
          const userOrders = await orderRepo.listOrdersByUser(auth.userId, 200);
          verifiedPurchase = userOrders.some(
            (o) =>
              o.status === 'DELIVERED' && o.items.some((item) => item.productId === product.id),
          );
        }

        const userRecord = options.authRepo
          ? await options.authRepo.getUserById(auth.userId)
          : null;
        const review = await customerRepo.upsertReview({
          productId: product.id,
          userId: auth.userId,
          username: userRecord?.username ?? 'Member',
          rating: input.rating,
          comment: input.comment,
          verifiedPurchase,
        });
        return jsonResponse({ review }, 201, headers);
      }

      if (method === 'GET' && pathname === '/api/v1/customer/referrals' && customerRepo) {
        const auth = requirePermission(await resolveAuth(request), 'customer:self', {
          requireMfa: false,
        });
        const summary = await customerRepo.getOrCreateReferralSummary(auth.userId);
        return jsonResponse({ referral: summary }, 200, headers);
      }

      if (method === 'POST' && pathname === '/api/v1/customer/referrals/apply' && customerRepo) {
        const auth = requirePermission(await resolveAuth(request), 'customer:self', {
          requireMfa: false,
        });
        const body = await readJsonBody(request);
        if (!isPlainObject(body)) throw badRequest('Request body must be a JSON object');
        const code = typeof body.code === 'string' ? body.code : '';
        const result = await customerRepo.applyReferralCode(auth.userId, code);
        await repo.appendAuditLog({
          actorId: auth.userId,
          actorRole: auth.roles[0] ?? 'CUSTOMER',
          surface: 'STORE',
          action: 'REFERRAL_CODE_REDEEMED',
          targetType: 'wallet',
          targetId: auth.userId,
          requestId,
          summary: { code: result.summary.claimedCode, bonusCents: result.bonusCreditedCents },
        });
        return jsonResponse(result, 200, headers);
      }

      if (method === 'GET' && pathname === '/api/v1/customer/tickets' && customerRepo) {
        const auth = requirePermission(await resolveAuth(request), 'customer:self', {
          requireMfa: false,
        });
        const items = await customerRepo.listTicketsByUser(auth.userId);
        return jsonResponse({ items }, 200, headers);
      }

      if (method === 'POST' && pathname === '/api/v1/customer/tickets' && customerRepo) {
        const auth = requirePermission(await resolveAuth(request), 'customer:self', {
          requireMfa: false,
        });
        const body = await readJsonBody(request);
        if (!isPlainObject(body)) throw badRequest('Request body must be a JSON object');
        const input = validateCreateTicketInput(body);
        const ticket = await customerRepo.createTicket({
          userId: auth.userId,
          subject: input.subject,
          priority: input.priority,
          message: input.message,
          senderRole: auth.roles[0] ?? 'CUSTOMER',
        });
        return jsonResponse({ ticket }, 201, headers);
      }

      const ticketMessageMatch = pathname.match(
        /^\/api\/v1\/customer\/tickets\/([a-zA-Z0-9_-]+)\/messages$/,
      );
      if (method === 'POST' && ticketMessageMatch && customerRepo) {
        const auth = requirePermission(await resolveAuth(request), 'customer:self', {
          requireMfa: false,
        });
        const body = await readJsonBody(request);
        if (!isPlainObject(body)) throw badRequest('Request body must be a JSON object');
        const messageBody = validateTicketMessageInput(body);
        const ticket = await customerRepo.addTicketMessage({
          ticketId: ticketMessageMatch[1],
          senderId: auth.userId,
          senderRole: auth.roles[0] ?? 'CUSTOMER',
          isStaff: auth.permissions.has('support:manage'),
          body: messageBody,
        });
        return jsonResponse({ ticket }, 201, headers);
      }

      const singleOrderMatch = pathname.match(/^\/api\/v1\/orders\/([a-zA-Z0-9_-]+)$/);
      if (method === 'GET' && singleOrderMatch && orderRepo) {
        const auth = requirePermission(await resolveAuth(request), 'orders:read_self', {
          requireMfa: false,
        });
        const order = await orderRepo.getOrderById(singleOrderMatch[1]);
        if (!order) throw notFound('Order not found');
        if (order.userId !== auth.userId) throw forbidden('Access denied');
        return jsonResponse(
          {
            order: {
              ...order,
              items: order.items.map(({ assignedCodeIds, ...rest }) => ({
                ...rest,
                codeCount: assignedCodeIds.length,
              })),
            },
          },
          200,
          headers,
        );
      }

      // ─── Protected Admin Catalog & Encrypted Digital Vault ───────────────
      if (method === 'GET' && pathname === '/api/v1/admin/products') {
        requirePermission(await resolveAuth(request), 'codes:read_metadata');
        const items = await repo.listInventoryOverview();
        return jsonResponse({ items, total: items.length }, 200, headers);
      }

      if (method === 'POST' && pathname === '/api/v1/admin/products') {
        const auth = requirePermission(await resolveAuth(request), 'catalog:manage');
        const input = validateCreateProductInput(await readJsonBody(request));
        const created = await repo.createProduct(input);

        await repo.appendAuditLog({
          actorId: auth.userId,
          actorRole: auth.roles[0] ?? null,
          surface: 'ADMIN',
          action: 'PRODUCT_CREATED',
          targetType: 'product',
          targetId: created.id,
          requestId,
          summary: { sku: created.sku, region: created.region, priceCents: created.priceCents },
        });

        return jsonResponse({ item: created }, 201, headers);
      }

      const adminProductMatch = pathname.match(/^\/api\/v1\/admin\/products\/([a-zA-Z0-9_-]+)$/);
      if (method === 'PATCH' && adminProductMatch) {
        const auth = requirePermission(await resolveAuth(request), 'catalog:manage');
        const productId = adminProductMatch[1];
        const update = validateUpdateProductInput(await readJsonBody(request));
        const updated = await repo.updateProduct(productId, update);

        await repo.appendAuditLog({
          actorId: auth.userId,
          actorRole: auth.roles[0] ?? null,
          surface: 'ADMIN',
          action: 'PRODUCT_UPDATED',
          targetType: 'product',
          targetId: productId,
          requestId,
          summary: { fields: Object.keys(update) },
        });

        return jsonResponse({ item: updated }, 200, headers);
      }

      if (method === 'POST' && pathname === '/api/v1/admin/codes/import') {
        const auth = requirePermission(await resolveAuth(request), 'codes:import');
        const input = validateCodeImportInput(await readJsonBody(request, 512 * 1024));
        const keys = getVaultKeys();

        // Encrypt every code with AES-256-GCM and compute HMAC-SHA256 fingerprint before storage
        const items = await Promise.all(
          input.codes.map(async (plaintext) => ({
            encrypted: await encryptDigitalCode(plaintext, keys.encryptionKey, 1),
            fingerprint: await computeCodeFingerprint(plaintext, keys.hmacKey),
          })),
        );

        const result = await repo.importDigitalCodes({
          productId: input.productId,
          importedBy: auth.userId,
          source: input.source,
          items,
        });

        await repo.appendAuditLog({
          actorId: auth.userId,
          actorRole: auth.roles[0] ?? null,
          surface: 'ADMIN',
          action: 'DIGITAL_CODES_IMPORTED',
          targetType: 'product',
          targetId: input.productId,
          requestId,
          summary: {
            batchId: result.batchId,
            source: input.source,
            totalRows: result.totalRows,
            insertedCount: result.insertedCount,
            duplicateCount: result.duplicateCount,
          },
        });

        return jsonResponse({ batch: result }, 201, headers);
      }

      if (method === 'POST' && pathname === '/api/v1/admin/codes/import-bulk') {
        const auth = requirePermission(await resolveAuth(request), 'codes:import');
        const input = validateRawCsvImportInput(await readJsonBody(request, 512 * 1024));
        const parsed =
          input.source === 'CSV' ? parseCodeCsv(input.rawText) : parseCodeLines(input.rawText);

        if (parsed.codes.length === 0) {
          throw validationError('No valid digital codes found in import payload', {
            rawText:
              parsed.invalidRows[0]?.reason ?? 'Provide at least one valid code (4-256 chars)',
          });
        }

        const keys = getVaultKeys();
        const items = await Promise.all(
          parsed.codes.map(async (plaintext) => ({
            encrypted: await encryptDigitalCode(plaintext, keys.encryptionKey, 1),
            fingerprint: await computeCodeFingerprint(plaintext, keys.hmacKey),
          })),
        );

        const result = await repo.importDigitalCodes({
          productId: input.productId,
          importedBy: auth.userId,
          source: input.source,
          items,
        });

        await repo.appendAuditLog({
          actorId: auth.userId,
          actorRole: auth.roles[0] ?? null,
          surface: 'ADMIN',
          action: 'DIGITAL_CODES_IMPORTED_BULK',
          targetType: 'product',
          targetId: input.productId,
          requestId,
          summary: {
            batchId: result.batchId,
            source: input.source,
            totalRows: result.totalRows,
            insertedCount: result.insertedCount,
            duplicateCount: result.duplicateCount,
            invalidRowCount: parsed.invalidRows.length,
            headerSkipped: parsed.headerSkipped,
          },
        });

        return jsonResponse(
          {
            batch: result,
            invalidRows: parsed.invalidRows,
            headerSkipped: parsed.headerSkipped,
          },
          201,
          headers,
        );
      }

      if (method === 'GET' && pathname === '/api/v1/admin/inventory') {
        requirePermission(await resolveAuth(request), 'codes:read_metadata');
        const items = await repo.listInventoryOverview();
        const totals = items.reduce(
          (acc, row) => ({
            available: acc.available + row.available,
            reserved: acc.reserved + row.reserved,
            sold: acc.sold + row.sold,
            revoked: acc.revoked + row.revoked,
            total: acc.total + row.total,
            lowStockCount: acc.lowStockCount + (row.lowStock ? 1 : 0),
          }),
          { available: 0, reserved: 0, sold: 0, revoked: 0, total: 0, lowStockCount: 0 },
        );
        return jsonResponse({ items, totals }, 200, headers);
      }

      if (method === 'GET' && pathname === '/api/v1/admin/inventory/batches') {
        requirePermission(await resolveAuth(request), 'codes:read_metadata');
        const productId = url.searchParams.get('productId')?.trim() || undefined;
        const limit = parsePositiveInt(url.searchParams.get('limit'), 30, 1, 200);
        const items = await repo.listImportBatches(productId, limit);
        return jsonResponse({ items, total: items.length }, 200, headers);
      }

      if (method === 'POST' && pathname === '/api/v1/admin/inventory/release-expired') {
        const auth = requirePermission(await resolveAuth(request), 'codes:revoke');
        const releasedCount = await repo.releaseExpiredReservations(new Date().toISOString());
        await repo.appendAuditLog({
          actorId: auth.userId,
          actorRole: auth.roles[0] ?? null,
          surface: 'ADMIN',
          action: 'EXPIRED_RESERVATIONS_RELEASED',
          targetType: 'inventory',
          requestId,
          summary: { releasedCount },
        });
        return jsonResponse({ releasedCount }, 200, headers);
      }

      const inventoryCodesMatch = pathname.match(
        /^\/api\/v1\/admin\/inventory\/([a-zA-Z0-9_-]+)\/codes$/,
      );
      if (method === 'GET' && inventoryCodesMatch) {
        requirePermission(await resolveAuth(request), 'codes:read_metadata');
        const productId = inventoryCodesMatch[1];
        const status = parseCodeStatusFilter(url.searchParams.get('status'));
        const limit = parsePositiveInt(url.searchParams.get('limit'), 50, 1, 200);
        const offset = parsePositiveInt(url.searchParams.get('offset'), 0, 0, 10_000);
        const result = await repo.listCodeMetadata(productId, { status, limit, offset });
        return jsonResponse(
          { items: result.items, total: result.total, limit, offset },
          200,
          headers,
        );
      }

      const revokeCodeMatch = pathname.match(/^\/api\/v1\/admin\/codes\/([a-zA-Z0-9_-]+)\/revoke$/);
      if (method === 'POST' && revokeCodeMatch) {
        const auth = requirePermission(await resolveAuth(request), 'codes:revoke');
        const codeId = revokeCodeMatch[1];
        const updated = await repo.revokeDigitalCode(codeId);
        await repo.appendAuditLog({
          actorId: auth.userId,
          actorRole: auth.roles[0] ?? null,
          surface: 'ADMIN',
          action: 'DIGITAL_CODE_REVOKED',
          targetType: 'digital_code',
          targetId: codeId,
          requestId,
          summary: { productId: updated.productId, status: updated.status },
        });
        return jsonResponse({ code: updated }, 200, headers);
      }

      const releaseCodeMatch = pathname.match(/^\/api\/v1\/admin\/codes\/([a-zA-Z0-9_-]+)\/release$/);
      if (method === 'POST' && releaseCodeMatch) {
        const auth = requirePermission(await resolveAuth(request), 'codes:revoke');
        const codeId = releaseCodeMatch[1];
        const updated = await repo.releaseCodeReservation(codeId);
        await repo.appendAuditLog({
          actorId: auth.userId,
          actorRole: auth.roles[0] ?? null,
          surface: 'ADMIN',
          action: 'DIGITAL_CODE_RESERVATION_RELEASED',
          targetType: 'digital_code',
          targetId: codeId,
          requestId,
          summary: { productId: updated.productId, status: updated.status },
        });
        return jsonResponse({ code: updated }, 200, headers);
      }

      const inventoryMatch = pathname.match(/^\/api\/v1\/admin\/inventory\/([a-zA-Z0-9_-]+)$/);
      if (method === 'GET' && inventoryMatch) {
        requirePermission(await resolveAuth(request), 'codes:read_metadata');
        const productId = inventoryMatch[1];
        const product = await repo.getProductById(productId);
        if (!product) {
          throw notFound('Product not found');
        }
        const summary = await repo.getInventorySummary(productId);
        return jsonResponse({ inventory: summary }, 200, headers);
      }

      if (method === 'POST' && pathname === '/api/v1/internal/inventory/reserve') {
        const auth = requirePermission(await resolveAuth(request), 'orders:create', {
          requireMfa: false,
        });
        const input = validateReserveCodesInput(await readJsonBody(request));

        let reservation: unknown;
        if (env.INVENTORY_LOCK) {
          const stubId = env.INVENTORY_LOCK.idFromName(input.productId);
          const stub = env.INVENTORY_LOCK.get(stubId);
          const doRes = await stub.fetch('https://inventory-lock.internal/reserve', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Request-Id': requestId,
            },
            body: JSON.stringify(input),
          });
          if (!doRes.ok) {
            return doRes;
          }
          const doPayload = (await doRes.json()) as { reservation: unknown };
          reservation = doPayload.reservation;
        } else {
          reservation = await repo.reserveDigitalCodes(
            input.orderId,
            input.productId,
            input.quantity,
            input.ttlSeconds,
          );
        }

        await repo.appendAuditLog({
          actorId: auth.userId,
          actorRole: auth.roles[0] ?? null,
          surface: 'API',
          action: 'DIGITAL_CODES_RESERVED',
          targetType: 'order',
          targetId: input.orderId,
          requestId,
          summary: { productId: input.productId, quantity: input.quantity },
        });

        return jsonResponse({ reservation }, 200, headers);
      }

      if (method === 'GET' && pathname === '/api/v1/admin/audit-logs') {
        requirePermission(await resolveAuth(request), 'audit:read');
        const limit = parsePositiveInt(url.searchParams.get('limit'), 50, 1, 200);
        const items = await repo.listAuditLogs(limit);
        return jsonResponse({ items, total: items.length }, 200, headers);
      }

      // ─── Security Center Retention Policy ────────────────────────────────
      if (method === 'GET' && pathname === '/api/v1/security/retention') {
        requirePermission(await resolveAuth(request), 'security:retention');
        const existing = await repo.getSystemSetting('auth_log_retention_days');
        const fallbackDays = Number.parseInt(env.AUTH_LOG_RETENTION_DAYS ?? '90', 10) || 90;
        return jsonResponse(
          {
            retentionDays: existing ? existing.value : fallbackDays,
            updatedAt: existing?.updatedAt ?? null,
          },
          200,
          headers,
        );
      }

      if (method === 'PATCH' && pathname === '/api/v1/security/retention') {
        const auth = requirePermission(await resolveAuth(request), 'security:retention', {
          requireMfa: true,
          requireStepUp: true,
        });
        const body = await readJsonBody(request);
        if (!isPlainObject(body) || typeof body.retentionDays !== 'number') {
          throw validationError('retentionDays must be an integer between 7 and 3650', {
            retentionDays: 'Expected integer between 7 and 3650',
          });
        }
        const days = body.retentionDays;
        if (!Number.isInteger(days) || days < 7 || days > 3650) {
          throw validationError('retentionDays must be an integer between 7 and 3650', {
            retentionDays: 'Must be between 7 and 3650 days',
          });
        }

        const saved = await repo.setSystemSetting('auth_log_retention_days', days, auth.userId);
        await repo.appendAuditLog({
          actorId: auth.userId,
          actorRole: auth.roles[0] ?? null,
          surface: 'SECURITY',
          action: 'RETENTION_POLICY_UPDATED',
          targetType: 'setting',
          targetId: 'auth_log_retention_days',
          stepUpVerified: true,
          requestId,
          summary: { retentionDays: days },
        });

        return jsonResponse({ retentionDays: saved.value, updatedAt: saved.updatedAt }, 200, headers);
      }

      // ─── Stages 8–11 Enterprise Routes (Admin, Security, Builder, Reseller)
      const enterpriseResponse = await handleEnterpriseRoutes({
        request,
        method,
        pathname,
        url,
        headers,
        requestId,
        env,
        repo,
        authRepo: options.authRepo,
        orderRepo,
        customerRepo,
        enterpriseRepo,
        resolveAuth,
        getVaultKeys,
        onTokenDispatch: options.onTokenDispatch,
      });
      if (enterpriseResponse) {
        return enterpriseResponse;
      }

      if (pathname.startsWith('/api/')) {
        throw notFound(`API endpoint not found: ${method} ${pathname}`);
      }

      throw badRequest('Not an API route');
    } catch (error) {
      return serializeErrorResponse(error, requestId, headers);
    }
  }

  return { handleRequest };
}
