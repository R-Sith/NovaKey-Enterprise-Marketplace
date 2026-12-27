/**
 * Pure storefront campaign layout, carousel navigation, and catalog filter helpers.
 * Decoupled from React components so homepage curation and filtering are unit-tested.
 */

import { getCategoryName, type MarketplaceCategory, type MarketplaceProduct } from './catalog';

export const HERO_BANNER_ASSETS = {
  viceCoastWide: '/src/assets/images/banner_vice_coast_gta_1798339892632.jpg',
  viceCoastPoster: '/src/assets/images/poster_vice_vertical_1798339894905.jpg',
  eclipseRpg: '/src/assets/images/banner_promo_side_rpg_1798339893879.jpg',
  tacticalFps: '/src/assets/images/banner_promo_side_fps_1798339895002.jpg',
  giftCardsFlatLay: '/src/assets/images/banner_giftcards_row_1798339896208.jpg',
} as const;

export type CampaignAction =
  | { kind: 'category'; categoryId: string }
  | { kind: 'product'; productId: string }
  | { kind: 'search'; query: string }
  | { kind: 'section'; sectionId: string };

export interface HeroCampaignSlide {
  id: string;
  kicker: string;
  title: string;
  subtitle: string;
  priceNote: string;
  ctaLabel: string;
  imageUrl: string;
  imageAlt: string;
  action: CampaignAction;
}

export interface SideAdBanner {
  id: string;
  kicker: string;
  title: string;
  meta: string;
  imageUrl: string;
  imageAlt: string;
  action: CampaignAction;
}

export const HERO_CAMPAIGNS: readonly HeroCampaignSlide[] = [
  {
    id: 'vice-coast-season',
    kicker: 'Featured Campaign · Pre-Order Prep',
    title: 'Vice Coast Season: Load Up Your Wallet Before Launch',
    subtitle:
      'Top up PlayStation, Xbox, and Steam balances early with region-verified digital cards delivered straight to your vault.',
    priceNote: 'Wallet cards from $25.00',
    ctaLabel: 'Shop Gift Cards',
    imageUrl: HERO_BANNER_ASSETS.viceCoastWide,
    imageAlt: 'Coastal city boulevard at golden sunset with retro sports car and palm trees',
    action: { kind: 'category', categoryId: 'cat_playstation' },
  },
  {
    id: 'wallet-and-passes',
    kicker: 'Instant Top-Ups · Multi-Currency',
    title: 'Steam, Console Passes & Software Licenses',
    subtitle:
      'Switch pricing between USD, EUR, GBP, and KHR with transparent region labels on every single listing.',
    priceNote: 'Save up to 24% on bundles',
    ctaLabel: 'Browse Gift Cards',
    imageUrl: HERO_BANNER_ASSETS.giftCardsFlatLay,
    imageAlt: 'Matte black metallic digital gift cards beside a wireless game controller',
    action: { kind: 'category', categoryId: 'cat_steam_wallet' },
  },
  {
    id: 'mobile-and-software-deals',
    kicker: 'Verified Keys · Instant Vault Delivery',
    title: 'Steam Wallet & Mobile Top-Ups Ready Now',
    subtitle:
      'Redeem regional wallet credit, seasonal mobile packs, and multi-device software licenses right after checkout.',
    priceNote: 'Instant AES-256-GCM delivery',
    ctaLabel: 'Explore Catalog',
    imageUrl: '/src/assets/images/prod_steam_wallet_1798220173803.jpg',
    imageAlt: 'Sleek metallic digital wallet card on dark slate surface',
    action: { kind: 'section', sectionId: 'catalog' },
  },
];

export const SIDE_AD_BANNERS: readonly SideAdBanner[] = [
  {
    id: 'side-eclipse-rpg',
    kicker: 'Hot Steam Key',
    title: 'Eclipse Protocol Deluxe',
    meta: 'Global · -25% off MSRP',
    imageUrl: HERO_BANNER_ASSETS.eclipseRpg,
    imageAlt: 'Dark fantasy RPG knight standing before a glowing amber eclipse',
    action: { kind: 'product', productId: 'prd_elden_deluxe_key' },
  },
  {
    id: 'side-tactical-pass',
    kicker: 'Game Pass Drop',
    title: 'Xbox Ultimate — 3 Months',
    meta: 'PC & Console · -20% off',
    imageUrl: HERO_BANNER_ASSETS.tacticalFps,
    imageAlt: 'Tactical action shooter operative overlooking a rain-slicked city at twilight',
    action: { kind: 'product', productId: 'prd_xbox_gp_3m' },
  },
];

export function getNextSlideIndex(current: number, delta: number, total: number): number {
  if (total <= 0) return 0;
  return ((current + delta) % total + total) % total;
}

export type SortOption = 'featured' | 'price-asc' | 'price-desc' | 'discount';

export function filterAndSortProducts(
  products: readonly MarketplaceProduct[],
  categories: readonly MarketplaceCategory[],
  options: {
    selectedCategory: string;
    searchQuery: string;
    sortBy: SortOption;
  },
): MarketplaceProduct[] {
  const needle = options.searchQuery.trim().toLowerCase();
  const filtered = products.filter((product) => {
    const matchCat =
      options.selectedCategory === 'all' || product.categoryId === options.selectedCategory;
    if (!matchCat) return false;
    if (!needle) return true;
    const catName = getCategoryName(categories, product.categoryId).toLowerCase();
    return (
      product.title.toLowerCase().includes(needle) ||
      product.description.toLowerCase().includes(needle) ||
      product.region.toLowerCase().includes(needle) ||
      product.sku.toLowerCase().includes(needle) ||
      catName.includes(needle)
    );
  });

  if (options.sortBy === 'price-asc') {
    return [...filtered].sort(
      (a, b) => a.priceCents - a.discountCents - (b.priceCents - b.discountCents),
    );
  }
  if (options.sortBy === 'price-desc') {
    return [...filtered].sort(
      (a, b) => b.priceCents - b.discountCents - (a.priceCents - a.discountCents),
    );
  }
  if (options.sortBy === 'discount') {
    return [...filtered].sort((a, b) => {
      const aPct = a.priceCents > 0 ? a.discountCents / a.priceCents : 0;
      const bPct = b.priceCents > 0 ? b.discountCents / b.priceCents : 0;
      return bPct - aPct;
    });
  }
  return [...filtered].sort(
    (a, b) => Number(b.isFeatured) - Number(a.isFeatured) || Number(b.isTrending) - Number(a.isTrending),
  );
}

export function pickTrendingProducts(
  products: readonly MarketplaceProduct[],
  limit = 3,
): MarketplaceProduct[] {
  const preferredOrder = ['prd_elden_deluxe_key', 'prd_steam_50_usd', 'prd_xbox_gp_3m'];
  const preferred = preferredOrder
    .map((id) => products.find((p) => p.id === id))
    .filter((p): p is MarketplaceProduct => Boolean(p));
  if (preferred.length >= limit) return preferred.slice(0, limit);

  const fallback = products.filter(
    (p) => !preferred.some((item) => item.id === p.id) && (p.isTrending || p.isFeatured || p.isBestSeller),
  );
  const rest = products.filter(
    (p) => !preferred.some((item) => item.id === p.id) && !fallback.some((item) => item.id === p.id),
  );
  return [...preferred, ...fallback, ...rest].slice(0, limit);
}
