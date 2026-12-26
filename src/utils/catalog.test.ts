import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculateCartTotals,
  calculateDiscountPercent,
  formatMoney,
  upsertCartItem,
  type MarketplaceProduct,
} from './catalog';

const sampleProduct: MarketplaceProduct = {
  id: 'prd_1',
  sku: 'STM-50',
  categoryId: 'cat_steam_wallet',
  slug: 'steam-50',
  title: 'Steam Wallet $50',
  description: 'Digital wallet code',
  region: 'US',
  priceCents: 5000,
  discountCents: 250,
  currency: 'USD',
  stockAvailable: 3,
  isFeatured: true,
  isTrending: true,
  isBestSeller: true,
  isFlashSale: false,
  flashEndsAt: null,
  imageUrls: [],
};

test('formatMoney formats USD, EUR, GBP, and KHR properly', () => {
  assert.equal(formatMoney(5000, 'USD'), '$50.00');
  assert.equal(formatMoney(5000, 'EUR'), '€46.00');
  assert.equal(formatMoney(5000, 'GBP'), '£39.50');
  assert.match(formatMoney(100, 'KHR'), /4,050/);
});

test('calculateDiscountPercent computes rounded savings safely', () => {
  assert.equal(calculateDiscountPercent(5000, 250), 5);
  assert.equal(calculateDiscountPercent(4499, 900), 20);
  assert.equal(calculateDiscountPercent(0, 100), 0);
});

test('upsertCartItem enforces stock caps and removes at zero quantity', () => {
  let cart = upsertCartItem([], sampleProduct, 2);
  assert.equal(cart.length, 1);
  assert.equal(cart[0].quantity, 2);

  cart = upsertCartItem(cart, sampleProduct, 5);
  assert.equal(cart[0].quantity, 3); // capped to stockAvailable

  cart = upsertCartItem(cart, sampleProduct, -3);
  assert.equal(cart.length, 0);
});

test('calculateCartTotals computes subtotal, discount savings, and final total', () => {
  const totals = calculateCartTotals([{ product: sampleProduct, quantity: 2 }]);
  assert.equal(totals.itemCount, 2);
  assert.equal(totals.originalSubtotalCents, 10000);
  assert.equal(totals.savingsCents, 500);
  assert.equal(totals.totalCents, 9500);
});
