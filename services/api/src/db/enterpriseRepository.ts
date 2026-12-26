/**
 * Stages 8–11 Runtime-Portable Enterprise Repository.
 * Covers Website Builder theme versions, Reseller accounts & hashed API keys,
 * Security Center notifications, and Admin coupon management.
 * Supports both Cloudflare D1 (strictly parameterized SQL) and in-memory preview.
 */

import { generateId } from '../crypto';
import {
  DEFAULT_THEME_CONFIG,
  type ResellerAccountRecord,
  type ResellerApiKeyRecord,
  type ResellerApiKeySecretRecord,
  type ResellerStatus,
  type ResellerTier,
  type SecurityNotificationRecord,
  type SecuritySeverity,
  type ThemeConfig,
  type ThemeVersionRecord,
} from '../enterprise';
import { conflict, notFound } from '../errors';
import type { CouponRecord } from '../orders';
import type { D1DatabaseLike } from '../types';

export interface CreateThemeDraftParams {
  name: string;
  config: ThemeConfig;
  customCss: string;
  customHtml: string;
  customJs: string;
  createdBy: string;
}

export interface UpdateResellerParams {
  status?: ResellerStatus;
  tier?: ResellerTier;
  discountBps?: number;
  commissionBps?: number;
  approvedBy?: string | null;
}

export interface CreateApiKeyParams {
  resellerId: string;
  userId: string;
  label: string;
  keyPrefix: string;
  keyHash: string;
  scopes: string[];
}

export interface CreateCouponParams {
  code: string;
  discountType: 'PERCENT_BPS' | 'FIXED_CENTS';
  discountValue: number;
  minOrderCents: number;
  maxUses: number | null;
}

export interface EnterpriseRepository {
  // Website Builder & Themes
  listThemeVersions(): Promise<ThemeVersionRecord[]>;
  getPublishedTheme(): Promise<ThemeVersionRecord | null>;
  createThemeDraft(params: CreateThemeDraftParams): Promise<ThemeVersionRecord>;
  publishThemeVersion(versionId: string, publishedBy: string): Promise<ThemeVersionRecord>;

  // Resellers & API Keys
  getResellerByUserId(userId: string): Promise<ResellerAccountRecord | null>;
  getResellerById(id: string): Promise<ResellerAccountRecord | null>;
  listResellers(): Promise<ResellerAccountRecord[]>;
  createResellerApplication(userId: string, businessName: string): Promise<ResellerAccountRecord>;
  updateReseller(id: string, patch: UpdateResellerParams): Promise<ResellerAccountRecord>;

  createResellerApiKey(params: CreateApiKeyParams): Promise<ResellerApiKeyRecord>;
  listResellerApiKeys(userId: string): Promise<ResellerApiKeyRecord[]>;
  getApiKeyByHash(keyHash: string): Promise<ResellerApiKeySecretRecord | null>;
  touchApiKey(id: string): Promise<void>;
  revokeResellerApiKey(id: string, userId: string): Promise<boolean>;

  // Security Notifications
  createSecurityNotification(params: {
    userId: string;
    severity: SecuritySeverity;
    title: string;
    message: string;
    sentBy: string | null;
  }): Promise<SecurityNotificationRecord>;
  listSecurityNotifications(userId: string, limit?: number): Promise<SecurityNotificationRecord[]>;

  // Admin Coupon CRUD
  listCoupons(): Promise<CouponRecord[]>;
  createCoupon(params: CreateCouponParams): Promise<CouponRecord>;
  setCouponActive(couponId: string, isActive: boolean): Promise<CouponRecord>;
}

export class MemoryEnterpriseRepository implements EnterpriseRepository {
  private readonly themeVersions: ThemeVersionRecord[] = [];
  private readonly resellers = new Map<string, ResellerAccountRecord>();
  private readonly apiKeys = new Map<string, ResellerApiKeySecretRecord>();
  private readonly notifications: SecurityNotificationRecord[] = [];
  private readonly coupons = new Map<string, CouponRecord>();
  private nextThemeVersion = 1;

  constructor(seedDefaults = true) {
    if (seedDefaults) {
      const now = new Date().toISOString();
      this.themeVersions.push({
        id: 'thm_v1_default',
        name: 'Obsidian Vault (Default)',
        versionNumber: this.nextThemeVersion++,
        status: 'PUBLISHED',
        config: structuredClone(DEFAULT_THEME_CONFIG),
        customCss: '',
        customHtml: '',
        customJs: '',
        createdBy: 'system',
        publishedBy: 'system',
        createdAt: now,
        publishedAt: now,
      });
      this.coupons.set('cpn_welcome10', {
        id: 'cpn_welcome10',
        code: 'WELCOME10',
        discountType: 'PERCENT_BPS',
        discountValue: 1000,
        minOrderCents: 1000,
        maxUses: 1000,
        usedCount: 0,
        expiresAt: null,
        isActive: true,
      });
      this.coupons.set('cpn_save5usd', {
        id: 'cpn_save5usd',
        code: 'SAVE5',
        discountType: 'FIXED_CENTS',
        discountValue: 500,
        minOrderCents: 2500,
        maxUses: 500,
        usedCount: 0,
        expiresAt: null,
        isActive: true,
      });
    }
  }

  async listThemeVersions(): Promise<ThemeVersionRecord[]> {
    return [...this.themeVersions]
      .sort((a, b) => b.versionNumber - a.versionNumber)
      .map((v) => structuredClone(v));
  }

  async getPublishedTheme(): Promise<ThemeVersionRecord | null> {
    const pub = this.themeVersions.find((v) => v.status === 'PUBLISHED');
    return pub ? structuredClone(pub) : null;
  }

  async createThemeDraft(params: CreateThemeDraftParams): Promise<ThemeVersionRecord> {
    const record: ThemeVersionRecord = {
      id: generateId('thm'),
      name: params.name,
      versionNumber: this.nextThemeVersion++,
      status: 'DRAFT',
      config: structuredClone(params.config),
      customCss: params.customCss,
      customHtml: params.customHtml,
      customJs: params.customJs,
      createdBy: params.createdBy,
      publishedBy: null,
      createdAt: new Date().toISOString(),
      publishedAt: null,
    };
    this.themeVersions.unshift(record);
    return structuredClone(record);
  }

  async publishThemeVersion(versionId: string, publishedBy: string): Promise<ThemeVersionRecord> {
    const target = this.themeVersions.find((v) => v.id === versionId);
    if (!target) throw notFound('Theme version not found');
    const now = new Date().toISOString();
    for (const v of this.themeVersions) {
      if (v.status === 'PUBLISHED') v.status = 'ARCHIVED';
    }
    target.status = 'PUBLISHED';
    target.publishedBy = publishedBy;
    target.publishedAt = now;
    return structuredClone(target);
  }

  async getResellerByUserId(userId: string): Promise<ResellerAccountRecord | null> {
    for (const r of this.resellers.values()) {
      if (r.userId === userId) return { ...r };
    }
    return null;
  }

  async getResellerById(id: string): Promise<ResellerAccountRecord | null> {
    const r = this.resellers.get(id);
    return r ? { ...r } : null;
  }

  async listResellers(): Promise<ResellerAccountRecord[]> {
    return [...this.resellers.values()]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((r) => ({ ...r }));
  }

  async createResellerApplication(userId: string, businessName: string): Promise<ResellerAccountRecord> {
    const existing = await this.getResellerByUserId(userId);
    if (existing) throw conflict('A reseller application already exists for this account');
    const now = new Date().toISOString();
    const record: ResellerAccountRecord = {
      id: generateId('rsl'),
      userId,
      businessName,
      status: 'PENDING',
      tier: 'STANDARD',
      discountBps: 500,
      commissionBps: 300,
      approvedBy: null,
      approvedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.resellers.set(record.id, record);
    return { ...record };
  }

  async updateReseller(id: string, patch: UpdateResellerParams): Promise<ResellerAccountRecord> {
    const target = this.resellers.get(id);
    if (!target) throw notFound('Reseller account not found');
    const now = new Date().toISOString();
    if (patch.status) target.status = patch.status;
    if (patch.tier) target.tier = patch.tier;
    if (patch.discountBps !== undefined) target.discountBps = Math.max(0, Math.min(4000, patch.discountBps));
    if (patch.commissionBps !== undefined) target.commissionBps = Math.max(0, Math.min(2500, patch.commissionBps));
    if (patch.status === 'APPROVED' && !target.approvedAt) {
      target.approvedBy = patch.approvedBy ?? null;
      target.approvedAt = now;
    }
    target.updatedAt = now;
    return { ...target };
  }

  async createResellerApiKey(params: CreateApiKeyParams): Promise<ResellerApiKeyRecord> {
    const record: ResellerApiKeySecretRecord = {
      id: generateId('rak'),
      resellerId: params.resellerId,
      userId: params.userId,
      label: params.label,
      keyPrefix: params.keyPrefix,
      keyHash: params.keyHash,
      scopes: [...params.scopes],
      lastUsedAt: null,
      revokedAt: null,
      createdAt: new Date().toISOString(),
    };
    this.apiKeys.set(record.id, record);
    const { keyHash: _omit, ...safe } = record;
    return safe;
  }

  async listResellerApiKeys(userId: string): Promise<ResellerApiKeyRecord[]> {
    return [...this.apiKeys.values()]
      .filter((k) => k.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(({ keyHash: _omit, ...safe }) => ({ ...safe, scopes: [...safe.scopes] }));
  }

  async getApiKeyByHash(keyHash: string): Promise<ResellerApiKeySecretRecord | null> {
    for (const k of this.apiKeys.values()) {
      if (k.keyHash === keyHash && !k.revokedAt) {
        return { ...k, scopes: [...k.scopes] };
      }
    }
    return null;
  }

  async touchApiKey(id: string): Promise<void> {
    const k = this.apiKeys.get(id);
    if (k) k.lastUsedAt = new Date().toISOString();
  }

  async revokeResellerApiKey(id: string, userId: string): Promise<boolean> {
    const k = this.apiKeys.get(id);
    if (!k || k.userId !== userId || k.revokedAt) return false;
    k.revokedAt = new Date().toISOString();
    return true;
  }

  async createSecurityNotification(params: {
    userId: string;
    severity: SecuritySeverity;
    title: string;
    message: string;
    sentBy: string | null;
  }): Promise<SecurityNotificationRecord> {
    const record: SecurityNotificationRecord = {
      id: generateId('snt'),
      userId: params.userId,
      severity: params.severity,
      title: params.title,
      message: params.message,
      sentBy: params.sentBy,
      readAt: null,
      createdAt: new Date().toISOString(),
    };
    this.notifications.unshift(record);
    return { ...record };
  }

  async listSecurityNotifications(userId: string, limit = 30): Promise<SecurityNotificationRecord[]> {
    return this.notifications
      .filter((n) => n.userId === userId)
      .slice(0, Math.max(1, Math.min(100, limit)))
      .map((n) => ({ ...n }));
  }

  async listCoupons(): Promise<CouponRecord[]> {
    return [...this.coupons.values()].map((c) => ({ ...c }));
  }

  async createCoupon(params: CreateCouponParams): Promise<CouponRecord> {
    for (const c of this.coupons.values()) {
      if (c.code.toUpperCase() === params.code.toUpperCase()) {
        throw conflict(`Coupon code "${params.code}" already exists`);
      }
    }
    const record: CouponRecord = {
      id: generateId('cpn'),
      code: params.code.toUpperCase(),
      discountType: params.discountType,
      discountValue: params.discountValue,
      minOrderCents: params.minOrderCents,
      maxUses: params.maxUses,
      usedCount: 0,
      expiresAt: null,
      isActive: true,
    };
    this.coupons.set(record.id, record);
    return { ...record };
  }

  async setCouponActive(couponId: string, isActive: boolean): Promise<CouponRecord> {
    const c = this.coupons.get(couponId);
    if (!c) throw notFound('Coupon not found');
    c.isActive = isActive;
    return { ...c };
  }
}

export class D1EnterpriseRepository implements EnterpriseRepository {
  constructor(private readonly db: D1DatabaseLike) {}

  private mapTheme(row: Record<string, unknown>): ThemeVersionRecord {
    return {
      id: String(row.id),
      name: String(row.name),
      versionNumber: Number(row.version_number),
      status: String(row.status) as ThemeVersionRecord['status'],
      config: JSON.parse(String(row.config_json)) as ThemeConfig,
      customCss: String(row.custom_css ?? ''),
      customHtml: String(row.custom_html ?? ''),
      customJs: String(row.custom_js ?? ''),
      createdBy: String(row.created_by),
      publishedBy: row.published_by ? String(row.published_by) : null,
      createdAt: String(row.created_at),
      publishedAt: row.published_at ? String(row.published_at) : null,
    };
  }

  private mapReseller(row: Record<string, unknown>): ResellerAccountRecord {
    return {
      id: String(row.id),
      userId: String(row.user_id),
      businessName: String(row.business_name),
      status: String(row.status) as ResellerStatus,
      tier: String(row.tier) as ResellerTier,
      discountBps: Number(row.discount_bps),
      commissionBps: Number(row.commission_bps),
      approvedBy: row.approved_by ? String(row.approved_by) : null,
      approvedAt: row.approved_at ? String(row.approved_at) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  async listThemeVersions(): Promise<ThemeVersionRecord[]> {
    const res = await this.db
      .prepare(`SELECT * FROM builder_theme_versions ORDER BY version_number DESC LIMIT 50`)
      .all<Record<string, unknown>>();
    return res.results.map((r) => this.mapTheme(r));
  }

  async getPublishedTheme(): Promise<ThemeVersionRecord | null> {
    const row = await this.db
      .prepare(`SELECT * FROM builder_theme_versions WHERE status = 'PUBLISHED' ORDER BY version_number DESC LIMIT 1`)
      .first<Record<string, unknown>>();
    return row ? this.mapTheme(row) : null;
  }

  async createThemeDraft(params: CreateThemeDraftParams): Promise<ThemeVersionRecord> {
    const id = generateId('thm');
    const now = new Date().toISOString();
    const maxRow = await this.db
      .prepare(`SELECT COALESCE(MAX(version_number), 0) AS max_ver FROM builder_theme_versions`)
      .first<{ max_ver: number }>();
    const nextVer = Number(maxRow?.max_ver ?? 0) + 1;
    await this.db
      .prepare(
        `INSERT INTO builder_theme_versions (id, name, version_number, status, config_json, custom_css, custom_html, custom_js, created_by, created_at)
         VALUES (?1, ?2, ?3, 'DRAFT', ?4, ?5, ?6, ?7, ?8, ?9)`,
      )
      .bind(
        id,
        params.name,
        nextVer,
        JSON.stringify(params.config),
        params.customCss,
        params.customHtml,
        params.customJs,
        params.createdBy,
        now,
      )
      .run();
    return {
      id,
      name: params.name,
      versionNumber: nextVer,
      status: 'DRAFT',
      config: params.config,
      customCss: params.customCss,
      customHtml: params.customHtml,
      customJs: params.customJs,
      createdBy: params.createdBy,
      publishedBy: null,
      createdAt: now,
      publishedAt: null,
    };
  }

  async publishThemeVersion(versionId: string, publishedBy: string): Promise<ThemeVersionRecord> {
    const existing = await this.db
      .prepare(`SELECT * FROM builder_theme_versions WHERE id = ?1`)
      .bind(versionId)
      .first<Record<string, unknown>>();
    if (!existing) throw notFound('Theme version not found');
    const now = new Date().toISOString();
    await this.db.batch([
      this.db.prepare(`UPDATE builder_theme_versions SET status = 'ARCHIVED' WHERE status = 'PUBLISHED'`),
      this.db
        .prepare(`UPDATE builder_theme_versions SET status = 'PUBLISHED', published_by = ?1, published_at = ?2 WHERE id = ?3`)
        .bind(publishedBy, now, versionId),
    ]);
    const updated = await this.db
      .prepare(`SELECT * FROM builder_theme_versions WHERE id = ?1`)
      .bind(versionId)
      .first<Record<string, unknown>>();
    return this.mapTheme(updated!);
  }

  async getResellerByUserId(userId: string): Promise<ResellerAccountRecord | null> {
    const row = await this.db
      .prepare(`SELECT * FROM reseller_accounts WHERE user_id = ?1`)
      .bind(userId)
      .first<Record<string, unknown>>();
    return row ? this.mapReseller(row) : null;
  }

  async getResellerById(id: string): Promise<ResellerAccountRecord | null> {
    const row = await this.db
      .prepare(`SELECT * FROM reseller_accounts WHERE id = ?1`)
      .bind(id)
      .first<Record<string, unknown>>();
    return row ? this.mapReseller(row) : null;
  }

  async listResellers(): Promise<ResellerAccountRecord[]> {
    const res = await this.db
      .prepare(`SELECT * FROM reseller_accounts ORDER BY created_at DESC LIMIT 200`)
      .all<Record<string, unknown>>();
    return res.results.map((r) => this.mapReseller(r));
  }

  async createResellerApplication(userId: string, businessName: string): Promise<ResellerAccountRecord> {
    const existing = await this.getResellerByUserId(userId);
    if (existing) throw conflict('A reseller application already exists for this account');
    const id = generateId('rsl');
    const now = new Date().toISOString();
    await this.db
      .prepare(
        `INSERT INTO reseller_accounts (id, user_id, business_name, status, tier, discount_bps, commission_bps, created_at, updated_at)
         VALUES (?1, ?2, ?3, 'PENDING', 'STANDARD', 500, 300, ?4, ?4)`,
      )
      .bind(id, userId, businessName, now)
      .run();
    return (await this.getResellerById(id))!;
  }

  async updateReseller(id: string, patch: UpdateResellerParams): Promise<ResellerAccountRecord> {
    const current = await this.getResellerById(id);
    if (!current) throw notFound('Reseller account not found');
    const now = new Date().toISOString();
    const status = patch.status ?? current.status;
    const tier = patch.tier ?? current.tier;
    const discountBps = patch.discountBps !== undefined ? Math.max(0, Math.min(4000, patch.discountBps)) : current.discountBps;
    const commissionBps = patch.commissionBps !== undefined ? Math.max(0, Math.min(2500, patch.commissionBps)) : current.commissionBps;
    const approvedBy = status === 'APPROVED' && !current.approvedAt ? (patch.approvedBy ?? null) : current.approvedBy;
    const approvedAt = status === 'APPROVED' && !current.approvedAt ? now : current.approvedAt;
    await this.db
      .prepare(
        `UPDATE reseller_accounts
         SET status = ?1, tier = ?2, discount_bps = ?3, commission_bps = ?4, approved_by = ?5, approved_at = ?6, updated_at = ?7
         WHERE id = ?8`,
      )
      .bind(status, tier, discountBps, commissionBps, approvedBy, approvedAt, now, id)
      .run();
    return (await this.getResellerById(id))!;
  }

  async createResellerApiKey(params: CreateApiKeyParams): Promise<ResellerApiKeyRecord> {
    const id = generateId('rak');
    const now = new Date().toISOString();
    await this.db
      .prepare(
        `INSERT INTO reseller_account_api_keys (id, reseller_id, user_id, label, key_prefix, key_hash, scopes_json, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`,
      )
      .bind(id, params.resellerId, params.userId, params.label, params.keyPrefix, params.keyHash, JSON.stringify(params.scopes), now)
      .run();
    return {
      id,
      resellerId: params.resellerId,
      userId: params.userId,
      label: params.label,
      keyPrefix: params.keyPrefix,
      scopes: params.scopes,
      lastUsedAt: null,
      revokedAt: null,
      createdAt: now,
    };
  }

  async listResellerApiKeys(userId: string): Promise<ResellerApiKeyRecord[]> {
    const res = await this.db
      .prepare(`SELECT id, reseller_id, user_id, label, key_prefix, scopes_json, last_used_at, revoked_at, created_at FROM reseller_account_api_keys WHERE user_id = ?1 ORDER BY created_at DESC`)
      .bind(userId)
      .all<Record<string, unknown>>();
    return res.results.map((r) => ({
      id: String(r.id),
      resellerId: String(r.reseller_id),
      userId: String(r.user_id),
      label: String(r.label),
      keyPrefix: String(r.key_prefix),
      scopes: JSON.parse(String(r.scopes_json)) as string[],
      lastUsedAt: r.last_used_at ? String(r.last_used_at) : null,
      revokedAt: r.revoked_at ? String(r.revoked_at) : null,
      createdAt: String(r.created_at),
    }));
  }

  async getApiKeyByHash(keyHash: string): Promise<ResellerApiKeySecretRecord | null> {
    const r = await this.db
      .prepare(`SELECT * FROM reseller_account_api_keys WHERE key_hash = ?1 AND revoked_at IS NULL`)
      .bind(keyHash)
      .first<Record<string, unknown>>();
    if (!r) return null;
    return {
      id: String(r.id),
      resellerId: String(r.reseller_id),
      userId: String(r.user_id),
      label: String(r.label),
      keyPrefix: String(r.key_prefix),
      keyHash: String(r.key_hash),
      scopes: JSON.parse(String(r.scopes_json)) as string[],
      lastUsedAt: r.last_used_at ? String(r.last_used_at) : null,
      revokedAt: null,
      createdAt: String(r.created_at),
    };
  }

  async touchApiKey(id: string): Promise<void> {
    await this.db
      .prepare(`UPDATE reseller_account_api_keys SET last_used_at = ?1 WHERE id = ?2`)
      .bind(new Date().toISOString(), id)
      .run();
  }

  async revokeResellerApiKey(id: string, userId: string): Promise<boolean> {
    const res = await this.db
      .prepare(`UPDATE reseller_account_api_keys SET revoked_at = ?1 WHERE id = ?2 AND user_id = ?3 AND revoked_at IS NULL`)
      .bind(new Date().toISOString(), id, userId)
      .run();
    return (res.meta.changes ?? 0) > 0;
  }

  async createSecurityNotification(params: {
    userId: string;
    severity: SecuritySeverity;
    title: string;
    message: string;
    sentBy: string | null;
  }): Promise<SecurityNotificationRecord> {
    const id = generateId('snt');
    const now = new Date().toISOString();
    await this.db
      .prepare(
        `INSERT INTO security_notifications (id, user_id, severity, title, message, sent_by, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`,
      )
      .bind(id, params.userId, params.severity, params.title, params.message, params.sentBy, now)
      .run();
    return { id, ...params, readAt: null, createdAt: now };
  }

  async listSecurityNotifications(userId: string, limit = 30): Promise<SecurityNotificationRecord[]> {
    const res = await this.db
      .prepare(`SELECT * FROM security_notifications WHERE user_id = ?1 ORDER BY created_at DESC LIMIT ?2`)
      .bind(userId, Math.max(1, Math.min(100, limit)))
      .all<Record<string, unknown>>();
    return res.results.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      severity: String(r.severity) as SecuritySeverity,
      title: String(r.title),
      message: String(r.message),
      sentBy: r.sent_by ? String(r.sent_by) : null,
      readAt: r.read_at ? String(r.read_at) : null,
      createdAt: String(r.created_at),
    }));
  }

  async listCoupons(): Promise<CouponRecord[]> {
    const res = await this.db
      .prepare(`SELECT * FROM coupons ORDER BY code ASC LIMIT 200`)
      .all<Record<string, unknown>>();
    return res.results.map((r) => ({
      id: String(r.id),
      code: String(r.code),
      discountType: String(r.discount_type) as 'PERCENT_BPS' | 'FIXED_CENTS',
      discountValue: Number(r.discount_value),
      minOrderCents: Number(r.min_order_cents),
      maxUses: r.max_uses === null || r.max_uses === undefined ? null : Number(r.max_uses),
      usedCount: Number(r.used_count),
      expiresAt: r.expires_at ? String(r.expires_at) : null,
      isActive: Boolean(r.is_active),
    }));
  }

  async createCoupon(params: CreateCouponParams): Promise<CouponRecord> {
    const id = generateId('cpn');
    await this.db
      .prepare(
        `INSERT INTO coupons (id, code, discount_type, discount_value, min_order_cents, max_uses, used_count, is_active)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0, 1)`,
      )
      .bind(id, params.code.toUpperCase(), params.discountType, params.discountValue, params.minOrderCents, params.maxUses)
      .run();
    return {
      id,
      code: params.code.toUpperCase(),
      discountType: params.discountType,
      discountValue: params.discountValue,
      minOrderCents: params.minOrderCents,
      maxUses: params.maxUses,
      usedCount: 0,
      expiresAt: null,
      isActive: true,
    };
  }

  async setCouponActive(couponId: string, isActive: boolean): Promise<CouponRecord> {
    await this.db
      .prepare(`UPDATE coupons SET is_active = ?1 WHERE id = ?2`)
      .bind(isActive ? 1 : 0, couponId)
      .run();
    const r = await this.db
      .prepare(`SELECT * FROM coupons WHERE id = ?1`)
      .bind(couponId)
      .first<Record<string, unknown>>();
    if (!r) throw notFound('Coupon not found');
    return {
      id: String(r.id),
      code: String(r.code),
      discountType: String(r.discount_type) as 'PERCENT_BPS' | 'FIXED_CENTS',
      discountValue: Number(r.discount_value),
      minOrderCents: Number(r.min_order_cents),
      maxUses: r.max_uses === null || r.max_uses === undefined ? null : Number(r.max_uses),
      usedCount: Number(r.used_count),
      expiresAt: r.expires_at ? String(r.expires_at) : null,
      isActive: Boolean(r.is_active),
    };
  }
}
