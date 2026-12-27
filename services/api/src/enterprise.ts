/**
 * Stages 8–11 Pure Web-Standard Domain Logic:
 * - Admin analytics aggregation & formula-injection-safe CSV export
 * - Theme templates, builder validation, HTML sanitization & sandbox preview CSP
 * - Reseller tier discounts, commission math & API key validation
 * - Security notification validation
 */

import { validationError } from './errors';
import type { RoleName } from './types';

export type ThemeStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
export type ResellerStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'SUSPENDED';
export type ResellerTier = 'STANDARD' | 'SILVER' | 'GOLD' | 'ENTERPRISE';
export type SecuritySeverity = 'INFO' | 'WARNING' | 'CRITICAL';

export interface ThemeSectionConfig {
  id: string;
  type: 'hero' | 'featured' | 'categories' | 'flash_sale' | 'catalog' | 'trust' | 'promo_banner';
  title: string;
  enabled: boolean;
}

export interface ThemeConfig {
  brandName: string;
  tagline: string;
  defaultMode: 'dark' | 'light';
  accentColor: string;
  fontFamily: 'Inter' | 'Plus Jakarta Sans' | 'Space Grotesk' | 'System';
  buttonRadius: 'none' | 'md' | 'lg' | 'full';
  announcementText: string;
  sections: ThemeSectionConfig[];
}

export interface ThemeVersionRecord {
  id: string;
  name: string;
  versionNumber: number;
  status: ThemeStatus;
  config: ThemeConfig;
  customCss: string;
  customHtml: string;
  customJs: string;
  createdBy: string;
  publishedBy: string | null;
  createdAt: string;
  publishedAt: string | null;
}

export interface ResellerAccountRecord {
  id: string;
  userId: string;
  businessName: string;
  status: ResellerStatus;
  tier: ResellerTier;
  discountBps: number;
  commissionBps: number;
  approvedBy: string | null;
  approvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ResellerApiKeyRecord {
  id: string;
  resellerId: string;
  userId: string;
  label: string;
  keyPrefix: string;
  scopes: string[];
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface ResellerApiKeySecretRecord extends ResellerApiKeyRecord {
  keyHash: string;
}

export interface SecurityNotificationRecord {
  id: string;
  userId: string;
  severity: SecuritySeverity;
  title: string;
  message: string;
  sentBy: string | null;
  readAt: string | null;
  createdAt: string;
}

export const VALID_SEASONAL_EVENT_IDS = [
  'default',
  'christmas',
  'halloween',
  'chinese_new_year',
  'khmer_new_year',
  'black_friday',
  'summer_sale',
  'new_year',
] as const;

export type SeasonalEventId = (typeof VALID_SEASONAL_EVENT_IDS)[number];

export function isSeasonalEventId(value: unknown): value is SeasonalEventId {
  return typeof value === 'string' && VALID_SEASONAL_EVENT_IDS.includes(value as SeasonalEventId);
}

export interface StoreSettings {
  brandName: string;
  seoTitle: string;
  seoDescription: string;
  defaultCurrency: 'USD' | 'EUR' | 'GBP' | 'KHR';
  maintenanceMode: boolean;
  lowStockThreshold: number;
  expenseRatioBps: number;
  activeEventId: SeasonalEventId;
}

export const DEFAULT_STORE_SETTINGS: StoreSettings = {
  brandName: 'NovaKey',
  seoTitle: 'NovaKey Enterprise Marketplace',
  seoDescription:
    'Verified digital gift cards, PC game keys, console memberships, mobile top-ups, and software licenses with encrypted delivery.',
  defaultCurrency: 'USD',
  maintenanceMode: false,
  lowStockThreshold: 5,
  expenseRatioBps: 7200, // ~72% COGS + payment fees estimate
  activeEventId: 'christmas',
};

export const THEME_TEMPLATES: ReadonlyArray<{ id: string; name: string; description: string; config: ThemeConfig }> = [
  {
    id: 'obsidian_vault',
    name: 'Obsidian Vault',
    description: 'High-contrast dark gaming storefront with electric blue CTAs.',
    config: {
      brandName: 'NovaKey',
      tagline: 'Digital keys and gift cards, delivered straight to your vault.',
      defaultMode: 'dark',
      accentColor: '#2563EB',
      fontFamily: 'Inter',
      buttonRadius: 'lg',
      announcementText: 'Automated AES-256-GCM encrypted code delivery · Multi-currency pricing',
      sections: [
        { id: 'hero', type: 'hero', title: 'Hero Showcase', enabled: true },
        { id: 'featured', type: 'featured', title: 'Featured Picks', enabled: true },
        { id: 'catalog', type: 'catalog', title: 'Browse Catalog', enabled: true },
        { id: 'flash_sale', type: 'flash_sale', title: 'Flash Sales', enabled: true },
        { id: 'trust', type: 'trust', title: 'Delivery Guarantee', enabled: true },
      ],
    },
  },
  {
    id: 'daylight_editorial',
    name: 'Daylight Editorial',
    description: 'Crisp minimalist white storefront optimized for software & productivity licenses.',
    config: {
      brandName: 'NovaKey Direct',
      tagline: 'Genuine software licenses and digital cards with instant fulfillment.',
      defaultMode: 'light',
      accentColor: '#0F172A',
      fontFamily: 'Plus Jakarta Sans',
      buttonRadius: 'md',
      announcementText: 'Verified regional editions · Direct encrypted key vault',
      sections: [
        { id: 'hero', type: 'hero', title: 'Hero Showcase', enabled: true },
        { id: 'categories', type: 'categories', title: 'Category Strip', enabled: true },
        { id: 'catalog', type: 'catalog', title: 'Full Catalog', enabled: true },
        { id: 'featured', type: 'featured', title: 'Editor Picks', enabled: true },
        { id: 'trust', type: 'trust', title: 'Buyer Protection', enabled: true },
      ],
    },
  },
  {
    id: 'emerald_arcade',
    name: 'Emerald Arcade',
    description: 'Bold dark slate storefront accented with high-energy emerald actions.',
    config: {
      brandName: 'NovaKey Arcade',
      tagline: 'Instant console passes, wallet top-ups, and launch-day PC keys.',
      defaultMode: 'dark',
      accentColor: '#059669',
      fontFamily: 'Space Grotesk',
      buttonRadius: 'lg',
      announcementText: 'Flash drops every Friday · Reseller API enabled',
      sections: [
        { id: 'promo_banner', type: 'promo_banner', title: 'Promo Banner', enabled: true },
        { id: 'hero', type: 'hero', title: 'Hero Showcase', enabled: true },
        { id: 'flash_sale', type: 'flash_sale', title: 'Flash Sales', enabled: true },
        { id: 'featured', type: 'featured', title: 'Featured Drops', enabled: true },
        { id: 'catalog', type: 'catalog', title: 'Browse Catalog', enabled: true },
        { id: 'trust', type: 'trust', title: 'Delivery Guarantee', enabled: true },
      ],
    },
  },
];

export const DEFAULT_THEME_CONFIG: ThemeConfig = THEME_TEMPLATES[0].config;

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const ALLOWED_SECTION_TYPES = new Set<ThemeSectionConfig['type']>([
  'hero',
  'featured',
  'categories',
  'flash_sale',
  'catalog',
  'trust',
  'promo_banner',
]);
const ALLOWED_FONTS = new Set<ThemeConfig['fontFamily']>([
  'Inter',
  'Plus Jakarta Sans',
  'Space Grotesk',
  'System',
]);
const ALLOWED_RADIUS = new Set<ThemeConfig['buttonRadius']>(['none', 'md', 'lg', 'full']);

/**
 * Neutralizes spreadsheet formula injection (=, +, -, @, \t, \r)
 * and properly quotes RFC-4180 CSV cells.
 */
export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function buildCsvDocument(headers: string[], rows: unknown[][]): string {
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(','));
  }
  return lines.join('\r\n');
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Defense-in-depth sanitizer for custom CSS used in the sandboxed preview.
 * Blocks @import external fetches and javascript:/expression() vectors.
 */
export function sanitizeCustomCss(raw: string): string {
  return raw
    .slice(0, 12_000)
    .replace(/@import[^;]+;?/gi, '')
    .replace(/expression\s*\([^)]*\)/gi, '')
    .replace(/javascript\s*:/gi, '');
}

/**
 * Builds an isolated HTML document strictly for `<iframe sandbox="allow-scripts">`
 * (NO `allow-same-origin`). The iframe has an opaque `null` origin and cannot
 * read main-origin cookies, localStorage, sessionStorage, or customer data.
 */
export function buildSandboxedPreviewHtml(params: {
  config: ThemeConfig;
  customCss?: string;
  customHtml?: string;
  customJs?: string;
}): string {
  const { config } = params;
  const isDark = config.defaultMode === 'dark';
  const bg = isDark ? '#0B0D14' : '#F8FAFC';
  const surface = isDark ? '#131620' : '#FFFFFF';
  const ink = isDark ? '#F4F4F5' : '#09090B';
  const muted = isDark ? '#A1A1AA' : '#52525B';
  const border = isDark ? '#27272A' : '#E4E4E7';
  const accent = HEX_COLOR_RE.test(config.accentColor) ? config.accentColor : '#2563EB';
  const radiusMap: Record<ThemeConfig['buttonRadius'], string> = {
    none: '0px',
    md: '6px',
    lg: '10px',
    full: '9999px',
  };
  const btnRadius = radiusMap[config.buttonRadius] ?? '10px';
  const css = sanitizeCustomCss(params.customCss ?? '');
  const htmlBlock = (params.customHtml ?? '').slice(0, 16_000);
  const jsBlock = (params.customJs ?? '').slice(0, 8_000);

  const sectionHtml = config.sections
    .filter((s) => s.enabled)
    .map(
      (s) =>
        `<section class="nk-section"><h3>${escapeHtml(s.title)}</h3><p>Module: ${escapeHtml(
          s.type,
        )}</p></section>`,
    )
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src https: data:; form-action 'none'; base-uri 'none';" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<style>
  * { box-sizing: border-box; }
  body { margin: 0; font-family: ${escapeHtml(config.fontFamily)}, system-ui, sans-serif; background: ${bg}; color: ${ink}; }
  .nk-bar { background: ${accent}; color: #fff; font-size: 11px; padding: 8px 16px; text-align: center; }
  .nk-nav { display: flex; justify-content: space-between; align-items: center; padding: 14px 20px; border-bottom: 1px solid ${border}; background: ${surface}; }
  .nk-brand { font-weight: 700; letter-spacing: -0.02em; }
  .nk-btn { background: ${accent}; color: #fff; border: 0; padding: 8px 16px; border-radius: ${btnRadius}; font-weight: 600; font-size: 12px; }
  .nk-hero { padding: 28px 20px; border-bottom: 1px solid ${border}; }
  .nk-hero h1 { margin: 0 0 8px; font-size: 22px; line-height: 1.25; }
  .nk-hero p { margin: 0 0 16px; color: ${muted}; font-size: 13px; }
  .nk-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; padding: 16px 20px; }
  .nk-section { border: 1px solid ${border}; background: ${surface}; border-radius: 10px; padding: 12px; }
  .nk-section h3 { margin: 0 0 4px; font-size: 13px; }
  .nk-section p { margin: 0; color: ${muted}; font-size: 11px; }
  .nk-custom { margin: 0 20px 16px; padding: 12px; border: 1px dashed ${border}; border-radius: 10px; font-size: 12px; }
  .nk-origin { font-size: 10px; color: ${muted}; padding: 10px 20px; border-top: 1px solid ${border}; }
  ${css}
</style>
</head>
<body>
  <div class="nk-bar">${escapeHtml(config.announcementText)}</div>
  <header class="nk-nav">
    <span class="nk-brand">${escapeHtml(config.brandName)}</span>
    <button class="nk-btn" type="button">Browse Store</button>
  </header>
  <div class="nk-hero">
    <h1>${escapeHtml(config.tagline)}</h1>
    <p>Isolated preview origin · Zero access to cookies, tokens, or customer records.</p>
    <button class="nk-btn" type="button">Shop Digital Keys</button>
  </div>
  <div class="nk-grid">${sectionHtml}</div>
  ${htmlBlock.trim() ? `<div class="nk-custom">${htmlBlock}</div>` : ''}
  <div class="nk-origin" id="sandbox-status">Sandbox active (opaque origin)</div>
  <script>
    (function () {
      try {
        var el = document.getElementById('sandbox-status');
        if (el) el.textContent = 'Sandbox origin: ' + String(window.origin || 'null') + ' · cookies inaccessible';
      } catch (_e) {}
    })();
    ${jsBlock}
  </script>
</body>
</html>`;
}

export function validateThemeConfig(raw: unknown): ThemeConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw validationError('Theme config must be an object', { config: 'Expected object' });
  }
  const c = raw as Record<string, unknown>;
  const brandName = typeof c.brandName === 'string' ? c.brandName.trim() : '';
  const tagline = typeof c.tagline === 'string' ? c.tagline.trim() : '';
  const announcementText = typeof c.announcementText === 'string' ? c.announcementText.trim() : '';
  const defaultMode = c.defaultMode === 'light' ? 'light' : 'dark';
  const accentColor =
    typeof c.accentColor === 'string' && HEX_COLOR_RE.test(c.accentColor.trim())
      ? c.accentColor.trim().toUpperCase()
      : '#2563EB';
  const fontFamily =
    typeof c.fontFamily === 'string' && ALLOWED_FONTS.has(c.fontFamily as ThemeConfig['fontFamily'])
      ? (c.fontFamily as ThemeConfig['fontFamily'])
      : 'Inter';
  const buttonRadius =
    typeof c.buttonRadius === 'string' &&
    ALLOWED_RADIUS.has(c.buttonRadius as ThemeConfig['buttonRadius'])
      ? (c.buttonRadius as ThemeConfig['buttonRadius'])
      : 'lg';

  if (brandName.length < 2 || brandName.length > 60) {
    throw validationError('Brand name must be 2–60 characters', {
      brandName: 'Must be 2–60 characters',
    });
  }
  if (tagline.length < 4 || tagline.length > 160) {
    throw validationError('Tagline must be 4–160 characters', {
      tagline: 'Must be 4–160 characters',
    });
  }

  const rawSections = Array.isArray(c.sections) ? c.sections : DEFAULT_THEME_CONFIG.sections;
  const sections: ThemeSectionConfig[] = rawSections.slice(0, 12).map((item, idx) => {
    const s = (item ?? {}) as Record<string, unknown>;
    const type =
      typeof s.type === 'string' && ALLOWED_SECTION_TYPES.has(s.type as ThemeSectionConfig['type'])
        ? (s.type as ThemeSectionConfig['type'])
        : 'catalog';
    const title = typeof s.title === 'string' && s.title.trim() ? s.title.trim().slice(0, 60) : `Section ${idx + 1}`;
    const id = typeof s.id === 'string' && s.id.trim() ? s.id.trim().slice(0, 40) : `${type}_${idx}`;
    return { id, type, title, enabled: s.enabled !== false };
  });

  return {
    brandName,
    tagline,
    defaultMode,
    accentColor,
    fontFamily,
    buttonRadius,
    announcementText: announcementText.slice(0, 160),
    sections,
  };
}

export function validateResellerApplyInput(raw: unknown): { businessName: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw validationError('Request body must be an object', { businessName: 'Required' });
  }
  const businessName =
    typeof (raw as Record<string, unknown>).businessName === 'string'
      ? ((raw as Record<string, unknown>).businessName as string).trim()
      : '';
  if (businessName.length < 3 || businessName.length > 80) {
    throw validationError('Business name must be 3–80 characters', {
      businessName: 'Must be 3–80 characters',
    });
  }
  return { businessName };
}

export function computeResellerUnitPriceCents(basePriceCents: number, discountBps: number): number {
  const clampedBps = Math.max(0, Math.min(4000, Math.floor(discountBps)));
  return Math.max(100, Math.round((basePriceCents * (10000 - clampedBps)) / 10000));
}

export function validateCouponCreateInput(raw: unknown): {
  code: string;
  discountType: 'PERCENT_BPS' | 'FIXED_CENTS';
  discountValue: number;
  minOrderCents: number;
  maxUses: number | null;
} {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw validationError('Coupon body must be an object', { code: 'Required' });
  }
  const b = raw as Record<string, unknown>;
  const code = typeof b.code === 'string' ? b.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '') : '';
  if (code.length < 3 || code.length > 24) {
    throw validationError('Coupon code must be 3–24 alphanumeric characters', {
      code: 'Must be 3–24 characters',
    });
  }
  const rawType = typeof b.discountType === 'string' ? b.discountType.toUpperCase() : 'PERCENT_BPS';
  const isFixed = rawType === 'FIXED' || rawType === 'FIXED_CENTS';
  const discountType: 'PERCENT_BPS' | 'FIXED_CENTS' = isFixed ? 'FIXED_CENTS' : 'PERCENT_BPS';
  const rawVal = Number(b.discountValue);
  if (!Number.isInteger(rawVal) || rawVal <= 0) {
    throw validationError('discountValue must be a positive integer', {
      discountValue: 'Must be positive integer',
    });
  }
  // If client sends PERCENT with e.g. 15, convert to basis points (1500); if PERCENT_BPS, keep as-is
  const discountValue =
    !isFixed && rawType === 'PERCENT' ? rawVal * 100 : rawVal;
  if (!isFixed && discountValue > 8000) {
    throw validationError('Percentage discount cannot exceed 80%', {
      discountValue: 'Max 80%',
    });
  }
  const minOrderCents = Number.isInteger(Number(b.minOrderCents)) ? Math.max(0, Number(b.minOrderCents)) : 0;
  const maxUses =
    b.maxUses === null || b.maxUses === undefined || b.maxUses === ''
      ? null
      : Number.isInteger(Number(b.maxUses)) && Number(b.maxUses) > 0
        ? Number(b.maxUses)
        : null;
  return { code, discountType, discountValue, minOrderCents, maxUses };
}

export function validateRolesList(raw: unknown): RoleName[] {
  const valid = new Set<RoleName>([
    'SUPER_ADMIN',
    'SECURITY_ADMIN',
    'PRODUCT_ADMIN',
    'ORDER_ADMIN',
    'FINANCE_ADMIN',
    'CUSTOMER_SUPPORT',
    'RESELLER',
    'CUSTOMER',
  ]);
  if (!Array.isArray(raw) || raw.length === 0) {
    throw validationError('roles must be a non-empty array', { roles: 'Select at least one role' });
  }
  const out: RoleName[] = [];
  for (const r of raw) {
    if (typeof r !== 'string' || !valid.has(r as RoleName)) {
      throw validationError(`Invalid role: ${String(r)}`, { roles: 'Contains invalid role' });
    }
    if (!out.includes(r as RoleName)) out.push(r as RoleName);
  }
  return out;
}

export function validateSecurityNotificationInput(raw: unknown): {
  severity: SecuritySeverity;
  title: string;
  message: string;
} {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw validationError('Notification body must be an object', { title: 'Required' });
  }
  const b = raw as Record<string, unknown>;
  const severity: SecuritySeverity =
    b.severity === 'CRITICAL' ? 'CRITICAL' : b.severity === 'WARNING' ? 'WARNING' : 'INFO';
  const title = typeof b.title === 'string' ? b.title.trim() : '';
  const message = typeof b.message === 'string' ? b.message.trim() : '';
  if (title.length < 3 || title.length > 100) {
    throw validationError('Title must be 3–100 characters', { title: 'Must be 3–100 characters' });
  }
  if (message.length < 5 || message.length > 1000) {
    throw validationError('Message must be 5–1000 characters', { message: 'Must be 5–1000 characters' });
  }
  return { severity, title, message };
}

export function validateApiKeyScopes(raw: unknown): string[] {
  const allowed = new Set(['catalog:read', 'orders:create', 'orders:read']);
  if (!Array.isArray(raw) || raw.length === 0) {
    return ['catalog:read', 'orders:read'];
  }
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && allowed.has(item) && !out.includes(item)) {
      out.push(item);
    }
  }
  return out.length > 0 ? out : ['catalog:read', 'orders:read'];
}
