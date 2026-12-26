/**
 * Runtime-portable repository interface decoupling business logic from
 * Cloudflare D1 (production) and the in-memory transactional adapter (local dev/tests).
 */

import type {
  AuditLogInput,
  AuditLogRecord,
  CategoryRecord,
  CodeImportBatchRecord,
  CodeStatus,
  CreateProductInput,
  DigitalCodeMetadataRecord,
  DigitalCodeRecord,
  EncryptedCodePayload,
  ProductInventoryOverview,
  ProductRecord,
  SystemSettingRecord,
  UpdateProductInput,
} from '../types';

export interface ListProductsFilter {
  categorySlug?: string;
  region?: string;
  search?: string;
  featured?: boolean;
  flashSale?: boolean;
  limit: number;
  offset: number;
}

export interface ImportCodesParams {
  productId: string;
  importedBy: string;
  source: 'MANUAL' | 'CSV';
  items: Array<{
    encrypted: EncryptedCodePayload;
    fingerprint: string;
  }>;
}

export interface ImportCodesResult {
  batchId: string;
  totalRows: number;
  insertedCount: number;
  duplicateCount: number;
  stockAvailable: number;
}

export interface ReserveCodesResult {
  orderId: string;
  productId: string;
  reservedCodeIds: string[];
  reservedUntil: string;
  remainingStock: number;
}

export interface InventorySummary {
  productId: string;
  available: number;
  reserved: number;
  sold: number;
  revoked: number;
}

export interface MarketplaceRepository {
  listCategories(): Promise<CategoryRecord[]>;
  getCategoryById(id: string): Promise<CategoryRecord | null>;
  listProducts(filter: ListProductsFilter): Promise<{ items: ProductRecord[]; total: number }>;
  getProductBySlug(slug: string): Promise<ProductRecord | null>;
  getProductById(id: string): Promise<ProductRecord | null>;
  createProduct(input: CreateProductInput): Promise<ProductRecord>;
  updateProduct(productId: string, input: UpdateProductInput): Promise<ProductRecord>;
  importDigitalCodes(params: ImportCodesParams): Promise<ImportCodesResult>;
  listImportBatches(productId?: string, limit?: number): Promise<CodeImportBatchRecord[]>;
  listInventoryOverview(): Promise<ProductInventoryOverview[]>;
  listCodeMetadata(
    productId: string,
    options?: { status?: CodeStatus; limit?: number; offset?: number },
  ): Promise<{ items: DigitalCodeMetadataRecord[]; total: number }>;
  revokeDigitalCode(codeId: string): Promise<DigitalCodeMetadataRecord>;
  releaseCodeReservation(codeId: string): Promise<DigitalCodeMetadataRecord>;
  reserveDigitalCodes(
    orderId: string,
    productId: string,
    quantity: number,
    ttlSeconds: number,
  ): Promise<ReserveCodesResult>;
  releaseExpiredReservations(nowIso: string): Promise<number>;
  getInventorySummary(productId: string): Promise<InventorySummary>;
  getCodeRecordById(codeId: string): Promise<DigitalCodeRecord | null>;
  appendAuditLog(entry: AuditLogInput): Promise<AuditLogRecord>;
  listAuditLogs(limit: number): Promise<AuditLogRecord[]>;
  getSystemSetting(key: string): Promise<SystemSettingRecord | null>;
  setSystemSetting(key: string, value: unknown, updatedBy: string): Promise<SystemSettingRecord>;
  countRoles(): Promise<number>;
}
