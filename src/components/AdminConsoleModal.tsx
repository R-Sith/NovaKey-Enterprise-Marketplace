import { useCallback, useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bell,
  CalendarDays,
  Check,
  Copy,
  Download,
  KeyRound,
  LayoutDashboard,
  Lock,
  PackagePlus,
  Palette,
  RefreshCw,
  ShieldAlert,
  Store,
  Trash2,
  X,
} from 'lucide-react';
import type { MarketplaceCategory, MarketplaceProduct } from '../utils/catalog';
import { SEASONAL_EVENTS, type SeasonalEventId } from '../utils/seasonalEvents';
import { hasStaffAccess } from '../utils/roles';
import { AdminProductsPanel } from './AdminProductsPanel';

export type EnterpriseTab = 'admin' | 'products' | 'events' | 'security' | 'builder' | 'reseller';

interface AdminConsoleModalProps {
  open: boolean;
  initialTab?: EnterpriseTab;
  activeEventId: SeasonalEventId;
  products: MarketplaceProduct[];
  categories: MarketplaceCategory[];
  signedInUser: { username: string; email: string } | null;
  onClose: () => void;
  onOpenAuth: () => void;
  onOpenVault: () => void;
  onStoreChanged: () => void;
  onEventPreview: (eventId: SeasonalEventId) => void;
  onRolesChanged?: (roles: string[]) => void;
}

interface AnalyticsKpis {
  grossRevenueCents: number;
  refundedCents: number;
  netRevenueCents: number;
  estimatedExpensesCents: number;
  estimatedProfitCents: number;
  totalOrders: number;
  deliveredOrders: number;
  pendingOrders: number;
  refundedOrders: number;
  totalUsers: number;
  openTickets: number;
  totalCodesAvailable: number;
  totalCodesSold: number;
  lowStockProducts: number;
  approvedResellers: number;
  pendingResellers: number;
}

interface AdminOrder {
  id: string;
  orderNumber: string;
  userId: string;
  status: string;
  currency: string;
  totalCents: number;
  createdAt: string;
}

interface CouponItem {
  id: string;
  code: string;
  discountType: 'PERCENT_BPS' | 'FIXED_CENTS';
  discountValue: number;
  minOrderCents: number;
  usedCount: number;
  maxUses: number | null;
  isActive: boolean;
}

interface SafeUserItem {
  id: string;
  username: string;
  email: string;
  status: string;
  roles: string[];
  mfaEnabled: boolean;
  activeSessionCount?: number;
  lastLoginAt: string | null;
  createdAt: string;
}

interface AuthEventItem {
  id: string;
  userId: string | null;
  eventType: string;
  ipMasked: string | null;
  createdAt: string;
}

interface TicketItem {
  id: string;
  userId: string;
  subject: string;
  status: string;
  priority: string;
  updatedAt: string;
  messages: Array<{ id: string; senderRole: string; body: string; createdAt: string }>;
}

interface ThemeSection {
  id: string;
  type: 'hero' | 'featured' | 'categories' | 'flash_sale' | 'catalog' | 'trust' | 'promo_banner';
  title: string;
  enabled: boolean;
}

interface ThemeConfig {
  brandName: string;
  tagline: string;
  defaultMode: 'dark' | 'light';
  accentColor: string;
  fontFamily: 'Inter' | 'Plus Jakarta Sans' | 'Space Grotesk' | 'System';
  buttonRadius: 'none' | 'md' | 'lg' | 'full';
  announcementText: string;
  sections: ThemeSection[];
}

interface ThemeVersionItem {
  id: string;
  name: string;
  versionNumber: number;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  config: ThemeConfig;
  customCss: string;
  customHtml: string;
  customJs: string;
  createdAt: string;
  publishedAt: string | null;
}

interface ThemeTemplateItem {
  id: string;
  name: string;
  description: string;
  config: ThemeConfig;
}

interface ResellerAccount {
  id: string;
  userId: string;
  username?: string;
  email?: string;
  businessName: string;
  status: string;
  tier: string;
  discountBps: number;
  commissionBps: number;
}

interface ResellerKeyItem {
  id: string;
  label: string;
  keyPrefix: string;
  scopes: string[];
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

interface StoreSettings {
  brandName: string;
  seoTitle: string;
  seoDescription: string;
  defaultCurrency: 'USD' | 'EUR' | 'GBP' | 'KHR';
  maintenanceMode: boolean;
  lowStockThreshold: number;
  expenseRatioBps: number;
  activeEventId?: SeasonalEventId;
}

const DEFAULT_THEME: ThemeConfig = {
  brandName: 'NovaKey',
  tagline: 'Digital keys and gift cards, delivered straight to your vault.',
  defaultMode: 'dark',
  accentColor: '#2563EB',
  fontFamily: 'Inter',
  buttonRadius: 'lg',
  announcementText: 'Automated AES-256-GCM encrypted code delivery',
  sections: [
    { id: 'hero', type: 'hero', title: 'Hero Showcase', enabled: true },
    { id: 'featured', type: 'featured', title: 'Featured Picks', enabled: true },
    { id: 'catalog', type: 'catalog', title: 'Browse Catalog', enabled: true },
    { id: 'flash_sale', type: 'flash_sale', title: 'Flash Sales', enabled: true },
    { id: 'trust', type: 'trust', title: 'Delivery Guarantee', enabled: true },
  ],
};

function usd(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } } & T;
  if (!res.ok) {
    throw new Error(data.error?.message ?? `Request failed (${res.status})`);
  }
  return data;
}

const ALL_ROLES = [
  'SUPER_ADMIN',
  'SECURITY_ADMIN',
  'PRODUCT_ADMIN',
  'ORDER_ADMIN',
  'FINANCE_ADMIN',
  'CUSTOMER_SUPPORT',
  'RESELLER',
  'CUSTOMER',
];

export function AdminConsoleModal({
  open,
  initialTab = 'admin',
  activeEventId,
  products,
  categories,
  signedInUser,
  onClose,
  onOpenAuth,
  onOpenVault,
  onStoreChanged,
  onEventPreview,
  onRolesChanged,
}: AdminConsoleModalProps) {
  const [tab, setTab] = useState<EnterpriseTab>(initialTab);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [loading, setLoading] = useState(false);

  const [authRoles, setAuthRoles] = useState<string[]>([]);
  const [mfaVerified, setMfaVerified] = useState(false);
  const [bootstrapClaimed, setBootstrapClaimed] = useState(true);
  const [bootstrapEnabled, setBootstrapEnabled] = useState(false);
  const [requiresPasscode, setRequiresPasscode] = useState(false);
  const [bootstrapPasscode, setBootstrapPasscode] = useState('');

  // Stage 8 Admin state
  const [kpis, setKpis] = useState<AnalyticsKpis | null>(null);
  const [orders, setOrders] = useState<AdminOrder[]>([]);
  const [coupons, setCoupons] = useState<CouponItem[]>([]);
  const [tickets, setTickets] = useState<TicketItem[]>([]);
  const [staff, setStaff] = useState<SafeUserItem[]>([]);
  const [settings, setSettings] = useState<StoreSettings | null>(null);
  const [newCouponCode, setNewCouponCode] = useState('');
  const [newCouponType, setNewCouponType] = useState<'PERCENT' | 'FIXED_CENTS'>('PERCENT');
  const [newCouponVal, setNewCouponVal] = useState('15');
  const [ticketReply, setTicketReply] = useState<Record<string, string>>({});
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);

  // Stage 9 Security state
  const [secUsers, setSecUsers] = useState<SafeUserItem[]>([]);
  const [secEvents, setSecEvents] = useState<AuthEventItem[]>([]);
  const [secSearch, setSecSearch] = useState('');
  const [retentionDays, setRetentionDays] = useState(90);
  const [alertTarget, setAlertTarget] = useState<string>('');
  const [alertTitle, setAlertTitle] = useState('Account verification notice');
  const [alertMessage, setAlertMessage] = useState(
    'Please review your active sessions and confirm your recent sign-in activity.',
  );

  // Stage 10 Website Builder state
  const [templates, setTemplates] = useState<ThemeTemplateItem[]>([]);
  const [versions, setVersions] = useState<ThemeVersionItem[]>([]);
  const [draftName, setDraftName] = useState('Custom Storefront v2');
  const [themeConfig, setThemeConfig] = useState<ThemeConfig>(DEFAULT_THEME);
  const [customCss, setCustomCss] = useState('');
  const [customHtml, setCustomHtml] = useState('');
  const [customJs, setCustomJs] = useState('');
  const [previewHtml, setPreviewHtml] = useState('');

  // Stage 11 Reseller state
  const [resellerAccount, setResellerAccount] = useState<ResellerAccount | null>(null);
  const [resellerKeys, setResellerKeys] = useState<ResellerKeyItem[]>([]);
  const [resellerWalletCents, setResellerWalletCents] = useState(0);
  const [businessName, setBusinessName] = useState('');
  const [newKeyLabel, setNewKeyLabel] = useState('Automation Key');
  const [createdSecretKey, setCreatedSecretKey] = useState<string | null>(null);
  const [adminResellers, setAdminResellers] = useState<ResellerAccount[]>([]);

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 4000);
    return () => window.clearTimeout(t);
  }, [notice]);

  const showOk = useCallback((text: string) => setNotice({ kind: 'ok', text }), []);
  const showErr = useCallback(
    (err: unknown) =>
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Action failed' }),
    [],
  );

  const loadBootstrapAndRole = useCallback(async () => {
    try {
      const status = await apiJson<{
        superAdminClaimed: boolean;
        bootstrapEnabled: boolean;
        requiresPasscode?: boolean;
      }>('/api/v1/admin/bootstrap-status');
      setBootstrapClaimed(status.superAdminClaimed);
      setBootstrapEnabled(status.bootstrapEnabled);
      setRequiresPasscode(Boolean(status.requiresPasscode));
    } catch {
      // ignore
    }
    if (!signedInUser) {
      setAuthRoles([]);
      setMfaVerified(false);
      return;
    }
    try {
      const auth = await apiJson<{
        authenticated?: boolean;
        user?: { roles?: string[] } | null;
        session?: { mfaVerified?: boolean } | null;
      }>('/api/v1/auth/status');
      setAuthRoles(auth.user?.roles ?? []);
      setMfaVerified(Boolean(auth.session?.mfaVerified));
    } catch {
      setAuthRoles([]);
      setMfaVerified(false);
    }
  }, [signedInUser]);

  const hasStaffRole = hasStaffAccess(authRoles);

  const loadActiveTab = useCallback(async () => {
    if (!open || !signedInUser) return;
    setLoading(true);
    try {
      if (tab === 'reseller') {
        const prof = await apiJson<{
          account: ResellerAccount | null;
          apiKeys: ResellerKeyItem[];
          walletBalanceCents: number;
        }>('/api/v1/reseller/profile');
        setResellerAccount(prof.account);
        setResellerKeys(prof.apiKeys);
        setResellerWalletCents(prof.walletBalanceCents);
        if (hasStaffRole && mfaVerified) {
          const rList = await apiJson<{ items: ResellerAccount[] }>('/api/v1/admin/resellers').catch(
            () => ({ items: [] }),
          );
          setAdminResellers(rList.items);
        }
      } else if (tab === 'admin' && hasStaffRole && mfaVerified) {
        const [an, ord, cpn, tkt, stf, stg] = await Promise.all([
          apiJson<{ kpis: AnalyticsKpis }>('/api/v1/admin/analytics').catch(() => null),
          apiJson<{ items: AdminOrder[] }>('/api/v1/admin/orders').catch(() => ({ items: [] })),
          apiJson<{ items: CouponItem[] }>('/api/v1/admin/coupons').catch(() => ({ items: [] })),
          apiJson<{ items: TicketItem[] }>('/api/v1/admin/tickets').catch(() => ({ items: [] })),
          apiJson<{ items: SafeUserItem[] }>('/api/v1/admin/staff').catch(() => ({ items: [] })),
          apiJson<{ settings: StoreSettings }>('/api/v1/admin/settings').catch(() => null),
        ]);
        if (an) setKpis(an.kpis);
        setOrders(ord.items);
        setCoupons(cpn.items);
        setTickets(tkt.items);
        setStaff(stf.items);
        if (stg) setSettings(stg.settings);
      } else if (tab === 'security' && hasStaffRole && mfaVerified) {
        const [u, ev, ret] = await Promise.all([
          apiJson<{ items: SafeUserItem[] }>(
            `/api/v1/security/users${secSearch.trim() ? `?q=${encodeURIComponent(secSearch.trim())}` : ''}`,
          ),
          apiJson<{ items: AuthEventItem[] }>('/api/v1/security/events'),
          apiJson<{ retentionDays: number }>('/api/v1/security/retention').catch(() => ({
            retentionDays: 90,
          })),
        ]);
        setSecUsers(u.items);
        setSecEvents(ev.items);
        setRetentionDays(ret.retentionDays);
      } else if (tab === 'builder' && hasStaffRole && mfaVerified) {
        const [tpl, ver] = await Promise.all([
          apiJson<{ items: ThemeTemplateItem[] }>('/api/v1/builder/templates'),
          apiJson<{ items: ThemeVersionItem[] }>('/api/v1/builder/versions'),
        ]);
        setTemplates(tpl.items);
        setVersions(ver.items);
        const active = ver.items.find((v) => v.status === 'PUBLISHED') ?? ver.items[0];
        if (active) {
          setThemeConfig(active.config);
          setCustomCss(active.customCss);
          setCustomHtml(active.customHtml);
          setCustomJs(active.customJs);
        }
      }
    } catch (err) {
      showErr(err);
    } finally {
      setLoading(false);
    }
  }, [open, signedInUser, tab, hasStaffRole, mfaVerified, secSearch]);

  useEffect(() => {
    if (!open) return;
    loadBootstrapAndRole();
  }, [open, loadBootstrapAndRole]);

  useEffect(() => {
    if (!open) return;
    loadActiveTab();
  }, [open, loadActiveTab]);

  const refreshSandboxPreview = useCallback(
    async (nextConfig = themeConfig, css = customCss, html = customHtml, js = customJs) => {
      if (!signedInUser || !hasStaffRole || !mfaVerified) return;
      try {
        const res = await apiJson<{ html: string }>('/api/v1/builder/sandbox-preview', {
          method: 'POST',
          body: JSON.stringify({ config: nextConfig, customCss: css, customHtml: html, customJs: js }),
        });
        setPreviewHtml(res.html);
      } catch (err) {
        showErr(err);
      }
    },
    [signedInUser, hasStaffRole, mfaVerified, themeConfig, customCss, customHtml, customJs],
  );

  useEffect(() => {
    if (open && tab === 'builder' && hasStaffRole && mfaVerified && !previewHtml) {
      refreshSandboxPreview();
    }
  }, [open, tab, hasStaffRole, mfaVerified, previewHtml, refreshSandboxPreview]);

  if (!open) return null;

  async function handleBootstrapClaim() {
    try {
      const res = await apiJson<{ message: string; roles: string[] }>('/api/v1/admin/bootstrap-claim', {
        method: 'POST',
        body: JSON.stringify(requiresPasscode ? { passcode: bootstrapPasscode } : {}),
      });
      setAuthRoles(res.roles);
      onRolesChanged?.(res.roles);
      setBootstrapClaimed(true);
      setBootstrapEnabled(false);
      showOk(res.message);
      await loadActiveTab();
    } catch (err) {
      showErr(err);
    }
  }

  async function handleRefund(orderId: string) {
    try {
      const res = await apiJson<{ refundedCents: number }>(`/api/v1/admin/orders/${orderId}/refund`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Issued from Admin Dashboard' }),
      });
      showOk(`Refunded ${usd(res.refundedCents)} to customer wallet`);
      await loadActiveTab();
    } catch (err) {
      showErr(err);
    }
  }

  async function handleCreateCoupon() {
    try {
      const val = Number.parseInt(newCouponVal, 10);
      await apiJson('/api/v1/admin/coupons', {
        method: 'POST',
        body: JSON.stringify({
          code: newCouponCode.trim(),
          discountType: newCouponType,
          discountValue: newCouponType === 'FIXED_CENTS' ? val * 100 : val,
          minOrderCents: 0,
        }),
      });
      setNewCouponCode('');
      showOk('Coupon created');
      await loadActiveTab();
    } catch (err) {
      showErr(err);
    }
  }

  async function handleToggleCoupon(coupon: CouponItem) {
    try {
      await apiJson(`/api/v1/admin/coupons/${coupon.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !coupon.isActive }),
      });
      await loadActiveTab();
    } catch (err) {
      showErr(err);
    }
  }

  async function handleBulkProductStatus(isActive: boolean) {
    if (selectedProductIds.length === 0) return;
    try {
      const res = await apiJson<{ updatedCount: number }>('/api/v1/admin/products/bulk-status', {
        method: 'POST',
        body: JSON.stringify({ productIds: selectedProductIds, isActive }),
      });
      showOk(`Updated ${res.updatedCount} products`);
      setSelectedProductIds([]);
      onStoreChanged();
    } catch (err) {
      showErr(err);
    }
  }

  async function handleDownloadCsv(dataset: 'orders' | 'inventory' | 'customers') {
    try {
      const res = await fetch(`/api/v1/admin/export/${dataset}`, { credentials: 'include' });
      if (!res.ok) {
        const d = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
        throw new Error(d.error?.message ?? 'Export failed');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `novakey-${dataset}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showOk(`Exported ${dataset}.csv`);
    } catch (err) {
      showErr(err);
    }
  }

  async function handleTicketAction(ticketId: string, status: string) {
    try {
      await apiJson(`/api/v1/admin/tickets/${ticketId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, reply: ticketReply[ticketId] ?? '' }),
      });
      setTicketReply((p) => ({ ...p, [ticketId]: '' }));
      showOk('Ticket updated');
      await loadActiveTab();
    } catch (err) {
      showErr(err);
    }
  }

  async function handleRoleChange(userId: string, role: string, checked: boolean, current: string[]) {
    const next = checked ? Array.from(new Set([...current, role])) : current.filter((r) => r !== role);
    if (next.length === 0) return;
    try {
      await apiJson(`/api/v1/admin/staff/${userId}/roles`, {
        method: 'PATCH',
        body: JSON.stringify({ roles: next }),
      });
      showOk('Roles updated');
      await loadActiveTab();
    } catch (err) {
      showErr(err);
    }
  }

  async function handleSaveSettings() {
    if (!settings) return;
    try {
      await apiJson('/api/v1/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify(settings),
      });
      showOk('Store settings saved');
      if (settings.activeEventId) {
        onEventPreview(settings.activeEventId);
      }
    } catch (err) {
      showErr(err);
    }
  }

  async function handleActivateEventLive(eventId: SeasonalEventId, label: string) {
    // Always update the live preview immediately so admins see the shift right away
    onEventPreview(eventId);
    if (!signedInUser || !hasStaffRole || !mfaVerified) {
      showOk(`Previewing ${label}. Sign in as MFA-verified Admin to publish it for all visitors.`);
      return;
    }
    try {
      await apiJson('/api/v1/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({ activeEventId: eventId }),
      });
      setSettings((prev) => (prev ? { ...prev, activeEventId: eventId } : prev));
      onStoreChanged();
      showOk(`${label} is now LIVE on the storefront!`);
    } catch (err) {
      showErr(err);
    }
  }

  async function handleSecurityStatus(userId: string, status: string) {
    try {
      const res = await apiJson<{ revokedSessions: number }>(
        `/api/v1/security/users/${userId}/status`,
        { method: 'POST', body: JSON.stringify({ status }) },
      );
      showOk(`Account set to ${status} (${res.revokedSessions} sessions revoked)`);
      await loadActiveTab();
    } catch (err) {
      showErr(err);
    }
  }

  async function handleRevokeSessions(userId: string) {
    try {
      const res = await apiJson<{ revokedCount: number }>(
        `/api/v1/security/users/${userId}/revoke-sessions`,
        { method: 'POST' },
      );
      showOk(`Revoked ${res.revokedCount} active sessions`);
      await loadActiveTab();
    } catch (err) {
      showErr(err);
    }
  }

  async function handleForcePasswordReset(userId: string) {
    try {
      await apiJson(`/api/v1/security/users/${userId}/password-reset`, { method: 'POST' });
      showOk('Password reset issued & sessions revoked');
    } catch (err) {
      showErr(err);
    }
  }

  async function handleSendAlert() {
    if (!alertTarget) return;
    try {
      await apiJson(`/api/v1/security/users/${alertTarget}/notify`, {
        method: 'POST',
        body: JSON.stringify({ severity: 'WARNING', title: alertTitle, message: alertMessage }),
      });
      showOk('Security alert sent to user');
      setAlertTarget('');
    } catch (err) {
      showErr(err);
    }
  }

  async function handlePruneLogs() {
    try {
      const res = await apiJson<{ prunedCount: number }>('/api/v1/security/retention/prune', {
        method: 'POST',
      });
      showOk(`Pruned ${res.prunedCount} expired auth log entries`);
      await loadActiveTab();
    } catch (err) {
      showErr(err);
    }
  }

  function moveSection(index: number, delta: -1 | 1) {
    setThemeConfig((prev) => {
      const next = [...prev.sections];
      const target = index + delta;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target], next[index]];
      return { ...prev, sections: next };
    });
  }

  async function handleSaveDraft() {
    try {
      await apiJson('/api/v1/builder/drafts', {
        method: 'POST',
        body: JSON.stringify({
          name: draftName.trim() || 'Untitled Draft',
          config: themeConfig,
          customCss,
          customHtml,
          customJs,
        }),
      });
      showOk('Draft version saved');
      await loadActiveTab();
    } catch (err) {
      showErr(err);
    }
  }

  async function handlePublishVersion(versionId: string) {
    try {
      await apiJson(`/api/v1/builder/versions/${versionId}/publish`, { method: 'POST' });
      showOk('Theme version published');
      await loadActiveTab();
    } catch (err) {
      showErr(err);
    }
  }

  async function handleRollbackVersion(versionId: string) {
    try {
      await apiJson(`/api/v1/builder/versions/${versionId}/rollback`, { method: 'POST' });
      showOk('Rolled back to selected theme version');
      await loadActiveTab();
    } catch (err) {
      showErr(err);
    }
  }

  async function handleResellerApply() {
    try {
      const res = await apiJson<{ account: ResellerAccount }>('/api/v1/reseller/apply', {
        method: 'POST',
        body: JSON.stringify({ businessName }),
      });
      setResellerAccount(res.account);
      showOk('Reseller application submitted');
    } catch (err) {
      showErr(err);
    }
  }

  async function handleCreateApiKey() {
    try {
      const res = await apiJson<{ apiKey: ResellerKeyItem; secretKey: string }>(
        '/api/v1/reseller/api-keys',
        {
          method: 'POST',
          body: JSON.stringify({
            label: newKeyLabel.trim() || 'API Key',
            scopes: ['catalog:read', 'orders:create', 'orders:read'],
          }),
        },
      );
      setCreatedSecretKey(res.secretKey);
      showOk('API key created — copy it now, it will not be shown again');
      await loadActiveTab();
    } catch (err) {
      showErr(err);
    }
  }

  async function handleRevokeApiKey(keyId: string) {
    try {
      await apiJson(`/api/v1/reseller/api-keys/${keyId}`, { method: 'DELETE' });
      showOk('API key revoked');
      await loadActiveTab();
    } catch (err) {
      showErr(err);
    }
  }

  async function handleUpdateReseller(id: string, status: string, tier?: string) {
    try {
      await apiJson(`/api/v1/admin/resellers/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, ...(tier ? { tier } : {}) }),
      });
      showOk(`Reseller updated (${status})`);
      await loadActiveTab();
    } catch (err) {
      showErr(err);
    }
  }

  const allTabs: Array<{ id: EnterpriseTab; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'admin', label: 'Admin Dashboard', icon: LayoutDashboard },
    { id: 'products', label: 'Products & Stock', icon: PackagePlus },
    { id: 'events', label: 'Seasonal Events', icon: CalendarDays },
    { id: 'security', label: 'Security Center', icon: ShieldAlert },
    { id: 'builder', label: 'Website Builder', icon: Palette },
    { id: 'reseller', label: 'Reseller Hub', icon: Store },
  ];

  // Customers only see the Reseller Hub tab; staff tabs appear only for staff/super admins.
  const tabs = hasStaffRole ? allTabs : allTabs.filter((item) => item.id === 'reseller');

  const showStaffGate = tab !== 'reseller' && signedInUser && !hasStaffRole;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-0 sm:p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Enterprise Operations Console"
    >
      <div className="flex h-[100dvh] w-full max-w-6xl flex-col overflow-hidden rounded-none border-0 bg-white text-zinc-950 shadow-2xl sm:h-auto sm:max-h-[94vh] sm:rounded-2xl sm:border sm:border-zinc-200 dark:bg-[#0D1017] dark:text-zinc-100 sm:dark:border-zinc-800">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-zinc-200 px-4 py-3 sm:px-5 sm:py-4 dark:border-zinc-800">
          <div>
            <h2 className="font-display text-lg font-semibold tracking-tight">
              NovaKey Enterprise Console
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Admin operations, account security, sandboxed storefront builder, and reseller API
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadActiveTab}
              aria-label="Refresh console data"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-300 text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close console"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-300 text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-1 overflow-x-auto border-b border-zinc-200 bg-zinc-50 px-4 py-2 dark:border-zinc-800 dark:bg-[#090B10]">
          {tabs.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3.5 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-blue-600 text-white'
                    : 'text-zinc-600 hover:bg-zinc-200/70 dark:text-zinc-400 dark:hover:bg-zinc-800/80'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>

        {notice && (
          <div
            role="status"
            className={`mx-5 mt-3 rounded-lg border px-3.5 py-2 text-xs font-medium ${
              notice.kind === 'ok'
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300'
            }`}
          >
            {notice.text}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-3.5 sm:p-5">
          {!signedInUser ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-zinc-300 px-6 py-16 text-center dark:border-zinc-800">
              <Lock className="h-8 w-8 text-blue-600 dark:text-blue-400" />
              <h3 className="mt-4 text-base font-semibold">Sign in required</h3>
              <p className="mt-1.5 max-w-sm text-xs text-zinc-500 dark:text-zinc-400">
                Enterprise controls enforce role-based access control and two-factor authentication.
                Sign in to access your authorized workspace.
              </p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAuth();
                }}
                className="mt-5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500"
              >
                Sign In / Register
              </button>
            </div>
          ) : showStaffGate ? (
            <div className="mx-auto max-w-lg rounded-xl border border-zinc-200 bg-zinc-50 p-6 text-center dark:border-zinc-800 dark:bg-[#11141C]">
              <ShieldAlert className="mx-auto h-8 w-8 text-amber-500" />
              <h3 className="mt-3 text-base font-semibold">Staff permission required</h3>
              <p className="mt-1.5 text-xs text-zinc-500 dark:text-zinc-400">
                Your account ({signedInUser.email}) does not currently hold a staff role.
              </p>
              {!bootstrapClaimed && bootstrapEnabled ? (
                <div className="mt-5 space-y-3 border-t border-zinc-200 pt-5 dark:border-zinc-800">
                  <p className="text-xs font-medium text-blue-600 dark:text-blue-400">
                    First-run setup: No Super Admin has been claimed yet.
                  </p>
                  {requiresPasscode && (
                    <input
                      type="password"
                      value={bootstrapPasscode}
                      onChange={(e) => setBootstrapPasscode(e.target.value)}
                      placeholder="Enter ADMIN_BOOTSTRAP_PASSCODE"
                      className="h-11 w-full rounded-lg border border-zinc-300 bg-white px-3 text-sm sm:h-9 sm:text-xs dark:border-zinc-700 dark:bg-[#0D1017]"
                    />
                  )}
                  <button
                    type="button"
                    onClick={handleBootstrapClaim}
                    className="h-11 w-full rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-500 sm:h-10 sm:w-auto sm:text-xs"
                  >
                    Claim Super Admin (One-Time Setup)
                  </button>
                </div>
              ) : (
                <p className="mt-4 text-xs text-zinc-500">
                  Ask a Super Admin to assign your account a staff role, or switch to the Reseller
                  Hub tab.
                </p>
              )}
            </div>
          ) : tab !== 'reseller' && hasStaffRole && !mfaVerified ? (
            <div className="mx-auto max-w-lg rounded-xl border border-zinc-200 bg-zinc-50 p-6 text-center dark:border-zinc-800 dark:bg-[#11141C]">
              <Lock className="mx-auto h-8 w-8 text-blue-600 dark:text-blue-400" />
              <h3 className="mt-3 text-base font-semibold">Two-factor verification required</h3>
              <p className="mt-1.5 text-xs text-zinc-500 dark:text-zinc-400">
                Staff accounts must enable and verify TOTP two-factor authentication before
                opening Admin, Security Center, or Website Builder controls.
              </p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAuth();
                }}
                className="mt-5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500"
              >
                Open Account &amp; 2FA Setup
              </button>
            </div>
          ) : tab === 'products' ? (
            <AdminProductsPanel
              categories={categories}
              onStoreChanged={onStoreChanged}
              onOpenVault={() => {
                onClose();
                onOpenVault();
              }}
              onOk={showOk}
              onError={showErr}
            />
          ) : tab === 'events' ? (
            <div className="space-y-5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h3 className="font-display text-lg font-bold tracking-tight">
                    Seasonal Events &amp; Homepage Themes
                  </h3>
                  <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                    Switch the storefront backdrop, top promo banner, nav badge, and featured hero
                    cards for Christmas, Halloween, Chinese New Year, Khmer New Year, Black Friday,
                    and more.
                  </p>
                </div>
                <span className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-xs font-medium text-zinc-600 dark:border-zinc-800 dark:bg-[#11141C] dark:text-zinc-300">
                  Active:{' '}
                  <strong className="text-zinc-950 dark:text-white">
                    {SEASONAL_EVENTS.find((e) => e.id === activeEventId)?.name ?? 'Christmas'}
                  </strong>
                </span>
              </div>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {SEASONAL_EVENTS.map((ev) => {
                  const isActive = activeEventId === ev.id;
                  return (
                    <div
                      key={ev.id}
                      className={`flex flex-col overflow-hidden rounded-xl border bg-white transition-colors dark:bg-[#141821] ${
                        isActive
                          ? 'border-[#1472FF] ring-1 ring-[#1472FF]'
                          : 'border-zinc-200 dark:border-zinc-800'
                      }`}
                    >
                      <div className="relative h-28 overflow-hidden bg-zinc-900">
                        <img
                          src={ev.backdropUrl}
                          alt={ev.name}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
                        <div className="absolute inset-x-3 bottom-2 flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-white">{ev.dateHint}</span>
                          {isActive && (
                            <span className="inline-flex items-center gap-1 rounded bg-[#1472FF] px-2 py-0.5 text-[10px] font-bold text-white">
                              <Check className="h-3 w-3" />
                              Active
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-1 flex-col justify-between p-3.5">
                        <div>
                          <p className="font-display text-sm font-bold text-zinc-950 dark:text-white">
                            {ev.name}
                          </p>
                          <p className="mt-1 text-xs leading-snug text-zinc-500 dark:text-zinc-400">
                            {ev.description}
                          </p>
                          <div
                            className={`mt-2.5 truncate rounded px-2 py-1 text-[10px] font-bold text-white ${ev.promoStrip.bgClass}`}
                          >
                            {ev.promoStrip.highlight} · {ev.promoStrip.badge}
                          </div>
                        </div>

                        <div className="mt-3 flex gap-2">
                          <button
                            type="button"
                            onClick={() => onEventPreview(ev.id)}
                            className="h-8 flex-1 rounded-lg border border-zinc-300 text-xs font-semibold text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                          >
                            Preview
                          </button>
                          <button
                            type="button"
                            disabled={isActive}
                            onClick={() => handleActivateEventLive(ev.id, ev.name)}
                            className="h-8 flex-1 rounded-lg bg-[#1472FF] text-xs font-semibold text-white transition-colors hover:bg-[#0D5CE0] disabled:bg-zinc-300 disabled:text-zinc-500 dark:disabled:bg-zinc-800 dark:disabled:text-zinc-500"
                          >
                            {isActive ? 'Live' : 'Activate'}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : tab === 'admin' ? (
            <div className="space-y-6">
              {/* KPI cards */}
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {[
                  { label: 'Net Revenue', value: usd(kpis?.netRevenueCents ?? 0) },
                  { label: 'Est. Profit', value: usd(kpis?.estimatedProfitCents ?? 0) },
                  { label: 'Orders (Delivered)', value: `${kpis?.deliveredOrders ?? 0} / ${kpis?.totalOrders ?? 0}` },
                  { label: 'Codes Available', value: String(kpis?.totalCodesAvailable ?? 0) },
                ].map((card) => (
                  <div
                    key={card.label}
                    className="rounded-xl border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-[#11141C]"
                  >
                    <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                      {card.label}
                    </p>
                    <p className="mt-1 text-xl font-semibold tabular-nums">{card.value}</p>
                  </div>
                ))}
              </div>

              {/* CSV Exports */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
                <div>
                  <h3 className="text-sm font-semibold">Formula-safe CSV Exports</h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Protected against spreadsheet formula injection; MFA required for downloads.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {(['orders', 'inventory', 'customers'] as const).map((ds) => (
                    <button
                      key={ds}
                      type="button"
                      onClick={() => handleDownloadCsv(ds)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-300 px-3 text-xs font-medium capitalize hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                    >
                      <Download className="h-3.5 w-3.5" />
                      {ds}
                    </button>
                  ))}
                </div>
              </div>

              {/* Orders & Refunds */}
              <div className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
                <h3 className="text-sm font-semibold">Orders &amp; Refunds</h3>
                {orders.length === 0 ? (
                  <p className="mt-2 text-xs text-zinc-500">No orders recorded yet.</p>
                ) : (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-zinc-200 text-zinc-500 dark:border-zinc-800">
                        <tr>
                          <th className="py-2 pr-3 font-medium">Order</th>
                          <th className="py-2 pr-3 font-medium">Status</th>
                          <th className="py-2 pr-3 font-medium">Total</th>
                          <th className="py-2 font-medium">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-200/70 dark:divide-zinc-800/70">
                        {orders.slice(0, 15).map((o) => (
                          <tr key={o.id}>
                            <td className="py-2.5 pr-3 font-mono">{o.orderNumber}</td>
                            <td className="py-2.5 pr-3">{o.status}</td>
                            <td className="py-2.5 pr-3 tabular-nums">{usd(o.totalCents)}</td>
                            <td className="py-2.5">
                              {o.status === 'DELIVERED' || o.status === 'PAID' ? (
                                <button
                                  type="button"
                                  onClick={() => handleRefund(o.id)}
                                  className="rounded border border-rose-500/40 px-2.5 py-1 text-[11px] font-medium text-rose-600 hover:bg-rose-500/10 dark:text-rose-400"
                                >
                                  Refund to Wallet
                                </button>
                              ) : (
                                <span className="text-zinc-400">—</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Coupons & Bulk Catalog */}
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
                  <h3 className="text-sm font-semibold">Coupons</h3>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <input
                      value={newCouponCode}
                      onChange={(e) => setNewCouponCode(e.target.value)}
                      placeholder="CODE15"
                      className="h-8 w-28 rounded-lg border border-zinc-300 bg-white px-2.5 text-xs uppercase dark:border-zinc-700 dark:bg-[#11141C]"
                    />
                    <select
                      value={newCouponType}
                      onChange={(e) => setNewCouponType(e.target.value as 'PERCENT' | 'FIXED_CENTS')}
                      className="h-8 rounded-lg border border-zinc-300 bg-white px-2 text-xs dark:border-zinc-700 dark:bg-[#11141C]"
                    >
                      <option value="PERCENT">% Off</option>
                      <option value="FIXED_CENTS">$ Off</option>
                    </select>
                    <input
                      value={newCouponVal}
                      onChange={(e) => setNewCouponVal(e.target.value)}
                      className="h-8 w-16 rounded-lg border border-zinc-300 bg-white px-2 text-xs tabular-nums dark:border-zinc-700 dark:bg-[#11141C]"
                    />
                    <button
                      type="button"
                      onClick={handleCreateCoupon}
                      className="h-8 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-500"
                    >
                      Add
                    </button>
                  </div>
                  <div className="mt-3 space-y-2">
                    {coupons.map((c) => (
                      <div
                        key={c.id}
                        className="flex items-center justify-between rounded-lg border border-zinc-200 px-3 py-2 text-xs dark:border-zinc-800"
                      >
                        <span>
                          <span className="font-mono font-semibold">{c.code}</span> ·{' '}
                          {c.discountType === 'PERCENT_BPS'
                            ? `${(c.discountValue / 100).toFixed(0)}% off`
                            : `${usd(c.discountValue)} off`}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleToggleCoupon(c)}
                          className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                            c.isActive
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : 'bg-zinc-200 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400'
                          }`}
                        >
                          {c.isActive ? 'Active' : 'Paused'}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold">Bulk Product Status</h3>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleBulkProductStatus(true)}
                        className="rounded border border-zinc-300 px-2 py-1 text-[11px] font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                      >
                        Activate
                      </button>
                      <button
                        type="button"
                        onClick={() => handleBulkProductStatus(false)}
                        className="rounded border border-zinc-300 px-2 py-1 text-[11px] font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                      >
                        Pause
                      </button>
                    </div>
                  </div>
                  <div className="mt-3 max-h-48 space-y-1.5 overflow-y-auto">
                    {products.slice(0, 12).map((p) => {
                      const checked = selectedProductIds.includes(p.id);
                      return (
                        <label
                          key={p.id}
                          className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs hover:bg-zinc-100 dark:hover:bg-zinc-800/70"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setSelectedProductIds((prev) =>
                                e.target.checked ? [...prev, p.id] : prev.filter((id) => id !== p.id),
                              )
                            }
                          />
                          <span className="truncate">{p.title}</span>
                          <span className="ml-auto tabular-nums text-zinc-500">
                            {p.stockAvailable} keys
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Tickets & Staff */}
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
                  <h3 className="text-sm font-semibold">Support Tickets</h3>
                  <div className="mt-3 space-y-2">
                    {tickets.length === 0 ? (
                      <p className="text-xs text-zinc-500">No open tickets.</p>
                    ) : (
                      tickets.slice(0, 6).map((t) => (
                        <div
                          key={t.id}
                          className="space-y-2 rounded-lg border border-zinc-200 p-3 text-xs dark:border-zinc-800"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold">{t.subject}</span>
                            <span className="text-[11px] text-zinc-500">{t.status}</span>
                          </div>
                          <div className="flex gap-2">
                            <input
                              value={ticketReply[t.id] ?? ''}
                              onChange={(e) =>
                                setTicketReply((prev) => ({ ...prev, [t.id]: e.target.value }))
                              }
                              placeholder="Write reply..."
                              className="h-7 flex-1 rounded border border-zinc-300 bg-white px-2 text-xs dark:border-zinc-700 dark:bg-[#11141C]"
                            />
                            <button
                              type="button"
                              onClick={() => handleTicketAction(t.id, 'RESOLVED')}
                              className="rounded bg-blue-600 px-2.5 text-[11px] font-medium text-white"
                            >
                              Resolve
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
                  <h3 className="text-sm font-semibold">Store Settings &amp; SEO</h3>
                  {settings && (
                    <div className="mt-3 space-y-2.5 text-xs">
                      <input
                        value={settings.brandName}
                        onChange={(e) => setSettings({ ...settings, brandName: e.target.value })}
                        placeholder="Brand Name"
                        className="h-8 w-full rounded-lg border border-zinc-300 bg-white px-3 dark:border-zinc-700 dark:bg-[#11141C]"
                      />
                      <input
                        value={settings.seoTitle}
                        onChange={(e) => setSettings({ ...settings, seoTitle: e.target.value })}
                        placeholder="SEO Title"
                        className="h-8 w-full rounded-lg border border-zinc-300 bg-white px-3 dark:border-zinc-700 dark:bg-[#11141C]"
                      />
                      <div className="flex items-center justify-between gap-2">
                        <label className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={settings.maintenanceMode}
                            onChange={(e) =>
                              setSettings({ ...settings, maintenanceMode: e.target.checked })
                            }
                          />
                          Maintenance mode
                        </label>
                        <button
                          type="button"
                          onClick={handleSaveSettings}
                          className="h-8 rounded-lg bg-blue-600 px-3 font-semibold text-white hover:bg-blue-500"
                        >
                          Save Settings
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Staff Roles */}
              {staff.length > 0 && (
                <div className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
                  <h3 className="text-sm font-semibold">Staff &amp; Role Management</h3>
                  <div className="mt-3 space-y-2">
                    {staff.slice(0, 8).map((u) => (
                      <div
                        key={u.id}
                        className="rounded-lg border border-zinc-200 p-3 text-xs dark:border-zinc-800"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold">
                            {u.username}{' '}
                            <span className="font-normal text-zinc-500">({u.email})</span>
                          </span>
                          <span className="text-[11px] text-zinc-500">
                            {u.mfaEnabled ? 'MFA On' : 'MFA Off'}
                          </span>
                        </div>
                        <div className="mt-2 flex flex-wrap gap-2">
                          {ALL_ROLES.map((role) => {
                            const has = u.roles.includes(role);
                            return (
                              <label key={role} className="inline-flex items-center gap-1 text-[11px]">
                                <input
                                  type="checkbox"
                                  checked={has}
                                  onChange={(e) =>
                                    handleRoleChange(u.id, role, e.target.checked, u.roles)
                                  }
                                />
                                {role}
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : tab === 'security' ? (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <input
                  value={secSearch}
                  onChange={(e) => setSecSearch(e.target.value)}
                  placeholder="Search user email or username..."
                  className="h-9 w-full max-w-sm rounded-lg border border-zinc-300 bg-white px-3 text-xs dark:border-zinc-700 dark:bg-[#11141C]"
                />
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-zinc-500">Retention: {retentionDays}d</span>
                  <button
                    type="button"
                    onClick={handlePruneLogs}
                    className="h-8 rounded-lg border border-zinc-300 px-3 font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                  >
                    Prune Expired Logs
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-500 dark:border-zinc-800 dark:bg-[#11141C]">
                    <tr>
                      <th className="px-3 py-2.5 font-medium">Account</th>
                      <th className="px-3 py-2.5 font-medium">Status</th>
                      <th className="px-3 py-2.5 font-medium">MFA / Sessions</th>
                      <th className="px-3 py-2.5 font-medium">Controls</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200/70 dark:divide-zinc-800/70">
                    {secUsers.map((u) => (
                      <tr key={u.id}>
                        <td className="px-3 py-2.5">
                          <p className="font-semibold">{u.username}</p>
                          <p className="text-[11px] text-zinc-500">{u.email}</p>
                        </td>
                        <td className="px-3 py-2.5">{u.status}</td>
                        <td className="px-3 py-2.5 tabular-nums">
                          {u.mfaEnabled ? 'MFA On' : 'No MFA'} · {u.activeSessionCount ?? 0} active
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleRevokeSessions(u.id)}
                              className="rounded border border-zinc-300 px-2 py-1 text-[11px] hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                            >
                              Revoke Sessions
                            </button>
                            <button
                              type="button"
                              onClick={() => handleForcePasswordReset(u.id)}
                              className="rounded border border-zinc-300 px-2 py-1 text-[11px] hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                            >
                              Reset PW
                            </button>
                            <button
                              type="button"
                              onClick={() => setAlertTarget(u.id)}
                              className="inline-flex items-center gap-1 rounded border border-zinc-300 px-2 py-1 text-[11px] hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                            >
                              <Bell className="h-3 w-3" /> Alert
                            </button>
                            {u.status === 'ACTIVE' ? (
                              <button
                                type="button"
                                onClick={() => handleSecurityStatus(u.id, 'SUSPENDED')}
                                className="rounded border border-rose-500/40 px-2 py-1 text-[11px] text-rose-600 hover:bg-rose-500/10 dark:text-rose-400"
                              >
                                Suspend
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleSecurityStatus(u.id, 'ACTIVE')}
                                className="rounded border border-emerald-500/40 px-2 py-1 text-[11px] text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-400"
                              >
                                Unlock
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {alertTarget && (
                <div className="space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/5 p-4 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">Send Security Alert to {alertTarget}</span>
                    <button type="button" onClick={() => setAlertTarget('')} className="text-zinc-500">
                      Cancel
                    </button>
                  </div>
                  <input
                    value={alertTitle}
                    onChange={(e) => setAlertTitle(e.target.value)}
                    className="h-8 w-full rounded border border-zinc-300 bg-white px-2.5 dark:border-zinc-700 dark:bg-[#11141C]"
                  />
                  <textarea
                    value={alertMessage}
                    onChange={(e) => setAlertMessage(e.target.value)}
                    rows={2}
                    className="w-full rounded border border-zinc-300 bg-white p-2.5 dark:border-zinc-700 dark:bg-[#11141C]"
                  />
                  <button
                    type="button"
                    onClick={handleSendAlert}
                    className="rounded-lg bg-amber-600 px-3 py-1.5 font-semibold text-white"
                  >
                    Dispatch Alert
                  </button>
                </div>
              )}

              <div className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
                <h3 className="text-sm font-semibold">Recent Auth Events</h3>
                <div className="mt-2 max-h-52 space-y-1 overflow-y-auto text-xs">
                  {secEvents.slice(0, 20).map((ev) => (
                    <div
                      key={ev.id}
                      className="flex items-center justify-between border-b border-zinc-200/60 py-1.5 dark:border-zinc-800/60"
                    >
                      <span className="font-mono text-[11px]">{ev.eventType}</span>
                      <span className="text-zinc-500">
                        {ev.ipMasked ?? 'masked'} · {ev.createdAt.slice(0, 19).replace('T', ' ')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : tab === 'builder' ? (
            <div className="grid gap-5 lg:grid-cols-12">
              {/* Controls */}
              <div className="space-y-4 lg:col-span-5">
                <div className="flex flex-wrap gap-2">
                  {templates.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => {
                        setThemeConfig(tpl.config);
                        setDraftName(`${tpl.name} Draft`);
                        refreshSandboxPreview(tpl.config, customCss, customHtml, customJs);
                      }}
                      className="rounded-lg border border-zinc-300 px-2.5 py-1.5 text-[11px] font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                    >
                      {tpl.name}
                    </button>
                  ))}
                </div>

                <div className="space-y-2.5 rounded-xl border border-zinc-200 p-4 text-xs dark:border-zinc-800">
                  <input
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    placeholder="Version name"
                    className="h-8 w-full rounded-lg border border-zinc-300 bg-white px-2.5 dark:border-zinc-700 dark:bg-[#11141C]"
                  />
                  <input
                    value={themeConfig.brandName}
                    onChange={(e) => setThemeConfig({ ...themeConfig, brandName: e.target.value })}
                    placeholder="Brand name"
                    className="h-8 w-full rounded-lg border border-zinc-300 bg-white px-2.5 dark:border-zinc-700 dark:bg-[#11141C]"
                  />
                  <input
                    value={themeConfig.tagline}
                    onChange={(e) => setThemeConfig({ ...themeConfig, tagline: e.target.value })}
                    placeholder="Hero tagline"
                    className="h-8 w-full rounded-lg border border-zinc-300 bg-white px-2.5 dark:border-zinc-700 dark:bg-[#11141C]"
                  />
                  <div className="flex items-center gap-2">
                    <select
                      value={themeConfig.defaultMode}
                      onChange={(e) =>
                        setThemeConfig({
                          ...themeConfig,
                          defaultMode: e.target.value as 'dark' | 'light',
                        })
                      }
                      className="h-8 flex-1 rounded-lg border border-zinc-300 bg-white px-2 dark:border-zinc-700 dark:bg-[#11141C]"
                    >
                      <option value="dark">Obsidian Dark</option>
                      <option value="light">Daylight Light</option>
                    </select>
                    <input
                      type="color"
                      value={themeConfig.accentColor}
                      onChange={(e) =>
                        setThemeConfig({ ...themeConfig, accentColor: e.target.value })
                      }
                      aria-label="Accent color"
                      className="h-8 w-12 cursor-pointer rounded border border-zinc-300 dark:border-zinc-700"
                    />
                  </div>
                </div>

                {/* Homepage sections reorder */}
                <div className="rounded-xl border border-zinc-200 p-4 text-xs dark:border-zinc-800">
                  <p className="font-semibold">Homepage Sections</p>
                  <div className="mt-2 space-y-1.5">
                    {themeConfig.sections.map((s, idx) => (
                      <div
                        key={s.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-zinc-200 px-2.5 py-1.5 dark:border-zinc-800"
                      >
                        <label className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={s.enabled}
                            onChange={(e) =>
                              setThemeConfig((prev) => ({
                                ...prev,
                                sections: prev.sections.map((item, i) =>
                                  i === idx ? { ...item, enabled: e.target.checked } : item,
                                ),
                              }))
                            }
                          />
                          {s.title}
                        </label>
                        <div className="flex gap-1">
                          <button
                            type="button"
                            onClick={() => moveSection(idx, -1)}
                            aria-label="Move section up"
                            className="rounded p-1 hover:bg-zinc-200 dark:hover:bg-zinc-800"
                          >
                            <ArrowUp className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveSection(idx, 1)}
                            aria-label="Move section down"
                            className="rounded p-1 hover:bg-zinc-200 dark:hover:bg-zinc-800"
                          >
                            <ArrowDown className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Custom code (sandboxed) */}
                <div className="space-y-2 rounded-xl border border-zinc-200 p-4 text-xs dark:border-zinc-800">
                  <p className="font-semibold">Custom CSS / HTML / JS (Sandboxed)</p>
                  <p className="text-[11px] text-zinc-500">
                    Executes strictly in an opaque-origin sandbox iframe. Custom HTML/JS publishing
                    requires SUPER_ADMIN.
                  </p>
                  <textarea
                    value={customCss}
                    onChange={(e) => setCustomCss(e.target.value)}
                    placeholder="/* Custom CSS */"
                    rows={2}
                    className="w-full rounded border border-zinc-300 bg-white p-2 font-mono text-[11px] dark:border-zinc-700 dark:bg-[#11141C]"
                  />
                  <textarea
                    value={customHtml}
                    onChange={(e) => setCustomHtml(e.target.value)}
                    placeholder="<!-- Custom HTML widget -->"
                    rows={2}
                    className="w-full rounded border border-zinc-300 bg-white p-2 font-mono text-[11px] dark:border-zinc-700 dark:bg-[#11141C]"
                  />
                  <textarea
                    value={customJs}
                    onChange={(e) => setCustomJs(e.target.value)}
                    placeholder="// Custom JS (isolated sandbox)"
                    rows={2}
                    className="w-full rounded border border-zinc-300 bg-white p-2 font-mono text-[11px] dark:border-zinc-700 dark:bg-[#11141C]"
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => refreshSandboxPreview()}
                      className="rounded-lg border border-zinc-300 px-3 py-1.5 font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                    >
                      Refresh Preview
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveDraft}
                      className="rounded-lg bg-blue-600 px-3 py-1.5 font-semibold text-white hover:bg-blue-500"
                    >
                      Save Draft
                    </button>
                  </div>
                </div>
              </div>

              {/* Isolated Sandbox Preview + Version History */}
              <div className="space-y-4 lg:col-span-7">
                <div className="overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800">
                  <div className="flex items-center justify-between border-b border-zinc-200 bg-zinc-50 px-3 py-2 text-[11px] dark:border-zinc-800 dark:bg-[#11141C]">
                    <span className="font-semibold">Isolated Sandboxed Preview</span>
                    <span className="font-mono text-zinc-500">sandbox=&quot;allow-scripts&quot;</span>
                  </div>
                  <iframe
                    title="Sandboxed Storefront Theme Preview"
                    sandbox="allow-scripts"
                    srcDoc={previewHtml}
                    className="h-[340px] w-full bg-white"
                  />
                </div>

                <div className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
                  <h3 className="text-sm font-semibold">Version History</h3>
                  <div className="mt-2 max-h-48 space-y-2 overflow-y-auto text-xs">
                    {versions.map((v) => (
                      <div
                        key={v.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-200 px-3 py-2 dark:border-zinc-800"
                      >
                        <div>
                          <span className="font-semibold">
                            v{v.versionNumber} · {v.name}
                          </span>
                          <span className="ml-2 text-[11px] text-zinc-500">{v.status}</span>
                        </div>
                        <div className="flex gap-1.5">
                          {v.status === 'DRAFT' && (
                            <button
                              type="button"
                              onClick={() => handlePublishVersion(v.id)}
                              className="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-medium text-white"
                            >
                              Publish
                            </button>
                          )}
                          {v.status === 'ARCHIVED' && (
                            <button
                              type="button"
                              onClick={() => handleRollbackVersion(v.id)}
                              className="rounded border border-zinc-300 px-2.5 py-1 text-[11px] font-medium dark:border-zinc-700"
                            >
                              Rollback
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            /* Reseller Hub */
            <div className="space-y-5">
              {!resellerAccount ? (
                <div className="mx-auto max-w-lg rounded-xl border border-zinc-200 p-6 dark:border-zinc-800">
                  <h3 className="text-base font-semibold">Become a NovaKey Reseller</h3>
                  <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                    Access tiered wholesale discounts, automated wallet fulfillment, and scoped
                    API keys for your storefront.
                  </p>
                  <div className="mt-4 flex gap-2">
                    <input
                      value={businessName}
                      onChange={(e) => setBusinessName(e.target.value)}
                      placeholder="Your business or store name"
                      className="h-9 flex-1 rounded-lg border border-zinc-300 bg-white px-3 text-xs dark:border-zinc-700 dark:bg-[#11141C]"
                    />
                    <button
                      type="button"
                      onClick={handleResellerApply}
                      className="h-9 rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-500"
                    >
                      Apply
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div className="rounded-xl border border-zinc-200 p-3 dark:border-zinc-800">
                      <p className="text-[11px] text-zinc-500">Status</p>
                      <p className="mt-1 text-sm font-semibold">{resellerAccount.status}</p>
                    </div>
                    <div className="rounded-xl border border-zinc-200 p-3 dark:border-zinc-800">
                      <p className="text-[11px] text-zinc-500">Tier</p>
                      <p className="mt-1 text-sm font-semibold">{resellerAccount.tier}</p>
                    </div>
                    <div className="rounded-xl border border-zinc-200 p-3 dark:border-zinc-800">
                      <p className="text-[11px] text-zinc-500">Discount</p>
                      <p className="mt-1 text-sm font-semibold tabular-nums">
                        {(resellerAccount.discountBps / 100).toFixed(1)}%
                      </p>
                    </div>
                    <div className="rounded-xl border border-zinc-200 p-3 dark:border-zinc-800">
                      <p className="text-[11px] text-zinc-500">Wallet</p>
                      <p className="mt-1 text-sm font-semibold tabular-nums">
                        {usd(resellerWalletCents)}
                      </p>
                    </div>
                  </div>

                  {resellerAccount.status === 'APPROVED' && (
                    <div className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
                      <h3 className="flex items-center gap-2 text-sm font-semibold">
                        <KeyRound className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                        Reseller API Keys
                      </h3>
                      <p className="mt-1 text-[11px] text-zinc-500">
                        Keys are stored as SHA-256 hashes. Raw secrets are shown only once on
                        creation.
                      </p>
                      <div className="mt-3 flex gap-2">
                        <input
                          value={newKeyLabel}
                          onChange={(e) => setNewKeyLabel(e.target.value)}
                          placeholder="Key label"
                          className="h-8 flex-1 rounded-lg border border-zinc-300 bg-white px-2.5 text-xs dark:border-zinc-700 dark:bg-[#11141C]"
                        />
                        <button
                          type="button"
                          onClick={handleCreateApiKey}
                          className="h-8 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-500"
                        >
                          Generate Key
                        </button>
                      </div>

                      {createdSecretKey && (
                        <div className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs">
                          <code className="truncate font-mono">{createdSecretKey}</code>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(createdSecretKey);
                              showOk('Secret key copied');
                            }}
                            className="inline-flex shrink-0 items-center gap-1 rounded bg-emerald-600 px-2 py-1 text-[11px] font-medium text-white"
                          >
                            <Copy className="h-3 w-3" /> Copy
                          </button>
                        </div>
                      )}

                      <div className="mt-3 space-y-2 text-xs">
                        {resellerKeys.map((k) => (
                          <div
                            key={k.id}
                            className="flex items-center justify-between rounded-lg border border-zinc-200 px-3 py-2 dark:border-zinc-800"
                          >
                            <span>
                              <span className="font-semibold">{k.label}</span> ·{' '}
                              <code className="font-mono text-[11px] text-zinc-500">
                                {k.keyPrefix}…
                              </code>
                              {k.revokedAt && (
                                <span className="ml-2 text-rose-500">Revoked</span>
                              )}
                            </span>
                            {!k.revokedAt && (
                              <button
                                type="button"
                                onClick={() => handleRevokeApiKey(k.id)}
                                aria-label="Revoke API key"
                                className="inline-flex items-center gap-1 rounded border border-rose-500/40 px-2 py-1 text-[11px] text-rose-600 dark:text-rose-400"
                              >
                                <Trash2 className="h-3 w-3" /> Revoke
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {hasStaffRole && adminResellers.length > 0 && (
                <div className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
                  <h3 className="text-sm font-semibold">Admin: Reseller Approvals</h3>
                  <div className="mt-3 space-y-2 text-xs">
                    {adminResellers.map((r) => (
                      <div
                        key={r.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-200 px-3 py-2 dark:border-zinc-800"
                      >
                        <div>
                          <span className="font-semibold">{r.businessName}</span> ·{' '}
                          <span className="text-zinc-500">
                            {r.username} ({r.status} / {r.tier})
                          </span>
                        </div>
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleUpdateReseller(r.id, 'APPROVED', 'SILVER')}
                            className="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-medium text-white"
                          >
                            Approve (Silver)
                          </button>
                          <button
                            type="button"
                            onClick={() => handleUpdateReseller(r.id, 'SUSPENDED')}
                            className="rounded border border-rose-500/40 px-2.5 py-1 text-[11px] text-rose-600 dark:text-rose-400"
                          >
                            Suspend
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
