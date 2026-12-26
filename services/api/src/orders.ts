/**
 * Pure Web-Standard Stage 6 order, coupon, payment provider, and webhook helpers.
 * Zero Node-only dependencies — runs identically on Cloudflare Workers and Node preview.
 */

import { validationError } from './errors';
import type { OrderStatus } from './types';

export type PaymentProvider = 'STRIPE' | 'PAYPAL' | 'ABA_PAYWAY' | 'BAKONG_KHQR' | 'WALLET';
export type PaymentStatus = 'PENDING' | 'AUTHORIZED' | 'CAPTURED' | 'FAILED' | 'REFUNDED';

export interface CouponRecord {
  id: string;
  code: string;
  discountType: 'PERCENT_BPS' | 'FIXED_CENTS';
  discountValue: number;
  minOrderCents: number;
  maxUses: number | null;
  usedCount: number;
  expiresAt: string | null;
  isActive: boolean;
}

export interface OrderLineInput {
  productId: string;
  quantity: number;
}

export interface OrderItemRecord {
  id: string;
  orderId: string;
  productId: string;
  productTitle?: string;
  quantity: number;
  unitPriceCents: number;
  assignedCodeIds: string[];
}

export interface OrderRecord {
  id: string;
  orderNumber: string;
  userId: string;
  currency: string;
  subtotalCents: number;
  discountCents: number;
  walletAppliedCents: number;
  totalCents: number;
  couponId: string | null;
  status: OrderStatus;
  items: OrderItemRecord[];
  createdAt: string;
  updatedAt: string;
}

export interface PaymentTransactionRecord {
  id: string;
  orderId: string;
  provider: PaymentProvider;
  providerTxId: string | null;
  amountCents: number;
  currency: string;
  status: PaymentStatus;
  verifiedServerSideAt: string | null;
  webhookEventId: string | null;
  createdAt: string;
  updatedAt: string;
}

export const VALID_PAYMENT_PROVIDERS = new Set<PaymentProvider>([
  'STRIPE',
  'PAYPAL',
  'ABA_PAYWAY',
  'BAKONG_KHQR',
  'WALLET',
]);

export function parsePaymentProvider(raw: unknown): PaymentProvider | null {
  if (typeof raw !== 'string') return null;
  const upper = raw.trim().toUpperCase() as PaymentProvider;
  return VALID_PAYMENT_PROVIDERS.has(upper) ? upper : null;
}

export function generateOrderNumber(): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const rand = new Uint8Array(4);
  crypto.getRandomValues(rand);
  const hex = Array.from(rand, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  return `NK-${datePart}-${hex}`;
}

/**
 * Validates and merges duplicate productId lines so one order never creates split holds.
 */
export function normalizeOrderItemsInput(rawItems: unknown): OrderLineInput[] {
  if (!Array.isArray(rawItems) || rawItems.length === 0 || rawItems.length > 20) {
    throw validationError('Order must include between 1 and 20 line items', {
      items: 'Expected non-empty array of up to 20 items',
    });
  }

  const merged = new Map<string, number>();
  for (const raw of rawItems) {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      throw validationError('Each order item must be an object', { items: 'Invalid item entry' });
    }
    const entry = raw as Record<string, unknown>;
    const productId = typeof entry.productId === 'string' ? entry.productId.trim() : '';
    const quantity = entry.quantity;
    if (!productId || productId.length > 80) {
      throw validationError('Invalid productId in order items', { productId: 'Required string' });
    }
    if (typeof quantity !== 'number' || !Number.isInteger(quantity) || quantity < 1 || quantity > 25) {
      throw validationError('Item quantity must be an integer between 1 and 25', {
        quantity: 'Expected integer 1-25',
      });
    }
    const nextQty = (merged.get(productId) ?? 0) + quantity;
    if (nextQty > 25) {
      throw validationError('Combined quantity per product cannot exceed 25 per order', {
        quantity: 'Max 25 per SKU per order',
      });
    }
    merged.set(productId, nextQty);
  }

  return Array.from(merged.entries()).map(([productId, quantity]) => ({ productId, quantity }));
}

export function computeCouponDiscountCents(
  subtotalCents: number,
  coupon: CouponRecord,
  nowIso = new Date().toISOString(),
): { valid: boolean; discountCents: number; reason?: string } {
  if (!coupon.isActive) {
    return { valid: false, discountCents: 0, reason: 'Coupon is inactive' };
  }
  if (coupon.expiresAt && coupon.expiresAt <= nowIso) {
    return { valid: false, discountCents: 0, reason: 'Coupon has expired' };
  }
  if (coupon.maxUses !== null && coupon.usedCount >= coupon.maxUses) {
    return { valid: false, discountCents: 0, reason: 'Coupon usage limit reached' };
  }
  if (subtotalCents < coupon.minOrderCents) {
    return {
      valid: false,
      discountCents: 0,
      reason: `Minimum order of $${(coupon.minOrderCents / 100).toFixed(2)} required`,
    };
  }

  const rawDiscount =
    coupon.discountType === 'PERCENT_BPS'
      ? Math.round((subtotalCents * coupon.discountValue) / 10_000)
      : coupon.discountValue;

  return {
    valid: true,
    discountCents: Math.max(0, Math.min(subtotalCents, rawDiscount)),
  };
}
