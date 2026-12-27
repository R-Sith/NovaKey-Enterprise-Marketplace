import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HERO_CAMPAIGNS,
  SIDE_AD_BANNERS,
  filterAndSortProducts,
  getNextSlideIndex,
  pickTrendingProducts,
} from './storefrontLayout';
import type { MarketplaceCategory, MarketplaceProduct } from './catalog';

const CATEGORIES: MarketplaceCategory[] = [
  { id: 'cat_steam_wallet', slug: 'steam-wallet', name: 'Steam Wallet', description: null },
  { id: 'cat_steam_keys', slug: 'steam-keys', name: 'Steam Keys', description: null },
  { id: 'cat_xbox', slug: 'xbox', name: 'Xbox Gift Cards', description: null },
];

const SAMPLE_PRODUCTS: MarketplaceProduct[] = [
  {
    id: 'prd_steam_50_usd',
    sku: 'STM-WAL-50',
    categoryId: 'cat_steam_wallet',
    slug: 'steam-50',
    title: 'Steam Wallet $50',
    description: 'USD Steam top-up card',
    region: 'US',
    priceCents: 5000,
    discountCents: 250,
    currency: 'USD',
    stockAvailable: 10,
    isFeatured: true,
    isTrending: true,
    isBestSeller: true,
    isFlashSale: true,
    flashEndsAt: null,
    imageUrls: [],
  },
  {
    id: 'prd_elden_deluxe_key',
    sku: 'STM-KEY-RPG',
    categoryId: 'cat_steam_keys',
    slug: 'eclipse-protocol',
    title: 'Eclipse Protocol Deluxe',
    description: 'Action RPG Steam key',
    region: 'GLOBAL',
    priceCents: 6000,
    discountCents: 1500,
    currency: 'USD',
    stockAvailable: 5,
    isFeatured: true,
    isTrending: true,
    isBestSeller: true,
    isFlashSale: false,
    flashEndsAt: null,
    imageUrls: [],
  },
  {
    id: 'prd_xbox_gp_3m',
    sku: 'XBX-3M',
    categoryId: 'cat_xbox',
    slug: 'xbox-gp-3m',
    title: 'Xbox Game Pass Ultimate 3M',
    description: 'Console and PC subscription',
    region: 'GLOBAL',
    priceCents: 4500,
    discountCents: 900,
    currency: 'USD',
    stockAvailable: 8,
    isFeatured: false,
    isTrending: true,
    isBestSeller: false,
    isFlashSale: false,
    flashEndsAt: null,
    imageUrls: [],
  },
];

test('getNextSlideIndex wraps cleanly forward and backward', () => {
  assert.equal(getNextSlideIndex(0, 1, 3), 1);
  assert.equal(getNextSlideIndex(2, 1, 3), 0);
  assert.equal(getNextSlideIndex(0, -1, 3), 2);
  assert.equal(getNextSlideIndex(1, 0, 0), 0);
});

test('filterAndSortProducts filters by category and search query', () => {
  const byCat = filterAndSortProducts(SAMPLE_PRODUCTS, CATEGORIES, {
    selectedCategory: 'cat_steam_keys',
    searchQuery: '',
    sortBy: 'featured',
  });
  assert.equal(byCat.length, 1);
  assert.equal(byCat[0].id, 'prd_elden_deluxe_key');

  const byQuery = filterAndSortProducts(SAMPLE_PRODUCTS, CATEGORIES, {
    selectedCategory: 'all',
    searchQuery: 'xbox',
    sortBy: 'featured',
  });
  assert.equal(byQuery.length, 1);
  assert.equal(byQuery[0].id, 'prd_xbox_gp_3m');
});

test('filterAndSortProducts sorts by discount and price', () => {
  const byDiscount = filterAndSortProducts(SAMPLE_PRODUCTS, CATEGORIES, {
    selectedCategory: 'all',
    searchQuery: '',
    sortBy: 'discount',
  });
  assert.deepEqual(
    byDiscount.map((p) => p.id),
    ['prd_elden_deluxe_key', 'prd_xbox_gp_3m', 'prd_steam_50_usd'],
  );

  const byPriceAsc = filterAndSortProducts(SAMPLE_PRODUCTS, CATEGORIES, {
    selectedCategory: 'all',
    searchQuery: '',
    sortBy: 'price-asc',
  });
  assert.equal(byPriceAsc[0].id, 'prd_xbox_gp_3m');
});

test('pickTrendingProducts honors preferred showcase order and campaign data', () => {
  const picks = pickTrendingProducts(SAMPLE_PRODUCTS, 3);
  assert.deepEqual(
    picks.map((p) => p.id),
    ['prd_elden_deluxe_key', 'prd_steam_50_usd', 'prd_xbox_gp_3m'],
  );
  assert.ok(HERO_CAMPAIGNS.length >= 3);
  assert.equal(SIDE_AD_BANNERS.length, 2);
});
