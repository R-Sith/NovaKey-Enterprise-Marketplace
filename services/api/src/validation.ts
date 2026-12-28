/**
 * Zero-dependency request validation utilities for Cloudflare Workers & Node.
 * Rejects malformed types, unsafe URLs, oversized payloads, and invalid enums.
 */

import { validationError } from './errors';
import type { CodeStatus, CreateProductInput, UpdateProductInput } from './types';

const LOCAL_ASSET_IMAGE_PATTERN =
  /^\/(?:src\/assets\/images|assets\/real)\/[a-zA-Z0-9._-]+\.(?:jpg|jpeg|png|webp)$/;
const VALID_CODE_STATUSES = new Set<CodeStatus>(['AVAILABLE', 'RESERVED', 'SOLD', 'REVOKED']);

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SKU_PATTERN = /^[A-Z0-9][A-Z0-9_-]{2,39}$/;
const CURRENCY_PATTERN = /^[A-Z]{3}$/;
const REGION_PATTERN = /^[A-Z0-9_-]{2,24}$/;

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '169.254.169.254' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function parsePositiveInt(raw: string | null, fallback: number, min: number, max: number): number {
  if (!raw) return fallback;
  if (!/^\d+$/.test(raw)) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

export function sanitizeSearchQuery(raw: string | null): string {
  if (!raw) return '';
  return raw.trim().slice(0, 80);
}

export function validateCreateProductInput(payload: unknown): CreateProductInput {
  if (!isPlainObject(payload)) {
    throw validationError('Request body must be a JSON object', { body: 'Expected object' });
  }

  const fields: Record<string, string> = {};

  const sku = typeof payload.sku === 'string' ? payload.sku.trim().toUpperCase() : '';
  if (!SKU_PATTERN.test(sku)) {
    fields.sku = 'SKU must be 3-40 uppercase alphanumeric characters, underscores, or hyphens';
  }

  const categoryId = typeof payload.categoryId === 'string' ? payload.categoryId.trim() : '';
  if (!categoryId || categoryId.length > 64) {
    fields.categoryId = 'Valid categoryId is required';
  }

  const slug = typeof payload.slug === 'string' ? payload.slug.trim().toLowerCase() : '';
  if (!SLUG_PATTERN.test(slug) || slug.length > 96) {
    fields.slug = 'Slug must be lowercase letters, numbers, and hyphens (max 96 chars)';
  }

  const title = typeof payload.title === 'string' ? payload.title.trim() : '';
  if (title.length < 3 || title.length > 140) {
    fields.title = 'Title must be between 3 and 140 characters';
  }

  const description = typeof payload.description === 'string' ? payload.description.trim() : '';
  if (description.length < 5 || description.length > 4000) {
    fields.description = 'Description must be between 5 and 4000 characters';
  }

  const region = typeof payload.region === 'string' ? payload.region.trim().toUpperCase() : 'GLOBAL';
  if (!REGION_PATTERN.test(region)) {
    fields.region = 'Region must be 2-24 uppercase code characters';
  }

  const currency = typeof payload.currency === 'string' ? payload.currency.trim().toUpperCase() : 'USD';
  if (!CURRENCY_PATTERN.test(currency)) {
    fields.currency = 'Currency must be a 3-letter ISO code';
  }

  const priceCents = payload.priceCents;
  if (typeof priceCents !== 'number' || !Number.isInteger(priceCents) || priceCents < 0 || priceCents > 100_000_000) {
    fields.priceCents = 'priceCents must be a non-negative integer';
  }

  const discountCents = payload.discountCents ?? 0;
  if (
    typeof discountCents !== 'number' ||
    !Number.isInteger(discountCents) ||
    discountCents < 0 ||
    (typeof priceCents === 'number' && discountCents > priceCents)
  ) {
    fields.discountCents = 'discountCents must be a non-negative integer not exceeding priceCents';
  }

  let imageUrls: string[] = [];
  if (payload.imageUrls !== undefined) {
    if (!Array.isArray(payload.imageUrls) || payload.imageUrls.length > 12) {
      fields.imageUrls = 'imageUrls must be an array of up to 12 URLs';
    } else {
      const validUrls: string[] = [];
      for (const item of payload.imageUrls) {
        if (typeof item !== 'string' || (!isSafeHttpUrl(item) && !LOCAL_ASSET_IMAGE_PATTERN.test(item))) {
          fields.imageUrls = 'All imageUrls must be valid public http(s) URLs or bundled asset paths';
          break;
        }
        validUrls.push(item);
      }
      imageUrls = validUrls;
    }
  }

  let flashEndsAt: string | null = null;
  if (payload.flashEndsAt !== undefined && payload.flashEndsAt !== null) {
    if (typeof payload.flashEndsAt !== 'string' || Number.isNaN(Date.parse(payload.flashEndsAt))) {
      fields.flashEndsAt = 'flashEndsAt must be a valid ISO-8601 date string';
    } else {
      flashEndsAt = new Date(payload.flashEndsAt).toISOString();
    }
  }

  if (Object.keys(fields).length > 0) {
    throw validationError('Product validation failed', fields);
  }

  return {
    sku,
    categoryId,
    slug,
    title,
    description,
    region,
    priceCents: priceCents as number,
    discountCents: discountCents as number,
    currency,
    isFeatured: Boolean(payload.isFeatured),
    isTrending: Boolean(payload.isTrending),
    isBestSeller: Boolean(payload.isBestSeller),
    isFlashSale: Boolean(payload.isFlashSale),
    flashEndsAt,
    imageUrls,
  };
}

export function validateCodeImportInput(payload: unknown): {
  productId: string;
  source: 'MANUAL' | 'CSV';
  codes: string[];
} {
  if (!isPlainObject(payload)) {
    throw validationError('Request body must be a JSON object', { body: 'Expected object' });
  }

  const fields: Record<string, string> = {};
  const productId = typeof payload.productId === 'string' ? payload.productId.trim() : '';
  if (!productId || productId.length > 80) {
    fields.productId = 'Valid productId is required';
  }

  const source = payload.source === 'CSV' ? 'CSV' : payload.source === 'MANUAL' ? 'MANUAL' : null;
  if (!source) {
    fields.source = 'source must be MANUAL or CSV';
  }

  const rawCodes = payload.codes;
  if (!Array.isArray(rawCodes) || rawCodes.length === 0 || rawCodes.length > 500) {
    fields.codes = 'codes must be a non-empty array of up to 500 codes per batch';
  }

  const cleanedCodes: string[] = [];
  if (Array.isArray(rawCodes)) {
    for (const entry of rawCodes) {
      if (typeof entry !== 'string') {
        fields.codes = 'Every code entry must be a string';
        break;
      }
      const trimmed = entry.trim();
      if (trimmed.length < 4 || trimmed.length > 256) {
        fields.codes = 'Each digital code must be between 4 and 256 characters';
        break;
      }
      cleanedCodes.push(trimmed);
    }
  }

  if (Object.keys(fields).length > 0) {
    throw validationError('Code import validation failed', fields);
  }

  return { productId, source: source as 'MANUAL' | 'CSV', codes: cleanedCodes };
}

export function validateReserveCodesInput(payload: unknown): {
  orderId: string;
  productId: string;
  quantity: number;
  ttlSeconds: number;
} {
  if (!isPlainObject(payload)) {
    throw validationError('Request body must be a JSON object', { body: 'Expected object' });
  }

  const fields: Record<string, string> = {};
  const orderId = typeof payload.orderId === 'string' ? payload.orderId.trim() : '';
  const productId = typeof payload.productId === 'string' ? payload.productId.trim() : '';
  const quantity = payload.quantity;
  const ttlSeconds = payload.ttlSeconds ?? 600;

  if (!orderId || orderId.length > 80) fields.orderId = 'Valid orderId is required';
  if (!productId || productId.length > 80) fields.productId = 'Valid productId is required';
  if (typeof quantity !== 'number' || !Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
    fields.quantity = 'quantity must be an integer between 1 and 50';
  }
  if (
    typeof ttlSeconds !== 'number' ||
    !Number.isInteger(ttlSeconds) ||
    ttlSeconds < 60 ||
    ttlSeconds > 3600
  ) {
    fields.ttlSeconds = 'ttlSeconds must be an integer between 60 and 3600';
  }

  if (Object.keys(fields).length > 0) {
    throw validationError('Reservation validation failed', fields);
  }

  return {
    orderId,
    productId,
    quantity: quantity as number,
    ttlSeconds: ttlSeconds as number,
  };
}

export function validateUpdateProductInput(payload: unknown): UpdateProductInput {
  if (!isPlainObject(payload)) {
    throw validationError('Request body must be a JSON object', { body: 'Expected object' });
  }

  const fields: Record<string, string> = {};
  const update: UpdateProductInput = {};

  if (payload.title !== undefined) {
    const title = typeof payload.title === 'string' ? payload.title.trim() : '';
    if (title.length < 3 || title.length > 140) {
      fields.title = 'Title must be between 3 and 140 characters';
    } else {
      update.title = title;
    }
  }

  if (payload.description !== undefined) {
    const description = typeof payload.description === 'string' ? payload.description.trim() : '';
    if (description.length < 5 || description.length > 4000) {
      fields.description = 'Description must be between 5 and 4000 characters';
    } else {
      update.description = description;
    }
  }

  if (payload.region !== undefined) {
    const region = typeof payload.region === 'string' ? payload.region.trim().toUpperCase() : '';
    if (!REGION_PATTERN.test(region)) {
      fields.region = 'Region must be 2-24 uppercase code characters';
    } else {
      update.region = region;
    }
  }

  if (payload.currency !== undefined) {
    const currency = typeof payload.currency === 'string' ? payload.currency.trim().toUpperCase() : '';
    if (!CURRENCY_PATTERN.test(currency)) {
      fields.currency = 'Currency must be a 3-letter ISO code';
    } else {
      update.currency = currency;
    }
  }

  if (payload.priceCents !== undefined) {
    if (
      typeof payload.priceCents !== 'number' ||
      !Number.isInteger(payload.priceCents) ||
      payload.priceCents < 0 ||
      payload.priceCents > 100_000_000
    ) {
      fields.priceCents = 'priceCents must be a non-negative integer';
    } else {
      update.priceCents = payload.priceCents;
    }
  }

  if (payload.discountCents !== undefined) {
    if (
      typeof payload.discountCents !== 'number' ||
      !Number.isInteger(payload.discountCents) ||
      payload.discountCents < 0 ||
      payload.discountCents > 100_000_000
    ) {
      fields.discountCents = 'discountCents must be a non-negative integer';
    } else {
      update.discountCents = payload.discountCents;
    }
  }

  if (
    update.priceCents !== undefined &&
    update.discountCents !== undefined &&
    update.discountCents > update.priceCents
  ) {
    fields.discountCents = 'discountCents cannot exceed priceCents';
  }

  if (payload.isFeatured !== undefined) update.isFeatured = Boolean(payload.isFeatured);
  if (payload.isTrending !== undefined) update.isTrending = Boolean(payload.isTrending);
  if (payload.isBestSeller !== undefined) update.isBestSeller = Boolean(payload.isBestSeller);
  if (payload.isFlashSale !== undefined) update.isFlashSale = Boolean(payload.isFlashSale);
  if (payload.isActive !== undefined) update.isActive = Boolean(payload.isActive);

  if (payload.flashEndsAt !== undefined) {
    if (payload.flashEndsAt === null) {
      update.flashEndsAt = null;
    } else if (typeof payload.flashEndsAt !== 'string' || Number.isNaN(Date.parse(payload.flashEndsAt))) {
      fields.flashEndsAt = 'flashEndsAt must be a valid ISO-8601 date string or null';
    } else {
      update.flashEndsAt = new Date(payload.flashEndsAt).toISOString();
    }
  }

  if (payload.imageUrls !== undefined) {
    if (!Array.isArray(payload.imageUrls) || payload.imageUrls.length > 12) {
      fields.imageUrls = 'imageUrls must be an array of up to 12 URLs';
    } else {
      const validUrls: string[] = [];
      for (const item of payload.imageUrls) {
        if (typeof item !== 'string' || (!isSafeHttpUrl(item) && !LOCAL_ASSET_IMAGE_PATTERN.test(item))) {
          fields.imageUrls = 'All imageUrls must be valid public http(s) URLs or bundled asset paths';
          break;
        }
        validUrls.push(item);
      }
      update.imageUrls = validUrls;
    }
  }

  if (Object.keys(fields).length > 0) {
    throw validationError('Product update validation failed', fields);
  }

  return update;
}

export function validateRawCsvImportInput(payload: unknown): {
  productId: string;
  source: 'MANUAL' | 'CSV';
  rawText: string;
} {
  if (!isPlainObject(payload)) {
    throw validationError('Request body must be a JSON object', { body: 'Expected object' });
  }

  const fields: Record<string, string> = {};
  const productId = typeof payload.productId === 'string' ? payload.productId.trim() : '';
  if (!productId || productId.length > 80) {
    fields.productId = 'Valid productId is required';
  }

  const source = payload.source === 'MANUAL' ? 'MANUAL' : payload.source === 'CSV' ? 'CSV' : null;
  if (!source) {
    fields.source = 'source must be MANUAL or CSV';
  }

  const rawText = typeof payload.rawText === 'string' ? payload.rawText : '';
  if (!rawText.trim()) {
    fields.rawText = 'Provide at least one digital code or CSV row';
  } else if (rawText.length > 256 * 1024) {
    fields.rawText = 'Import payload exceeds maximum size (256 KB)';
  }

  if (Object.keys(fields).length > 0) {
    throw validationError('Bulk import validation failed', fields);
  }

  return { productId, source: source as 'MANUAL' | 'CSV', rawText };
}

export function parseCodeStatusFilter(raw: string | null): CodeStatus | undefined {
  if (!raw) return undefined;
  const upper = raw.trim().toUpperCase() as CodeStatus;
  return VALID_CODE_STATUSES.has(upper) ? upper : undefined;
}

