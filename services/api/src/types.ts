/**
 * Shared Cloudflare Workers, D1, KV, R2, Durable Object, and domain types
 * for the NovaKey Enterprise Marketplace centralized API.
 */

export type RoleName =
  | 'SUPER_ADMIN'
  | 'SECURITY_ADMIN'
  | 'PRODUCT_ADMIN'
  | 'ORDER_ADMIN'
  | 'FINANCE_ADMIN'
  | 'CUSTOMER_SUPPORT'
  | 'RESELLER'
  | 'CUSTOMER';

export type AccountStatus = 'ACTIVE' | 'SUSPENDED' | 'BANNED' | 'LOCKED';

export type CodeStatus = 'AVAILABLE' | 'RESERVED' | 'SOLD' | 'REVOKED';

export type OrderStatus =
  | 'PENDING_PAYMENT'
  | 'PAID'
  | 'FULFILLING'
  | 'DELIVERED'
  | 'FAILED_DELIVERY'
  | 'REFUNDED'
  | 'CANCELLED';

export type Surface = 'STORE' | 'ADMIN' | 'SECURITY' | 'API' | 'WEBHOOK';

export type Permission =
  | 'store:read'
  | 'customer:self'
  | 'orders:create'
  | 'orders:read_self'
  | 'orders:read_all'
  | 'orders:refund'
  | 'catalog:manage'
  | 'codes:import'
  | 'codes:read_metadata'
  | 'codes:revoke'
  | 'payments:reconcile'
  | 'wallet:adjust'
  | 'reseller:use_api'
  | 'reseller:manage'
  | 'support:manage'
  | 'security:read_users'
  | 'security:manage_accounts'
  | 'security:revoke_sessions'
  | 'security:retention'
  | 'builder:draft'
  | 'builder:publish'
  | 'builder:publish_custom_js'
  | 'staff:manage'
  | 'audit:read'
  | 'ai:security_audit';

/** Minimal Cloudflare D1 interface subset (compatible with @cloudflare/workers-types). */
export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[]; success: boolean }>;
  run(): Promise<{ success: boolean; meta: { changes?: number } }>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
  batch<T = Record<string, unknown>>(
    statements: D1PreparedStatementLike[],
  ): Promise<Array<{ results?: T[]; success: boolean; meta?: { changes?: number } }>>;
}

export interface KVNamespaceLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface R2BucketLike {
  get(key: string): Promise<{ body: ReadableStream | null; httpMetadata?: { contentType?: string } } | null>;
  put(key: string, value: ReadableStream | ArrayBuffer | string, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  delete(key: string): Promise<void>;
}

export interface DurableObjectStubLike {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export interface DurableObjectNamespaceLike {
  idFromName(name: string): unknown;
  get(id: unknown): DurableObjectStubLike;
}

export interface WorkerEnv {
  DB?: D1DatabaseLike;
  RATE_LIMIT_KV?: KVNamespaceLike;
  ASSETS_BUCKET?: R2BucketLike;
  INVENTORY_LOCK?: DurableObjectNamespaceLike;
  ENVIRONMENT?: string;
  API_VERSION?: string;
  ALLOWED_ORIGINS?: string;
  SANDBOX_PREVIEW_ORIGIN?: string;
  ACCESS_COOKIE_NAME?: string;
  AUTH_LOG_RETENTION_DAYS?: string;
  SESSION_SIGNING_SECRET?: string;
  CODE_ENCRYPTION_KEY?: string;
  CODE_HMAC_KEY?: string;
  PAYMENT_WEBHOOK_SECRET?: string;
  GEMINI_API_KEY?: string;
  ADMIN_BOOTSTRAP_PASSCODE?: string;
  APP_URL?: string;
  OAUTH_GOOGLE_CLIENT_ID?: string;
  OAUTH_GOOGLE_CLIENT_SECRET?: string;
  OAUTH_DISCORD_CLIENT_ID?: string;
  OAUTH_DISCORD_CLIENT_SECRET?: string;
  OAUTH_TIKTOK_CLIENT_ID?: string;
  OAUTH_TIKTOK_CLIENT_SECRET?: string;
  OAUTH_MICROSOFT_CLIENT_ID?: string;
  OAUTH_MICROSOFT_CLIENT_SECRET?: string;
}

export interface AuthContext {
  userId: string;
  email: string;
  roles: RoleName[];
  permissions: Set<Permission>;
  audience: 'STORE' | 'ADMIN' | 'SECURITY';
  sessionId: string;
  mfaVerified: boolean;
  stepUpUntil: string | null;
}

export interface CategoryRecord {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  icon: string | null;
  parentId: string | null;
  sortOrder: number;
  isActive: boolean;
}

export interface ProductRecord {
  id: string;
  sku: string;
  categoryId: string;
  slug: string;
  title: string;
  description: string;
  region: string;
  priceCents: number;
  discountCents: number;
  currency: string;
  stockAvailable: number;
  isFeatured: boolean;
  isTrending: boolean;
  isBestSeller: boolean;
  isFlashSale: boolean;
  flashEndsAt: string | null;
  imageUrls: string[];
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateProductInput {
  sku: string;
  categoryId: string;
  slug: string;
  title: string;
  description: string;
  region: string;
  priceCents: number;
  discountCents: number;
  currency: string;
  isFeatured?: boolean;
  isTrending?: boolean;
  isBestSeller?: boolean;
  isFlashSale?: boolean;
  flashEndsAt?: string | null;
  imageUrls?: string[];
}

export interface EncryptedCodePayload {
  ciphertext: string;
  iv: string;
  authTag: string;
  keyVersion: number;
}

export interface UpdateProductInput {
  title?: string;
  description?: string;
  region?: string;
  priceCents?: number;
  discountCents?: number;
  currency?: string;
  isFeatured?: boolean;
  isTrending?: boolean;
  isBestSeller?: boolean;
  isFlashSale?: boolean;
  flashEndsAt?: string | null;
  imageUrls?: string[];
  isActive?: boolean;
}

export interface CodeImportBatchRecord {
  id: string;
  productId: string;
  importedBy: string;
  source: 'MANUAL' | 'CSV';
  totalRows: number;
  insertedCount: number;
  duplicateCount: number;
  createdAt: string;
}

/**
 * Safe non-sensitive metadata projection for admin inventory inspection.
 * Deliberately excludes codeCiphertext, codeIv, codeAuthTag, and full HMAC fingerprint.
 */
export interface DigitalCodeMetadataRecord {
  id: string;
  productId: string;
  fingerprintSuffix: string;
  keyVersion: number;
  status: CodeStatus;
  reservedByOrderId: string | null;
  reservedUntil: string | null;
  soldToUserId: string | null;
  deliveredAt: string | null;
  importBatchId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProductInventoryOverview {
  product: ProductRecord;
  available: number;
  reserved: number;
  sold: number;
  revoked: number;
  total: number;
  lowStock: boolean;
}

export interface DigitalCodeRecord {
  id: string;
  productId: string;
  codeCiphertext: string;
  codeIv: string;
  codeAuthTag: string;
  keyVersion: number;
  codeFingerprint: string;
  status: CodeStatus;
  reservedByOrderId: string | null;
  reservedUntil: string | null;
  soldToUserId: string | null;
  deliveredAt: string | null;
  importBatchId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogInput {
  actorId: string | null;
  actorRole: string | null;
  surface: Surface;
  action: string;
  targetType: string;
  targetId?: string | null;
  stepUpVerified?: boolean;
  summary?: Record<string, unknown>;
  requestId?: string;
}

export interface AuditLogRecord {
  id: string;
  actorId: string | null;
  actorRole: string | null;
  surface: Surface;
  action: string;
  targetType: string;
  targetId: string | null;
  stepUpVerified: boolean;
  summary: Record<string, unknown>;
  requestId: string | null;
  createdAt: string;
}

export interface SystemSettingRecord {
  key: string;
  value: unknown;
  updatedBy: string | null;
  updatedAt: string;
}
