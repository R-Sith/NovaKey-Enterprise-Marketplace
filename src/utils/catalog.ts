/**
 * Pure storefront pricing, currency conversion, discount, and cart math helpers.
 * Decoupled from React components for fast deterministic unit testing.
 */

export type CurrencyCode = 'USD' | 'EUR' | 'GBP' | 'KHR';

export interface MarketplaceCategory {
  id: string;
  slug: string;
  name: string;
  description: string | null;
}

export interface MarketplaceProduct {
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
}

export interface CartItem {
  product: MarketplaceProduct;
  quantity: number;
}

export const CURRENCY_RATES_FROM_USD: Record<CurrencyCode, number> = {
  USD: 1,
  EUR: 0.92,
  GBP: 0.79,
  KHR: 4050,
};

export function convertUsdCents(usdCents: number, currency: CurrencyCode): number {
  const rate = CURRENCY_RATES_FROM_USD[currency] ?? 1;
  return Math.round(usdCents * rate);
}

export function formatMoney(usdCents: number, currency: CurrencyCode): string {
  const convertedCents = convertUsdCents(usdCents, currency);
  const amount = currency === 'KHR' ? Math.round(convertedCents / 100) : convertedCents / 100;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    maximumFractionDigits: currency === 'KHR' ? 0 : 2,
    minimumFractionDigits: currency === 'KHR' ? 0 : 2,
  }).format(amount);
}

export function calculateDiscountPercent(priceCents: number, discountCents: number): number {
  if (priceCents <= 0 || discountCents <= 0) return 0;
  return Math.min(99, Math.round((discountCents / priceCents) * 100));
}

export function calculateCartTotals(items: readonly CartItem[]) {
  let itemCount = 0;
  let originalSubtotalCents = 0;
  let savingsCents = 0;

  for (const item of items) {
    if (item.quantity <= 0) continue;
    itemCount += item.quantity;
    originalSubtotalCents += item.product.priceCents * item.quantity;
    savingsCents += item.product.discountCents * item.quantity;
  }

  return {
    itemCount,
    originalSubtotalCents,
    savingsCents,
    totalCents: Math.max(0, originalSubtotalCents - savingsCents),
  };
}

export function upsertCartItem(
  items: readonly CartItem[],
  product: MarketplaceProduct,
  delta = 1,
): CartItem[] {
  const existing = items.find((i) => i.product.id === product.id);
  const maxStock = Math.max(1, product.stockAvailable);
  if (!existing) {
    if (delta <= 0) return [...items];
    return [...items, { product, quantity: Math.min(delta, maxStock) }];
  }

  const nextQty = existing.quantity + delta;
  if (nextQty <= 0) {
    return items.filter((i) => i.product.id !== product.id);
  }
  const cappedQty = Math.min(nextQty, maxStock);
  return items.map((i) => (i.product.id === product.id ? { ...i, quantity: cappedQty } : i));
}

export function getCategoryName(
  categories: readonly MarketplaceCategory[],
  categoryId: string,
): string {
  return categories.find((c) => c.id === categoryId)?.name ?? 'Digital Goods';
}
