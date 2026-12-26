/**
 * In-memory D1-equivalent repository used for local development (port 3000)
 * and deterministic unit testing. Enforces identical uniqueness constraints,
 * duplicate HMAC rejection, and serialized per-product code reservations.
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

const SEEDED_CATEGORIES: CategoryRecord[] = [
  { id: 'cat_steam_wallet', slug: 'steam-wallet', name: 'Steam Wallet', description: 'Instant Steam Wallet gift codes by region', icon: 'Wallet', parentId: null, sortOrder: 1, isActive: true },
  { id: 'cat_steam_keys', slug: 'steam-keys', name: 'Steam Keys', description: 'Official PC game activation keys for Steam', icon: 'Gamepad2', parentId: null, sortOrder: 2, isActive: true },
  { id: 'cat_xbox', slug: 'xbox-gift-cards', name: 'Xbox Gift Cards', description: 'Xbox Live, Game Pass, and Microsoft Store credit', icon: 'Tv', parentId: null, sortOrder: 3, isActive: true },
  { id: 'cat_playstation', slug: 'playstation-gift-cards', name: 'PlayStation Gift Cards', description: 'PSN Wallet top-ups and PlayStation Plus memberships', icon: 'Disc3', parentId: null, sortOrder: 4, isActive: true },
  { id: 'cat_nintendo', slug: 'nintendo-gift-cards', name: 'Nintendo Gift Cards', description: 'Nintendo eShop balances and Switch Online codes', icon: 'Sparkles', parentId: null, sortOrder: 5, isActive: true },
  { id: 'cat_google_play', slug: 'google-play', name: 'Google Play', description: 'Regional Google Play Store credit vouchers', icon: 'Smartphone', parentId: null, sortOrder: 6, isActive: true },
  { id: 'cat_apple', slug: 'apple-gift-cards', name: 'Apple Gift Cards', description: 'App Store, iTunes, and iCloud digital gift cards', icon: 'Apple', parentId: null, sortOrder: 7, isActive: true },
  { id: 'cat_mobile_topup', slug: 'mobile-top-ups', name: 'Mobile Top-ups', description: 'Direct game diamonds, UC, VP, and prepaid top-ups', icon: 'Zap', parentId: null, sortOrder: 8, isActive: true },
  { id: 'cat_software', slug: 'software-licenses', name: 'Software Licenses', description: 'Productivity, OS, antivirus, and developer keys', icon: 'KeyRound', parentId: null, sortOrder: 9, isActive: true },
  { id: 'cat_subscriptions', slug: 'subscriptions', name: 'Subscriptions', description: 'Streaming, cloud storage, and SaaS memberships', icon: 'Repeat', parentId: null, sortOrder: 10, isActive: true },
  { id: 'cat_other', slug: 'other-digital-products', name: 'Other Digital Products', description: 'Prepaid vouchers, creator tools, and digital bundles', icon: 'Package', parentId: null, sortOrder: 11, isActive: true },
];

export class MemoryMarketplaceRepository implements MarketplaceRepository {
  private readonly categories = new Map<string, CategoryRecord>();
  private readonly products = new Map<string, ProductRecord>();
  private readonly codes = new Map<string, DigitalCodeRecord>();
  private readonly importBatches: CodeImportBatchRecord[] = [];
  private readonly fingerprintIndex = new Set<string>();
  private readonly auditLogs: AuditLogRecord[] = [];
  private readonly settings = new Map<string, SystemSettingRecord>();
  private readonly productLocks = new Map<string, Promise<unknown>>();

  constructor(seedSampleProducts = true) {
    for (const category of SEEDED_CATEGORIES) {
      this.categories.set(category.id, { ...category });
    }

    if (seedSampleProducts) {
      const now = new Date().toISOString();
      const samples: ProductRecord[] = [
        {
          id: 'prd_steam_50_usd',
          sku: 'STM-WAL-50-US',
          categoryId: 'cat_steam_wallet',
          slug: 'steam-wallet-50-usd-global',
          title: 'Steam Wallet $50 Gift Card',
          description: 'Instant digital delivery Steam Wallet top-up code redeemable on eligible USD Steam accounts.',
          region: 'US',
          priceCents: 5000,
          discountCents: 250,
          currency: 'USD',
          stockAvailable: 0,
          isFeatured: true,
          isTrending: true,
          isBestSeller: true,
          isFlashSale: true,
          flashEndsAt: new Date(Date.now() + 86_400_000).toISOString(),
          imageUrls: ['/src/assets/images/prod_steam_wallet_1798220173803.jpg'],
          isActive: true,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'prd_psn_25_usd',
          sku: 'PSN-GC-25-US',
          categoryId: 'cat_playstation',
          slug: 'playstation-store-25-usd',
          title: 'PlayStation Store $25 Card',
          description: 'Official PSN Wallet code for console games, expansions, and PlayStation Plus memberships.',
          region: 'US',
          priceCents: 2500,
          discountCents: 100,
          currency: 'USD',
          stockAvailable: 0,
          isFeatured: true,
          isTrending: false,
          isBestSeller: true,
          isFlashSale: false,
          flashEndsAt: null,
          imageUrls: ['/src/assets/images/prod_xbox_pass_1798220411728.jpg'],
          isActive: true,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'prd_xbox_gp_3m',
          sku: 'XBX-GPU-3M-GL',
          categoryId: 'cat_xbox',
          slug: 'xbox-game-pass-ultimate-3-months',
          title: 'Xbox Game Pass Ultimate — 3 Months',
          description: 'Play hundreds of console, PC, and cloud titles with online multiplayer and day-one releases.',
          region: 'GLOBAL',
          priceCents: 4499,
          discountCents: 900,
          currency: 'USD',
          stockAvailable: 0,
          isFeatured: true,
          isTrending: true,
          isBestSeller: false,
          isFlashSale: true,
          flashEndsAt: new Date(Date.now() + 43_200_000).toISOString(),
          imageUrls: ['/src/assets/images/prod_console_pass_1798220174666.jpg'],
          isActive: true,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'prd_elden_deluxe_key',
          sku: 'STM-KEY-SGE-GL',
          categoryId: 'cat_steam_keys',
          slug: 'shadow-realm-edition-steam-key',
          title: 'Eclipse Protocol — Deluxe Edition',
          description: 'Global Steam activation key including the base PC edition, digital soundtrack, and season pass.',
          region: 'GLOBAL',
          priceCents: 5999,
          discountCents: 1500,
          currency: 'USD',
          stockAvailable: 0,
          isFeatured: true,
          isTrending: true,
          isBestSeller: true,
          isFlashSale: false,
          flashEndsAt: null,
          imageUrls: ['/src/assets/images/prod_pc_game_key_1798220172777.jpg'],
          isActive: true,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'prd_mobile_gems_3280',
          sku: 'MOB-TOP-3280-SG',
          categoryId: 'cat_mobile_topup',
          slug: 'mobile-arena-3280-credits-topup',
          title: 'Mobile Arena — 3,280 Credits Pack',
          description: 'Fast direct voucher top-up for mobile battle passes, seasonal cosmetics, and tournament bundles.',
          region: 'SEA',
          priceCents: 2999,
          discountCents: 300,
          currency: 'USD',
          stockAvailable: 0,
          isFeatured: false,
          isTrending: true,
          isBestSeller: true,
          isFlashSale: false,
          flashEndsAt: null,
          imageUrls: ['/src/assets/images/prod_mobile_topup_1798220175336.jpg'],
          isActive: true,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'prd_workstation_pro',
          sku: 'SFT-PRO-1Y-GL',
          categoryId: 'cat_software',
          slug: 'studio-workstation-pro-license',
          title: 'Workstation Pro — 1 Year License',
          description: 'Genuine multi-device activation license for security suite, cloud backup, and productivity tools.',
          region: 'GLOBAL',
          priceCents: 7900,
          discountCents: 1900,
          currency: 'USD',
          stockAvailable: 0,
          isFeatured: false,
          isTrending: false,
          isBestSeller: false,
          isFlashSale: false,
          flashEndsAt: null,
          imageUrls: ['/src/assets/images/prod_software_license_1798220173774.jpg'],
          isActive: true,
          createdAt: now,
          updatedAt: now,
        },
      ];
      for (const product of samples) {
        this.products.set(product.id, product);
      }
    }
  }

  private async withProductLock<T>(productId: string, fn: () => Promise<T>): Promise<T> {
    const previous = this.productLocks.get(productId) ?? Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    const chained = previous.then(() => next);
    this.productLocks.set(productId, chained);

    await previous;
    try {
      return await fn();
    } finally {
      release();
      if (this.productLocks.get(productId) === chained) {
        this.productLocks.delete(productId);
      }
    }
  }

  async listCategories(): Promise<CategoryRecord[]> {
    return Array.from(this.categories.values())
      .filter((c) => c.isActive)
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }

  async getCategoryById(id: string): Promise<CategoryRecord | null> {
    return this.categories.get(id) ?? null;
  }

  async listProducts(filter: ListProductsFilter): Promise<{ items: ProductRecord[]; total: number }> {
    const needle = filter.search?.toLowerCase() ?? '';
    const filtered = Array.from(this.products.values()).filter((p) => {
      if (!p.isActive) return false;
      if (filter.categorySlug) {
        const cat = this.categories.get(p.categoryId);
        if (!cat || cat.slug !== filter.categorySlug) return false;
      }
      if (filter.region && p.region !== filter.region.toUpperCase()) return false;
      if (filter.featured && !p.isFeatured) return false;
      if (filter.flashSale && !p.isFlashSale) return false;
      if (
        needle &&
        !p.title.toLowerCase().includes(needle) &&
        !p.sku.toLowerCase().includes(needle)
      ) {
        return false;
      }
      return true;
    });

    filtered.sort((a, b) => {
      if (a.isFeatured !== b.isFeatured) return a.isFeatured ? -1 : 1;
      return b.createdAt.localeCompare(a.createdAt);
    });

    return {
      items: filtered.slice(filter.offset, filter.offset + filter.limit).map((p) => ({ ...p })),
      total: filtered.length,
    };
  }

  async getProductBySlug(slug: string): Promise<ProductRecord | null> {
    for (const product of this.products.values()) {
      if (product.isActive && product.slug === slug) return { ...product };
    }
    return null;
  }

  async getProductById(id: string): Promise<ProductRecord | null> {
    const product = this.products.get(id);
    return product ? { ...product } : null;
  }

  async createProduct(input: CreateProductInput): Promise<ProductRecord> {
    if (!this.categories.has(input.categoryId)) {
      throw notFound(`Category not found: ${input.categoryId}`);
    }
    for (const existing of this.products.values()) {
      if (existing.sku === input.sku || existing.slug === input.slug) {
        throw conflict('A product with that SKU or slug already exists');
      }
    }

    const now = new Date().toISOString();
    const record: ProductRecord = {
      id: generateId('prd'),
      sku: input.sku,
      categoryId: input.categoryId,
      slug: input.slug,
      title: input.title,
      description: input.description,
      region: input.region,
      priceCents: input.priceCents,
      discountCents: input.discountCents,
      currency: input.currency,
      stockAvailable: 0,
      isFeatured: Boolean(input.isFeatured),
      isTrending: Boolean(input.isTrending),
      isBestSeller: Boolean(input.isBestSeller),
      isFlashSale: Boolean(input.isFlashSale),
      flashEndsAt: input.flashEndsAt ?? null,
      imageUrls: [...(input.imageUrls ?? [])],
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };
    this.products.set(record.id, record);
    return { ...record };
  }

  async importDigitalCodes(params: ImportCodesParams): Promise<ImportCodesResult> {
    return this.withProductLock(params.productId, async () => {
      const product = this.products.get(params.productId);
      if (!product) {
        throw notFound(`Product not found: ${params.productId}`);
      }

      const batchId = generateId('batch');
      const now = new Date().toISOString();
      let insertedCount = 0;

      for (const item of params.items) {
        const compositeKey = `${params.productId}:${item.fingerprint}`;
        if (this.fingerprintIndex.has(compositeKey)) {
          continue;
        }
        this.fingerprintIndex.add(compositeKey);
        const record: DigitalCodeRecord = {
          id: generateId('code'),
          productId: params.productId,
          codeCiphertext: item.encrypted.ciphertext,
          codeIv: item.encrypted.iv,
          codeAuthTag: item.encrypted.authTag,
          keyVersion: item.encrypted.keyVersion,
          codeFingerprint: item.fingerprint,
          status: 'AVAILABLE',
          reservedByOrderId: null,
          reservedUntil: null,
          soldToUserId: null,
          deliveredAt: null,
          importBatchId: batchId,
          createdAt: now,
          updatedAt: now,
        };
        this.codes.set(record.id, record);
        insertedCount += 1;
      }

      const stockAvailable = this.countByStatus(params.productId, 'AVAILABLE');
      product.stockAvailable = stockAvailable;
      product.updatedAt = now;

      const duplicateCount = params.items.length - insertedCount;
      this.importBatches.unshift({
        id: batchId,
        productId: params.productId,
        importedBy: params.importedBy,
        source: params.source,
        totalRows: params.items.length,
        insertedCount,
        duplicateCount,
        createdAt: now,
      });
      if (this.importBatches.length > 500) {
        this.importBatches.length = 500;
      }

      return {
        batchId,
        totalRows: params.items.length,
        insertedCount,
        duplicateCount,
        stockAvailable,
      };
    });
  }

  async updateProduct(productId: string, input: UpdateProductInput): Promise<ProductRecord> {
    const product = this.products.get(productId);
    if (!product) {
      throw notFound(`Product not found: ${productId}`);
    }
    const nextPrice = input.priceCents ?? product.priceCents;
    const nextDiscount = input.discountCents ?? product.discountCents;
    if (nextDiscount > nextPrice) {
      throw new AppError(400, 'VALIDATION_ERROR', 'discountCents cannot exceed priceCents');
    }

    if (input.title !== undefined) product.title = input.title;
    if (input.description !== undefined) product.description = input.description;
    if (input.region !== undefined) product.region = input.region;
    if (input.priceCents !== undefined) product.priceCents = input.priceCents;
    if (input.discountCents !== undefined) product.discountCents = input.discountCents;
    if (input.currency !== undefined) product.currency = input.currency;
    if (input.isFeatured !== undefined) product.isFeatured = input.isFeatured;
    if (input.isTrending !== undefined) product.isTrending = input.isTrending;
    if (input.isBestSeller !== undefined) product.isBestSeller = input.isBestSeller;
    if (input.isFlashSale !== undefined) product.isFlashSale = input.isFlashSale;
    if (input.flashEndsAt !== undefined) product.flashEndsAt = input.flashEndsAt;
    if (input.imageUrls !== undefined) product.imageUrls = [...input.imageUrls];
    if (input.isActive !== undefined) product.isActive = input.isActive;
    product.updatedAt = new Date().toISOString();

    return { ...product, imageUrls: [...product.imageUrls] };
  }

  async listImportBatches(productId?: string, limit = 50): Promise<CodeImportBatchRecord[]> {
    const safeLimit = Math.max(1, Math.min(200, limit));
    return this.importBatches
      .filter((b) => !productId || b.productId === productId)
      .slice(0, safeLimit)
      .map((b) => ({ ...b }));
  }

  async listInventoryOverview(): Promise<ProductInventoryOverview[]> {
    const items: ProductInventoryOverview[] = [];
    for (const product of this.products.values()) {
      const available = this.countByStatus(product.id, 'AVAILABLE');
      const reserved = this.countByStatus(product.id, 'RESERVED');
      const sold = this.countByStatus(product.id, 'SOLD');
      const revoked = this.countByStatus(product.id, 'REVOKED');
      items.push({
        product: { ...product, imageUrls: [...product.imageUrls] },
        available,
        reserved,
        sold,
        revoked,
        total: available + reserved + sold + revoked,
        lowStock: available <= 5,
      });
    }
    return items.sort((a, b) => a.available - b.available || a.product.title.localeCompare(b.product.title));
  }

  private toMetadata(record: DigitalCodeRecord): DigitalCodeMetadataRecord {
    return {
      id: record.id,
      productId: record.productId,
      fingerprintSuffix: record.codeFingerprint.slice(-8),
      keyVersion: record.keyVersion,
      status: record.status,
      reservedByOrderId: record.reservedByOrderId,
      reservedUntil: record.reservedUntil,
      soldToUserId: record.soldToUserId,
      deliveredAt: record.deliveredAt,
      importBatchId: record.importBatchId,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    };
  }

  async listCodeMetadata(
    productId: string,
    options?: { status?: CodeStatus; limit?: number; offset?: number },
  ): Promise<{ items: DigitalCodeMetadataRecord[]; total: number }> {
    const product = this.products.get(productId);
    if (!product) {
      throw notFound(`Product not found: ${productId}`);
    }
    const limit = Math.max(1, Math.min(200, options?.limit ?? 50));
    const offset = Math.max(0, options?.offset ?? 0);
    const matches = Array.from(this.codes.values())
      .filter((c) => c.productId === productId && (!options?.status || c.status === options.status))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));

    return {
      items: matches.slice(offset, offset + limit).map((c) => this.toMetadata(c)),
      total: matches.length,
    };
  }

  async revokeDigitalCode(codeId: string): Promise<DigitalCodeMetadataRecord> {
    const code = this.codes.get(codeId);
    if (!code) {
      throw notFound(`Digital code not found: ${codeId}`);
    }
    return this.withProductLock(code.productId, async () => {
      const current = this.codes.get(codeId);
      if (!current) {
        throw notFound(`Digital code not found: ${codeId}`);
      }
      if (current.status === 'SOLD') {
        throw conflict('Sold digital codes cannot be revoked directly; handle via refund workflow');
      }
      if (current.status === 'REVOKED') {
        return this.toMetadata(current);
      }
      const now = new Date().toISOString();
      current.status = 'REVOKED';
      current.reservedByOrderId = null;
      current.reservedUntil = null;
      current.updatedAt = now;

      const product = this.products.get(current.productId);
      if (product) {
        product.stockAvailable = this.countByStatus(current.productId, 'AVAILABLE');
        product.updatedAt = now;
      }
      return this.toMetadata(current);
    });
  }

  async releaseCodeReservation(codeId: string): Promise<DigitalCodeMetadataRecord> {
    const code = this.codes.get(codeId);
    if (!code) {
      throw notFound(`Digital code not found: ${codeId}`);
    }
    return this.withProductLock(code.productId, async () => {
      const current = this.codes.get(codeId);
      if (!current) {
        throw notFound(`Digital code not found: ${codeId}`);
      }
      if (current.status !== 'RESERVED') {
        throw conflict('Only reserved digital codes can be released');
      }
      const now = new Date().toISOString();
      current.status = 'AVAILABLE';
      current.reservedByOrderId = null;
      current.reservedUntil = null;
      current.updatedAt = now;

      const product = this.products.get(current.productId);
      if (product) {
        product.stockAvailable = this.countByStatus(current.productId, 'AVAILABLE');
        product.updatedAt = now;
      }
      return this.toMetadata(current);
    });
  }

  async reserveDigitalCodes(
    orderId: string,
    productId: string,
    quantity: number,
    ttlSeconds: number,
  ): Promise<ReserveCodesResult> {
    return this.withProductLock(productId, async () => {
      const product = this.products.get(productId);
      if (!product) {
        throw notFound(`Product not found: ${productId}`);
      }

      const nowMs = Date.now();
      const now = new Date(nowMs).toISOString();
      const reservedUntil = new Date(nowMs + ttlSeconds * 1000).toISOString();

      await this.releaseExpiredReservations(now);

      const candidates = Array.from(this.codes.values())
        .filter((c) => c.productId === productId && c.status === 'AVAILABLE')
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
        .slice(0, quantity);

      if (candidates.length < quantity) {
        throw new AppError(409, 'INSUFFICIENT_STOCK', 'Insufficient digital code inventory', {
          requested: quantity,
          available: candidates.length,
        });
      }

      const reservedCodeIds: string[] = [];
      for (const code of candidates) {
        code.status = 'RESERVED';
        code.reservedByOrderId = orderId;
        code.reservedUntil = reservedUntil;
        code.updatedAt = now;
        reservedCodeIds.push(code.id);
      }

      const remainingStock = this.countByStatus(productId, 'AVAILABLE');
      product.stockAvailable = remainingStock;
      product.updatedAt = now;

      return {
        orderId,
        productId,
        reservedCodeIds,
        reservedUntil,
        remainingStock,
      };
    });
  }

  async releaseExpiredReservations(nowIso: string): Promise<number> {
    let released = 0;
    const touchedProducts = new Set<string>();
    for (const code of this.codes.values()) {
      if (code.status === 'RESERVED' && code.reservedUntil && code.reservedUntil <= nowIso) {
        code.status = 'AVAILABLE';
        code.reservedByOrderId = null;
        code.reservedUntil = null;
        code.updatedAt = nowIso;
        touchedProducts.add(code.productId);
        released += 1;
      }
    }
    for (const productId of touchedProducts) {
      const product = this.products.get(productId);
      if (product) {
        product.stockAvailable = this.countByStatus(productId, 'AVAILABLE');
        product.updatedAt = nowIso;
      }
    }
    return released;
  }

  async markCodesSold(
    codeIds: string[],
    userId: string,
    orderId: string,
    nowIso: string,
  ): Promise<boolean> {
    if (codeIds.length === 0) return false;
    // Verify ALL codes are still RESERVED by this exact order before mutating any
    for (const codeId of codeIds) {
      const code = this.codes.get(codeId);
      if (!code || code.status !== 'RESERVED' || code.reservedByOrderId !== orderId) {
        return false;
      }
    }
    const touchedProducts = new Set<string>();
    for (const codeId of codeIds) {
      const code = this.codes.get(codeId)!;
      code.status = 'SOLD';
      code.soldToUserId = userId;
      code.deliveredAt = nowIso;
      code.reservedByOrderId = null;
      code.reservedUntil = null;
      code.updatedAt = nowIso;
      touchedProducts.add(code.productId);
    }
    for (const productId of touchedProducts) {
      const product = this.products.get(productId);
      if (product) {
        product.stockAvailable = this.countByStatus(productId, 'AVAILABLE');
        product.updatedAt = nowIso;
      }
    }
    return true;
  }

  async releaseCodesByIds(codeIds: string[], orderId: string, nowIso: string): Promise<number> {
    let released = 0;
    const touchedProducts = new Set<string>();
    for (const codeId of codeIds) {
      const code = this.codes.get(codeId);
      if (code && code.status === 'RESERVED' && code.reservedByOrderId === orderId) {
        code.status = 'AVAILABLE';
        code.reservedByOrderId = null;
        code.reservedUntil = null;
        code.updatedAt = nowIso;
        touchedProducts.add(code.productId);
        released += 1;
      }
    }
    for (const productId of touchedProducts) {
      const product = this.products.get(productId);
      if (product) {
        product.stockAvailable = this.countByStatus(productId, 'AVAILABLE');
        product.updatedAt = nowIso;
      }
    }
    return released;
  }

  async retagReservedCodes(
    codeIds: string[],
    fromOrderId: string,
    toOrderId: string,
  ): Promise<void> {
    const now = new Date().toISOString();
    for (const codeId of codeIds) {
      const code = this.codes.get(codeId);
      if (code && code.status === 'RESERVED' && code.reservedByOrderId === fromOrderId) {
        code.reservedByOrderId = toOrderId;
        code.updatedAt = now;
      }
    }
  }

  private countByStatus(productId: string, status: DigitalCodeRecord['status']): number {
    let count = 0;
    for (const code of this.codes.values()) {
      if (code.productId === productId && code.status === status) count += 1;
    }
    return count;
  }

  async getInventorySummary(productId: string): Promise<InventorySummary> {
    return {
      productId,
      available: this.countByStatus(productId, 'AVAILABLE'),
      reserved: this.countByStatus(productId, 'RESERVED'),
      sold: this.countByStatus(productId, 'SOLD'),
      revoked: this.countByStatus(productId, 'REVOKED'),
    };
  }

  async getCodeRecordById(codeId: string): Promise<DigitalCodeRecord | null> {
    const code = this.codes.get(codeId);
    return code ? { ...code } : null;
  }

  async appendAuditLog(entry: AuditLogInput): Promise<AuditLogRecord> {
    const record: AuditLogRecord = {
      id: generateId('aud'),
      actorId: entry.actorId,
      actorRole: entry.actorRole,
      surface: entry.surface,
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetId ?? null,
      stepUpVerified: Boolean(entry.stepUpVerified),
      summary: { ...(entry.summary ?? {}) },
      requestId: entry.requestId ?? null,
      createdAt: new Date().toISOString(),
    };
    this.auditLogs.unshift(record);
    if (this.auditLogs.length > 1000) {
      this.auditLogs.length = 1000;
    }
    return record;
  }

  async listAuditLogs(limit: number): Promise<AuditLogRecord[]> {
    return this.auditLogs.slice(0, Math.max(1, Math.min(200, limit))).map((a) => ({ ...a }));
  }

  async getSystemSetting(key: string): Promise<SystemSettingRecord | null> {
    return this.settings.get(key) ?? null;
  }

  async setSystemSetting(
    key: string,
    value: unknown,
    updatedBy: string,
  ): Promise<SystemSettingRecord> {
    const record: SystemSettingRecord = {
      key,
      value,
      updatedBy,
      updatedAt: new Date().toISOString(),
    };
    this.settings.set(key, record);
    return record;
  }

  async countRoles(): Promise<number> {
    return 8;
  }
}
