/**
 * Cloudflare D1 SQL implementation of MarketplaceRepository.
 * Uses strictly parameterized queries (.prepare().bind()) and db.batch()
 * for atomic inventory & audit operations.
 */

import { generateId } from '../crypto';
import { AppError, conflict, notFound } from '../errors';
import type {
  AuditLogInput,
  AuditLogRecord,
  CategoryRecord,
  CodeImportBatchRecord,
  CodeStatus,
  CreateProductInput,
  D1DatabaseLike,
  DigitalCodeMetadataRecord,
  DigitalCodeRecord,
  ProductInventoryOverview,
  ProductRecord,
  SystemSettingRecord,
  UpdateProductInput,
} from '../types';
import type {
  ImportCodesParams,
  ImportCodesResult,
  InventorySummary,
  ListProductsFilter,
  MarketplaceRepository,
  ReserveCodesResult,
} from './repository';

interface ProductRow {
  id: string;
  sku: string;
  category_id: string;
  slug: string;
  title: string;
  description: string;
  region: string;
  price_cents: number;
  discount_cents: number;
  currency: string;
  stock_available: number;
  is_featured: number;
  is_trending: number;
  is_best_seller: number;
  is_flash_sale: number;
  flash_ends_at: string | null;
  image_urls_json: string;
  is_active: number;
  created_at: string;
  updated_at: string;
}

function mapProductRow(row: ProductRow): ProductRecord {
  let imageUrls: string[] = [];
  try {
    const parsed: unknown = JSON.parse(row.image_urls_json);
    if (Array.isArray(parsed)) {
      imageUrls = parsed.filter((v): v is string => typeof v === 'string');
    }
  } catch {
    imageUrls = [];
  }

  return {
    id: row.id,
    sku: row.sku,
    categoryId: row.category_id,
    slug: row.slug,
    title: row.title,
    description: row.description,
    region: row.region,
    priceCents: row.price_cents,
    discountCents: row.discount_cents,
    currency: row.currency,
    stockAvailable: row.stock_available,
    isFeatured: row.is_featured === 1,
    isTrending: row.is_trending === 1,
    isBestSeller: row.is_best_seller === 1,
    isFlashSale: row.is_flash_sale === 1,
    flashEndsAt: row.flash_ends_at,
    imageUrls,
    isActive: row.is_active === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class D1MarketplaceRepository implements MarketplaceRepository {
  constructor(private readonly db: D1DatabaseLike) {}

  async listCategories(): Promise<CategoryRecord[]> {
    const { results } = await this.db
      .prepare(
        `SELECT id, slug, name, description, icon, parent_id, sort_order, is_active
         FROM categories
         WHERE is_active = 1
         ORDER BY sort_order ASC, name ASC`,
      )
      .all<{
        id: string;
        slug: string;
        name: string;
        description: string | null;
        icon: string | null;
        parent_id: string | null;
        sort_order: number;
        is_active: number;
      }>();

    return results.map((row) => ({
      id: row.id,
      slug: row.slug,
      name: row.name,
      description: row.description,
      icon: row.icon,
      parentId: row.parent_id,
      sortOrder: row.sort_order,
      isActive: row.is_active === 1,
    }));
  }

  async getCategoryById(id: string): Promise<CategoryRecord | null> {
    const row = await this.db
      .prepare(
        `SELECT id, slug, name, description, icon, parent_id, sort_order, is_active
         FROM categories
         WHERE id = ?1`,
      )
      .bind(id)
      .first<{
        id: string;
        slug: string;
        name: string;
        description: string | null;
        icon: string | null;
        parent_id: string | null;
        sort_order: number;
        is_active: number;
      }>();

    if (!row) return null;
    return {
      id: row.id,
      slug: row.slug,
      name: row.name,
      description: row.description,
      icon: row.icon,
      parentId: row.parent_id,
      sortOrder: row.sort_order,
      isActive: row.is_active === 1,
    };
  }

  async listProducts(filter: ListProductsFilter): Promise<{ items: ProductRecord[]; total: number }> {
    const conditions: string[] = ['p.is_active = 1'];
    const params: unknown[] = [];

    if (filter.categorySlug) {
      params.push(filter.categorySlug);
      conditions.push(`c.slug = ?${params.length}`);
    }
    if (filter.region) {
      params.push(filter.region.toUpperCase());
      conditions.push(`p.region = ?${params.length}`);
    }
    if (filter.featured) {
      conditions.push('p.is_featured = 1');
    }
    if (filter.flashSale) {
      conditions.push('p.is_flash_sale = 1');
    }
    if (filter.search) {
      const escaped = filter.search.replace(/[%_\\]/g, '\\$&');
      params.push(`%${escaped}%`);
      const idx = params.length;
      conditions.push(`(p.title LIKE ?${idx} ESCAPE '\\' OR p.sku LIKE ?${idx} ESCAPE '\\')`);
    }

    const whereClause = conditions.join(' AND ');

    const countRow = await this.db
      .prepare(
        `SELECT COUNT(*) AS total
         FROM products p
         INNER JOIN categories c ON c.id = p.category_id
         WHERE ${whereClause}`,
      )
      .bind(...params)
      .first<{ total: number }>();

    const limitParamIndex = params.length + 1;
    const offsetParamIndex = params.length + 2;

    const { results } = await this.db
      .prepare(
        `SELECT p.*
         FROM products p
         INNER JOIN categories c ON c.id = p.category_id
         WHERE ${whereClause}
         ORDER BY p.is_featured DESC, p.created_at DESC
         LIMIT ?${limitParamIndex} OFFSET ?${offsetParamIndex}`,
      )
      .bind(...params, filter.limit, filter.offset)
      .all<ProductRow>();

    return {
      items: results.map(mapProductRow),
      total: Number(countRow?.total ?? 0),
    };
  }

  async getProductBySlug(slug: string): Promise<ProductRecord | null> {
    const row = await this.db
      .prepare('SELECT * FROM products WHERE slug = ?1 AND is_active = 1')
      .bind(slug)
      .first<ProductRow>();
    return row ? mapProductRow(row) : null;
  }

  async getProductById(id: string): Promise<ProductRecord | null> {
    const row = await this.db
      .prepare('SELECT * FROM products WHERE id = ?1')
      .bind(id)
      .first<ProductRow>();
    return row ? mapProductRow(row) : null;
  }

  async createProduct(input: CreateProductInput): Promise<ProductRecord> {
    const category = await this.getCategoryById(input.categoryId);
    if (!category) {
      throw notFound(`Category not found: ${input.categoryId}`);
    }

    const id = generateId('prd');
    const now = new Date().toISOString();

    try {
      await this.db
        .prepare(
          `INSERT INTO products (
            id, sku, category_id, slug, title, description, region,
            price_cents, discount_cents, currency, stock_available,
            is_featured, is_trending, is_best_seller, is_flash_sale,
            flash_ends_at, image_urls_json, seo_meta_json, is_active, created_at, updated_at
          ) VALUES (
            ?1, ?2, ?3, ?4, ?5, ?6, ?7,
            ?8, ?9, ?10, 0,
            ?11, ?12, ?13, ?14,
            ?15, ?16, '{}', 1, ?17, ?17
          )`,
        )
        .bind(
          id,
          input.sku,
          input.categoryId,
          input.slug,
          input.title,
          input.description,
          input.region,
          input.priceCents,
          input.discountCents,
          input.currency,
          input.isFeatured ? 1 : 0,
          input.isTrending ? 1 : 0,
          input.isBestSeller ? 1 : 0,
          input.isFlashSale ? 1 : 0,
          input.flashEndsAt ?? null,
          JSON.stringify(input.imageUrls ?? []),
          now,
        )
        .run();
    } catch (error) {
      if (String(error).includes('UNIQUE constraint')) {
        throw conflict('A product with that SKU or slug already exists');
      }
      throw new AppError(500, 'INTERNAL_ERROR', 'Unable to create product', undefined, {
        cause: error,
      });
    }

    const created = await this.getProductById(id);
    if (!created) {
      throw new AppError(500, 'INTERNAL_ERROR', 'Failed to read created product');
    }
    return created;
  }

  async updateProduct(productId: string, input: UpdateProductInput): Promise<ProductRecord> {
    const existing = await this.getProductById(productId);
    if (!existing) {
      throw notFound(`Product not found: ${productId}`);
    }
    const nextPrice = input.priceCents ?? existing.priceCents;
    const nextDiscount = input.discountCents ?? existing.discountCents;
    if (nextDiscount > nextPrice) {
      throw new AppError(400, 'VALIDATION_ERROR', 'discountCents cannot exceed priceCents');
    }

    const now = new Date().toISOString();
    await this.db
      .prepare(
        `UPDATE products
         SET title = ?1, description = ?2, region = ?3, price_cents = ?4, discount_cents = ?5,
             currency = ?6, is_featured = ?7, is_trending = ?8, is_best_seller = ?9,
             is_flash_sale = ?10, flash_ends_at = ?11, image_urls_json = ?12,
             is_active = ?13, updated_at = ?14
         WHERE id = ?15`,
      )
      .bind(
        input.title ?? existing.title,
        input.description ?? existing.description,
        input.region ?? existing.region,
        nextPrice,
        nextDiscount,
        input.currency ?? existing.currency,
        (input.isFeatured ?? existing.isFeatured) ? 1 : 0,
        (input.isTrending ?? existing.isTrending) ? 1 : 0,
        (input.isBestSeller ?? existing.isBestSeller) ? 1 : 0,
        (input.isFlashSale ?? existing.isFlashSale) ? 1 : 0,
        input.flashEndsAt !== undefined ? input.flashEndsAt : existing.flashEndsAt,
        JSON.stringify(input.imageUrls ?? existing.imageUrls),
        (input.isActive ?? existing.isActive) ? 1 : 0,
        now,
        productId,
      )
      .run();

    const updated = await this.getProductById(productId);
    if (!updated) {
      throw new AppError(500, 'INTERNAL_ERROR', 'Failed to load updated product');
    }
    return updated;
  }

  async importDigitalCodes(params: ImportCodesParams): Promise<ImportCodesResult> {
    const product = await this.getProductById(params.productId);
    if (!product) {
      throw notFound(`Product not found: ${params.productId}`);
    }

    const batchId = generateId('batch');
    const now = new Date().toISOString();
    const seenInBatch = new Set<string>();
    const statements = [];

    // Placeholder batch insert updated after counts are computed
    statements.push(
      this.db
        .prepare(
          `INSERT INTO code_import_batches (
            id, product_id, imported_by, source, total_rows, inserted_count, duplicate_count, created_at
          ) VALUES (?1, ?2, ?3, ?4, ?5, 0, 0, ?6)`,
        )
        .bind(batchId, params.productId, params.importedBy, params.source, params.items.length, now),
    );

    const uniqueItems = [];
    for (const item of params.items) {
      if (seenInBatch.has(item.fingerprint)) {
        continue;
      }
      seenInBatch.add(item.fingerprint);
      uniqueItems.push(item);
      statements.push(
        this.db
          .prepare(
            `INSERT OR IGNORE INTO digital_codes (
              id, product_id, code_ciphertext, code_iv, code_auth_tag, key_version,
              code_fingerprint, status, import_batch_id, created_at, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'AVAILABLE', ?8, ?9, ?9)`,
          )
          .bind(
            generateId('code'),
            params.productId,
            item.encrypted.ciphertext,
            item.encrypted.iv,
            item.encrypted.authTag,
            item.encrypted.keyVersion,
            item.fingerprint,
            batchId,
            now,
          ),
      );
    }

    const batchResults = await this.db.batch(statements);
    let insertedCount = 0;
    for (let i = 1; i < batchResults.length; i += 1) {
      insertedCount += batchResults[i].meta?.changes ?? 0;
    }
    const duplicateCount = params.items.length - insertedCount;

    const countRow = await this.db
      .prepare(
        `SELECT COUNT(*) AS available
         FROM digital_codes
         WHERE product_id = ?1 AND status = 'AVAILABLE'`,
      )
      .bind(params.productId)
      .first<{ available: number }>();

    const stockAvailable = Number(countRow?.available ?? 0);

    await this.db.batch([
      this.db
        .prepare(
          `UPDATE code_import_batches
           SET inserted_count = ?1, duplicate_count = ?2
           WHERE id = ?3`,
        )
        .bind(insertedCount, duplicateCount, batchId),
      this.db
        .prepare(
          `UPDATE products
           SET stock_available = ?1, updated_at = ?2
           WHERE id = ?3`,
        )
        .bind(stockAvailable, now, params.productId),
    ]);

    return {
      batchId,
      totalRows: params.items.length,
      insertedCount,
      duplicateCount,
      stockAvailable,
    };
  }

  /**
   * Reserves digital codes atomically inside D1.
   * Note: In Cloudflare production, invoke through InventoryLockDO keyed by productId
   * so concurrent buyers are strictly serialized before hitting D1.
   */
  async reserveDigitalCodes(
    orderId: string,
    productId: string,
    quantity: number,
    ttlSeconds: number,
  ): Promise<ReserveCodesResult> {
    const product = await this.getProductById(productId);
    if (!product) {
      throw notFound(`Product not found: ${productId}`);
    }

    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    const reservedUntil = new Date(nowMs + ttlSeconds * 1000).toISOString();

    await this.releaseExpiredReservations(now);

    const { results: candidates } = await this.db
      .prepare(
        `SELECT id FROM digital_codes
         WHERE product_id = ?1 AND status = 'AVAILABLE'
         ORDER BY created_at ASC, id ASC
         LIMIT ?2`,
      )
      .bind(productId, quantity)
      .all<{ id: string }>();

    if (candidates.length < quantity) {
      throw new AppError(409, 'INSUFFICIENT_STOCK', 'Insufficient digital code inventory', {
        requested: quantity,
        available: candidates.length,
      });
    }

    const reservedCodeIds = candidates.map((c) => c.id);
    const updateStatements = reservedCodeIds.map((codeId) =>
      this.db
        .prepare(
          `UPDATE digital_codes
           SET status = 'RESERVED', reserved_by_order_id = ?1, reserved_until = ?2, updated_at = ?3
           WHERE id = ?4 AND status = 'AVAILABLE'`,
        )
        .bind(orderId, reservedUntil, now, codeId),
    );

    const results = await this.db.batch(updateStatements);
    const claimed = results.reduce((sum, r) => sum + (r.meta?.changes ?? 0), 0);

    if (claimed !== quantity) {
      // Roll back partial reservations inside this batch
      await this.db
        .prepare(
          `UPDATE digital_codes
           SET status = 'AVAILABLE', reserved_by_order_id = NULL, reserved_until = NULL, updated_at = ?1
           WHERE reserved_by_order_id = ?2 AND status = 'RESERVED'`,
        )
        .bind(now, orderId)
        .run();
      throw new AppError(409, 'INSUFFICIENT_STOCK', 'Concurrent reservation conflict; retry order');
    }

    const remainingRow = await this.db
      .prepare(
        `SELECT COUNT(*) AS available FROM digital_codes
         WHERE product_id = ?1 AND status = 'AVAILABLE'`,
      )
      .bind(productId)
      .first<{ available: number }>();

    const remainingStock = Number(remainingRow?.available ?? 0);
    await this.db
      .prepare('UPDATE products SET stock_available = ?1, updated_at = ?2 WHERE id = ?3')
      .bind(remainingStock, now, productId)
      .run();

    return {
      orderId,
      productId,
      reservedCodeIds,
      reservedUntil,
      remainingStock,
    };
  }

  async releaseExpiredReservations(nowIso: string): Promise<number> {
    const expired = await this.db
      .prepare(
        `UPDATE digital_codes
         SET status = 'AVAILABLE', reserved_by_order_id = NULL, reserved_until = NULL, updated_at = ?1
         WHERE status = 'RESERVED' AND reserved_until IS NOT NULL AND reserved_until <= ?1`,
      )
      .bind(nowIso)
      .run();

    return expired.meta.changes ?? 0;
  }

  async getInventorySummary(productId: string): Promise<InventorySummary> {
    const { results } = await this.db
      .prepare(
        `SELECT status, COUNT(*) AS cnt
         FROM digital_codes
         WHERE product_id = ?1
         GROUP BY status`,
      )
      .bind(productId)
      .all<{ status: string; cnt: number }>();

    const summary: InventorySummary = {
      productId,
      available: 0,
      reserved: 0,
      sold: 0,
      revoked: 0,
    };

    for (const row of results) {
      if (row.status === 'AVAILABLE') summary.available = Number(row.cnt);
      if (row.status === 'RESERVED') summary.reserved = Number(row.cnt);
      if (row.status === 'SOLD') summary.sold = Number(row.cnt);
      if (row.status === 'REVOKED') summary.revoked = Number(row.cnt);
    }

    return summary;
  }

  async listImportBatches(productId?: string, limit = 50): Promise<CodeImportBatchRecord[]> {
    const safeLimit = Math.max(1, Math.min(200, limit));
    const query = productId
      ? this.db
          .prepare(
            `SELECT id, product_id, imported_by, source, total_rows, inserted_count, duplicate_count, created_at
             FROM code_import_batches
             WHERE product_id = ?1
             ORDER BY created_at DESC
             LIMIT ?2`,
          )
          .bind(productId, safeLimit)
      : this.db
          .prepare(
            `SELECT id, product_id, imported_by, source, total_rows, inserted_count, duplicate_count, created_at
             FROM code_import_batches
             ORDER BY created_at DESC
             LIMIT ?1`,
          )
          .bind(safeLimit);

    const { results } = await query.all<{
      id: string;
      product_id: string;
      imported_by: string;
      source: 'MANUAL' | 'CSV';
      total_rows: number;
      inserted_count: number;
      duplicate_count: number;
      created_at: string;
    }>();

    return results.map((row) => ({
      id: row.id,
      productId: row.product_id,
      importedBy: row.imported_by,
      source: row.source,
      totalRows: Number(row.total_rows),
      insertedCount: Number(row.inserted_count),
      duplicateCount: Number(row.duplicate_count),
      createdAt: row.created_at,
    }));
  }

  async listInventoryOverview(): Promise<ProductInventoryOverview[]> {
    const { results: productRows } = await this.db
      .prepare('SELECT * FROM products ORDER BY title ASC')
      .all<ProductRow>();

    const { results: countRows } = await this.db
      .prepare(
        `SELECT product_id, status, COUNT(*) AS cnt
         FROM digital_codes
         GROUP BY product_id, status`,
      )
      .all<{ product_id: string; status: string; cnt: number }>();

    const bucketMap = new Map<string, { available: number; reserved: number; sold: number; revoked: number }>();
    for (const row of countRows) {
      const bucket = bucketMap.get(row.product_id) ?? { available: 0, reserved: 0, sold: 0, revoked: 0 };
      if (row.status === 'AVAILABLE') bucket.available = Number(row.cnt);
      if (row.status === 'RESERVED') bucket.reserved = Number(row.cnt);
      if (row.status === 'SOLD') bucket.sold = Number(row.cnt);
      if (row.status === 'REVOKED') bucket.revoked = Number(row.cnt);
      bucketMap.set(row.product_id, bucket);
    }

    return productRows
      .map((row) => {
        const product = mapProductRow(row);
        const counts = bucketMap.get(product.id) ?? { available: 0, reserved: 0, sold: 0, revoked: 0 };
        return {
          product,
          ...counts,
          total: counts.available + counts.reserved + counts.sold + counts.revoked,
          lowStock: counts.available <= 5,
        };
      })
      .sort((a, b) => a.available - b.available || a.product.title.localeCompare(b.product.title));
  }

  async listCodeMetadata(
    productId: string,
    options?: { status?: CodeStatus; limit?: number; offset?: number },
  ): Promise<{ items: DigitalCodeMetadataRecord[]; total: number }> {
    const product = await this.getProductById(productId);
    if (!product) {
      throw notFound(`Product not found: ${productId}`);
    }

    const limit = Math.max(1, Math.min(200, options?.limit ?? 50));
    const offset = Math.max(0, options?.offset ?? 0);
    const params: unknown[] = [productId];
    let whereClause = 'product_id = ?1';
    if (options?.status) {
      params.push(options.status);
      whereClause += ` AND status = ?${params.length}`;
    }

    const countRow = await this.db
      .prepare(`SELECT COUNT(*) AS total FROM digital_codes WHERE ${whereClause}`)
      .bind(...params)
      .first<{ total: number }>();

    const { results } = await this.db
      .prepare(
        `SELECT id, product_id, substr(code_fingerprint, -8) AS fp_suffix, key_version, status,
                reserved_by_order_id, reserved_until, sold_to_user_id, delivered_at,
                import_batch_id, created_at, updated_at
         FROM digital_codes
         WHERE ${whereClause}
         ORDER BY created_at DESC, id DESC
         LIMIT ?${params.length + 1} OFFSET ?${params.length + 2}`,
      )
      .bind(...params, limit, offset)
      .all<{
        id: string;
        product_id: string;
        fp_suffix: string;
        key_version: number;
        status: CodeStatus;
        reserved_by_order_id: string | null;
        reserved_until: string | null;
        sold_to_user_id: string | null;
        delivered_at: string | null;
        import_batch_id: string | null;
        created_at: string;
        updated_at: string;
      }>();

    return {
      items: results.map((row) => ({
        id: row.id,
        productId: row.product_id,
        fingerprintSuffix: row.fp_suffix,
        keyVersion: Number(row.key_version),
        status: row.status,
        reservedByOrderId: row.reserved_by_order_id,
        reservedUntil: row.reserved_until,
        soldToUserId: row.sold_to_user_id,
        deliveredAt: row.delivered_at,
        importBatchId: row.import_batch_id,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      })),
      total: Number(countRow?.total ?? 0),
    };
  }

  private async loadCodeMetadataById(codeId: string): Promise<DigitalCodeMetadataRecord | null> {
    const row = await this.db
      .prepare(
        `SELECT id, product_id, substr(code_fingerprint, -8) AS fp_suffix, key_version, status,
                reserved_by_order_id, reserved_until, sold_to_user_id, delivered_at,
                import_batch_id, created_at, updated_at
         FROM digital_codes
         WHERE id = ?1`,
      )
      .bind(codeId)
      .first<{
        id: string;
        product_id: string;
        fp_suffix: string;
        key_version: number;
        status: CodeStatus;
        reserved_by_order_id: string | null;
        reserved_until: string | null;
        sold_to_user_id: string | null;
        delivered_at: string | null;
        import_batch_id: string | null;
        created_at: string;
        updated_at: string;
      }>();

    if (!row) return null;
    return {
      id: row.id,
      productId: row.product_id,
      fingerprintSuffix: row.fp_suffix,
      keyVersion: Number(row.key_version),
      status: row.status,
      reservedByOrderId: row.reserved_by_order_id,
      reservedUntil: row.reserved_until,
      soldToUserId: row.sold_to_user_id,
      deliveredAt: row.delivered_at,
      importBatchId: row.import_batch_id,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  async revokeDigitalCode(codeId: string): Promise<DigitalCodeMetadataRecord> {
    const existing = await this.loadCodeMetadataById(codeId);
    if (!existing) {
      throw notFound(`Digital code not found: ${codeId}`);
    }
    if (existing.status === 'SOLD') {
      throw conflict('Sold digital codes cannot be revoked directly; handle via refund workflow');
    }
    if (existing.status === 'REVOKED') {
      return existing;
    }

    const now = new Date().toISOString();
    await this.db.batch([
      this.db
        .prepare(
          `UPDATE digital_codes
           SET status = 'REVOKED', reserved_by_order_id = NULL, reserved_until = NULL, updated_at = ?1
           WHERE id = ?2 AND status IN ('AVAILABLE', 'RESERVED')`,
        )
        .bind(now, codeId),
      this.db
        .prepare(
          `UPDATE products
           SET stock_available = (
             SELECT COUNT(*) FROM digital_codes WHERE product_id = ?1 AND status = 'AVAILABLE'
           ), updated_at = ?2
           WHERE id = ?1`,
        )
        .bind(existing.productId, now),
    ]);

    const updated = await this.loadCodeMetadataById(codeId);
    if (!updated) {
      throw new AppError(500, 'INTERNAL_ERROR', 'Failed to read revoked code metadata');
    }
    return updated;
  }

  async releaseCodeReservation(codeId: string): Promise<DigitalCodeMetadataRecord> {
    const existing = await this.loadCodeMetadataById(codeId);
    if (!existing) {
      throw notFound(`Digital code not found: ${codeId}`);
    }
    if (existing.status !== 'RESERVED') {
      throw conflict('Only reserved digital codes can be released');
    }

    const now = new Date().toISOString();
    await this.db.batch([
      this.db
        .prepare(
          `UPDATE digital_codes
           SET status = 'AVAILABLE', reserved_by_order_id = NULL, reserved_until = NULL, updated_at = ?1
           WHERE id = ?2 AND status = 'RESERVED'`,
        )
        .bind(now, codeId),
      this.db
        .prepare(
          `UPDATE products
           SET stock_available = (
             SELECT COUNT(*) FROM digital_codes WHERE product_id = ?1 AND status = 'AVAILABLE'
           ), updated_at = ?2
           WHERE id = ?1`,
        )
        .bind(existing.productId, now),
    ]);

    const updated = await this.loadCodeMetadataById(codeId);
    if (!updated) {
      throw new AppError(500, 'INTERNAL_ERROR', 'Failed to read released code metadata');
    }
    return updated;
  }

  async getCodeRecordById(codeId: string): Promise<DigitalCodeRecord | null> {
    const row = await this.db
      .prepare('SELECT * FROM digital_codes WHERE id = ?1')
      .bind(codeId)
      .first<{
        id: string;
        product_id: string;
        code_ciphertext: string;
        code_iv: string;
        code_auth_tag: string;
        key_version: number;
        code_fingerprint: string;
        status: DigitalCodeRecord['status'];
        reserved_by_order_id: string | null;
        reserved_until: string | null;
        sold_to_user_id: string | null;
        delivered_at: string | null;
        import_batch_id: string | null;
        created_at: string;
        updated_at: string;
      }>();

    if (!row) return null;
    return {
      id: row.id,
      productId: row.product_id,
      codeCiphertext: row.code_ciphertext,
      codeIv: row.code_iv,
      codeAuthTag: row.code_auth_tag,
      keyVersion: row.key_version,
      codeFingerprint: row.code_fingerprint,
      status: row.status,
      reservedByOrderId: row.reserved_by_order_id,
      reservedUntil: row.reserved_until,
      soldToUserId: row.sold_to_user_id,
      deliveredAt: row.delivered_at,
      importBatchId: row.import_batch_id,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  async appendAuditLog(entry: AuditLogInput): Promise<AuditLogRecord> {
    const id = generateId('aud');
    const now = new Date().toISOString();
    const summary = entry.summary ?? {};

    await this.db
      .prepare(
        `INSERT INTO audit_logs (
          id, actor_id, actor_role, surface, action, target_type,
          target_id, step_up_verified, summary_json, request_id, created_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)`,
      )
      .bind(
        id,
        entry.actorId,
        entry.actorRole,
        entry.surface,
        entry.action,
        entry.targetType,
        entry.targetId ?? null,
        entry.stepUpVerified ? 1 : 0,
        JSON.stringify(summary),
        entry.requestId ?? null,
        now,
      )
      .run();

    return {
      id,
      actorId: entry.actorId,
      actorRole: entry.actorRole,
      surface: entry.surface,
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetId ?? null,
      stepUpVerified: Boolean(entry.stepUpVerified),
      summary,
      requestId: entry.requestId ?? null,
      createdAt: now,
    };
  }

  async listAuditLogs(limit: number): Promise<AuditLogRecord[]> {
    const safeLimit = Math.max(1, Math.min(200, limit));
    const { results } = await this.db
      .prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT ?1')
      .bind(safeLimit)
      .all<{
        id: string;
        actor_id: string | null;
        actor_role: string | null;
        surface: AuditLogRecord['surface'];
        action: string;
        target_type: string;
        target_id: string | null;
        step_up_verified: number;
        summary_json: string | null;
        request_id: string | null;
        created_at: string;
      }>();

    return results.map((row) => {
      let summary: Record<string, unknown> = {};
      if (row.summary_json) {
        try {
          summary = JSON.parse(row.summary_json) as Record<string, unknown>;
        } catch {
          summary = {};
        }
      }
      return {
        id: row.id,
        actorId: row.actor_id,
        actorRole: row.actor_role,
        surface: row.surface,
        action: row.action,
        targetType: row.target_type,
        targetId: row.target_id,
        stepUpVerified: row.step_up_verified === 1,
        summary,
        requestId: row.request_id,
        createdAt: row.created_at,
      };
    });
  }

  async getSystemSetting(key: string): Promise<SystemSettingRecord | null> {
    const row = await this.db
      .prepare('SELECT key, value_json, updated_by, updated_at FROM system_settings WHERE key = ?1')
      .bind(key)
      .first<{ key: string; value_json: string; updated_by: string | null; updated_at: string }>();

    if (!row) return null;
    return {
      key: row.key,
      value: JSON.parse(row.value_json) as unknown,
      updatedBy: row.updated_by,
      updatedAt: row.updated_at,
    };
  }

  async setSystemSetting(
    key: string,
    value: unknown,
    updatedBy: string,
  ): Promise<SystemSettingRecord> {
    const now = new Date().toISOString();
    await this.db
      .prepare(
        `INSERT INTO system_settings (key, value_json, updated_by, updated_at)
         VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(key) DO UPDATE SET
           value_json = excluded.value_json,
           updated_by = excluded.updated_by,
           updated_at = excluded.updated_at`,
      )
      .bind(key, JSON.stringify(value), updatedBy, now)
      .run();

    return { key, value, updatedBy, updatedAt: now };
  }

  async countRoles(): Promise<number> {
    const row = await this.db.prepare('SELECT COUNT(*) AS cnt FROM roles').first<{ cnt: number }>();
    return Number(row?.cnt ?? 0);
  }
}
