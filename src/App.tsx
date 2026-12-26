/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Globe,
  Headphones,
  Lock,
  Moon,
  Package,
  Search,
  Sun,
  X,
} from 'lucide-react';
import { AdminConsoleModal, type EnterpriseTab } from './components/AdminConsoleModal';
import { AuthModal } from './components/AuthModal';
import { CartDrawer } from './components/CartDrawer';
import { CustomerDashboardModal } from './components/CustomerDashboardModal';
import { InventoryEngineModal } from './components/InventoryEngineModal';
import { MarketplaceFooter } from './components/MarketplaceFooter';
import { OrdersVaultModal } from './components/OrdersVaultModal';
import { ProductCard } from './components/ProductCard';
import { ProductDetailModal } from './components/ProductDetailModal';
import { StoreHeader } from './components/StoreHeader';
import {
  calculateCartTotals,
  getCategoryName,
  upsertCartItem,
  type CartItem,
  type CurrencyCode,
  type MarketplaceCategory,
  type MarketplaceProduct,
} from './utils/catalog';

const HERO_IMAGE = '/src/assets/images/hero_digital_marketplace_1798220170018.jpg';
const STORAGE_CART_KEY = 'novakey_cart_v1';
const STORAGE_THEME_KEY = 'novakey_theme_v1';
const STORAGE_CURRENCY_KEY = 'novakey_currency_v1';

function loadInitialCart(): CartItem[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_CART_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CartItem[]) : [];
  } catch {
    return [];
  }
}

function loadInitialTheme(): 'dark' | 'light' {
  try {
    const saved = window.localStorage.getItem(STORAGE_THEME_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // ignore storage errors
  }
  return 'dark';
}

function loadInitialCurrency(): CurrencyCode {
  try {
    const saved = window.localStorage.getItem(STORAGE_CURRENCY_KEY);
    if (saved === 'USD' || saved === 'EUR' || saved === 'GBP' || saved === 'KHR') {
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  return 'USD';
}

export default function App() {
  const [products, setProducts] = useState<MarketplaceProduct[]>([]);
  const [categories, setCategories] = useState<MarketplaceCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [theme, setTheme] = useState<'dark' | 'light'>(loadInitialTheme);
  const [currency, setCurrency] = useState<CurrencyCode>(loadInitialCurrency);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'featured' | 'price-asc' | 'price-desc'>('featured');
  const [showPromo, setShowPromo] = useState(true);
  const [heroImageFailed, setHeroImageFailed] = useState(false);

  const [cart, setCart] = useState<CartItem[]>(loadInitialCart);
  const [selectedProduct, setSelectedProduct] = useState<MarketplaceProduct | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [vaultOpen, setVaultOpen] = useState(false);
  const [ordersOpen, setOrdersOpen] = useState(false);
  const [dashboardOpen, setDashboardOpen] = useState(false);
  const [enterpriseOpen, setEnterpriseOpen] = useState(false);
  const [enterpriseTab, setEnterpriseTab] = useState<EnterpriseTab>('admin');
  const [signedInUser, setSignedInUser] = useState<{ username: string; email: string } | null>(null);
  const [toastText, setToastText] = useState<string | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      window.localStorage.setItem(STORAGE_THEME_KEY, theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_CURRENCY_KEY, currency);
    } catch {
      // ignore storage errors
    }
  }, [currency]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_CART_KEY, JSON.stringify(cart));
    } catch {
      // ignore storage errors
    }
  }, [cart]);

  useEffect(() => {
    if (!toastText) return;
    const timer = window.setTimeout(() => setToastText(null), 2600);
    return () => window.clearTimeout(timer);
  }, [toastText]);

  useEffect(() => {
    function handleEscape(e: KeyboardEvent) {
      if (e.key !== 'Escape') return;
      if (selectedProduct) setSelectedProduct(null);
      else if (cartOpen) setCartOpen(false);
    }
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [selectedProduct, cartOpen]);

  const fetchStorefront = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [prodRes, catRes] = await Promise.all([
        fetch('/api/v1/store/products', { credentials: 'include' }),
        fetch('/api/v1/store/categories', { credentials: 'include' }),
      ]);
      if (!prodRes.ok || !catRes.ok) {
        throw new Error('Could not load the digital catalog. Please try again.');
      }
      const prodJson = (await prodRes.json()) as { items?: MarketplaceProduct[] };
      const catJson = (await catRes.json()) as { items?: MarketplaceCategory[] };
      setProducts(prodJson.items ?? []);
      setCategories(catJson.items ?? []);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to reach storefront API.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchStorefront();

    fetch('/api/v1/auth/status', { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { authenticated?: boolean; user?: { username: string; email: string } | null } | null) => {
        if (data?.authenticated && data.user) {
          setSignedInUser({ username: data.user.username, email: data.user.email });
        }
      })
      .catch(() => undefined);
  }, [fetchStorefront]);

  const handleAddToCart = useCallback((product: MarketplaceProduct) => {
    setCart((prev) => upsertCartItem(prev, product, 1));
    setToastText(`Added ${product.title} to your bag`);
  }, []);

  const handleUpdateQty = useCallback((product: MarketplaceProduct, delta: number) => {
    setCart((prev) => upsertCartItem(prev, product, delta));
  }, []);

  const handleRemoveItem = useCallback((productId: string) => {
    setCart((prev) => prev.filter((item) => item.product.id !== productId));
  }, []);

  const handleClearCart = useCallback(() => {
    setCart([]);
  }, []);

  const cartTotals = useMemo(() => calculateCartTotals(cart), [cart]);

  const activeCategoryTabs = useMemo(() => {
    const usedIds = new Set(products.map((p) => p.categoryId));
    const populated = categories.filter((c) => usedIds.has(c.id));
    return populated.length > 0 ? populated : categories.slice(0, 6);
  }, [categories, products]);

  const featuredProducts = useMemo(() => {
    const preferredOrder = ['prd_steam_50_usd', 'prd_elden_deluxe_key', 'prd_workstation_pro'];
    const preferred = preferredOrder
      .map((id) => products.find((p) => p.id === id))
      .filter((p): p is MarketplaceProduct => Boolean(p));
    if (preferred.length === 3) return preferred;
    const picks = products.filter((p) => p.isFeatured || p.isBestSeller);
    return (picks.length >= 3 ? picks : products).slice(0, 3);
  }, [products]);

  const filteredProducts = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    const list = products.filter((product) => {
      const matchCat = selectedCategory === 'all' || product.categoryId === selectedCategory;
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

    if (sortBy === 'price-asc') {
      return [...list].sort(
        (a, b) => a.priceCents - a.discountCents - (b.priceCents - b.discountCents),
      );
    }
    if (sortBy === 'price-desc') {
      return [...list].sort(
        (a, b) => b.priceCents - b.discountCents - (a.priceCents - a.discountCents),
      );
    }
    return [...list].sort((a, b) => Number(b.isFeatured) - Number(a.isFeatured));
  }, [products, categories, selectedCategory, searchQuery, sortBy]);

  const relatedProducts = useMemo(() => {
    if (!selectedProduct) return [];
    const others = products.filter((p) => p.id !== selectedProduct.id);
    const sameCategory = others.filter((p) => p.categoryId === selectedProduct.categoryId);
    const rest = others.filter((p) => p.categoryId !== selectedProduct.categoryId);
    return [...sameCategory, ...rest].slice(0, 3);
  }, [products, selectedProduct]);

  return (
    <div
      id="top"
      className="min-h-screen bg-[#F6F7F9] text-zinc-950 transition-colors dark:bg-[#090B10] dark:text-zinc-100"
    >
      {showPromo && (
        <div className="border-b border-blue-500/20 bg-blue-600 text-white dark:bg-blue-700/90">
          <div className="mx-auto flex h-9 max-w-6xl items-center justify-between gap-4 px-6 text-xs font-medium">
            <p className="truncate">
              <span className="hidden sm:inline">
                Automated AES-256-GCM encrypted code delivery · Multi-currency pricing in USD, EUR,
                GBP, and KHR
              </span>
              <span className="sm:hidden">Encrypted instant vault delivery · USD / EUR / GBP</span>
            </p>
            <button
              type="button"
              onClick={() => setShowPromo(false)}
              aria-label="Dismiss announcement"
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded hover:bg-white/15"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      <StoreHeader
        cartCount={cartTotals.itemCount}
        signedInName={signedInUser?.username ?? null}
        onOpenCart={() => setCartOpen(true)}
        onOpenAuth={() => (signedInUser ? setDashboardOpen(true) : setAuthOpen(true))}
        onOpenVault={() => setVaultOpen(true)}
      />

      <main>
        {/* Hero */}
        <section className="mx-auto max-w-6xl px-6 pb-16 pt-12 md:pb-20 md:pt-16">
          <div className="grid items-stretch gap-8 lg:grid-cols-12 lg:gap-10">
            <div className="flex flex-col justify-center lg:col-span-6">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-blue-600 dark:text-blue-400">
                Verified Digital Storefront
              </p>
              <h1 className="font-display mt-4 text-balance text-4xl font-semibold leading-[1.08] tracking-tight text-zinc-950 sm:text-5xl lg:text-[3.35rem] dark:text-white">
                Digital keys and gift cards, delivered straight to your vault.
              </h1>
              <p className="mt-5 max-w-xl text-base leading-relaxed text-zinc-600 dark:text-zinc-400">
                Shop Steam wallets, PC game editions, console passes, mobile top-ups, and software
                licenses. Every code is region-labeled, encrypted at rest, and unlocked only after
                verified checkout.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-4">
                <a
                  href="#catalog"
                  className="inline-flex h-11 items-center gap-2 whitespace-nowrap shrink-0 rounded-lg bg-blue-600 px-5 text-sm font-semibold text-white transition-colors hover:bg-blue-500"
                >
                  Browse Catalog
                  <ArrowRight className="h-4 w-4" />
                </a>
                <a
                  href="#featured"
                  className="inline-flex h-11 items-center whitespace-nowrap shrink-0 rounded-lg border border-zinc-300 bg-white px-5 text-sm font-medium text-zinc-900 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:bg-[#11141C] dark:text-zinc-100 dark:hover:bg-zinc-800"
                >
                  Featured Picks
                </a>
              </div>

              <p className="mt-8 text-xs text-zinc-500 dark:text-zinc-500">
                {products.length > 0 ? `${products.length} verified listings` : 'Curated catalog'} ·
                Encrypted delivery · Global &amp; regional editions
              </p>
            </div>

            <div className="lg:col-span-6">
              <div className="h-full min-h-[280px] overflow-hidden rounded-2xl border border-zinc-200 bg-zinc-200 dark:border-zinc-800 dark:bg-zinc-900">
                {!heroImageFailed ? (
                  <img
                    src={HERO_IMAGE}
                    alt="NovaKey curated digital gaming cards and licenses"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImageFailed(true)}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full min-h-[320px] flex-col items-center justify-center bg-gradient-to-br from-zinc-800 to-zinc-950 p-8 text-zinc-400">
                    <Package className="mb-3 h-10 w-10" />
                    <span className="text-sm font-medium">NovaKey Digital Catalog</span>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Featured Picks */}
        <section
          id="featured"
          className="border-t border-zinc-200/80 py-16 md:py-20 dark:border-zinc-800/80"
        >
          <div className="mx-auto max-w-6xl px-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 className="font-display text-2xl font-semibold tracking-tight text-zinc-950 sm:text-3xl dark:text-white">
                  Featured picks
                </h2>
                <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
                  Popular wallets, passes, and editions ready for automatic vault allocation.
                </p>
              </div>
              <a
                href="#catalog"
                className="text-sm font-medium text-blue-600 transition-colors hover:text-blue-500 dark:text-blue-400 dark:hover:text-blue-300"
              >
                View full catalog
              </a>
            </div>

            {loading ? (
              <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {[0, 1, 2].map((i) => (
                  <div
                    key={i}
                    className="h-80 animate-pulse rounded-xl border border-zinc-200 bg-zinc-200/60 dark:border-zinc-800 dark:bg-zinc-900"
                  />
                ))}
              </div>
            ) : featuredProducts.length > 0 ? (
              <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {featuredProducts.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    categoryName={getCategoryName(categories, product.categoryId)}
                    currency={currency}
                    onSelect={setSelectedProduct}
                    onAddToCart={handleAddToCart}
                  />
                ))}
              </div>
            ) : null}
          </div>
        </section>

        {/* Full Catalog & Filters */}
        <section
          id="catalog"
          className="border-t border-zinc-200/80 bg-white/60 py-16 md:py-20 dark:border-zinc-800/80 dark:bg-[#0D1017]/60"
        >
          <div className="mx-auto max-w-6xl px-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2
                  id="categories"
                  className="font-display text-2xl font-semibold tracking-tight text-zinc-950 sm:text-3xl dark:text-white"
                >
                  Browse catalog
                </h2>
                <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
                  Filter by category, search titles or regions, and switch display currency anytime.
                </p>
              </div>

              <div className="flex items-center gap-2.5">
                <label htmlFor="store-currency" className="sr-only">
                  Currency
                </label>
                <select
                  id="store-currency"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                  className="h-10 rounded-lg border border-zinc-300 bg-white px-3 text-xs font-medium text-zinc-800 focus:border-blue-500 focus:outline-none dark:border-zinc-700 dark:bg-[#11141C] dark:text-zinc-200"
                >
                  <option value="USD">USD ($)</option>
                  <option value="EUR">EUR (€)</option>
                  <option value="GBP">GBP (£)</option>
                  <option value="KHR">KHR (៛)</option>
                </select>

                <button
                  type="button"
                  onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
                  aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-zinc-300 bg-white text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:bg-[#11141C] dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {/* Search & Sort Toolbar */}
            <div className="mt-8 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
              <div className="relative flex-1 md:max-w-md">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                <label htmlFor="catalog-search" className="sr-only">
                  Search digital products
                </label>
                <input
                  id="catalog-search"
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search games, gift cards, region, SKU..."
                  className="h-11 w-full rounded-lg border border-zinc-300 bg-white pl-10 pr-4 text-sm text-zinc-950 placeholder:text-zinc-400 focus:border-blue-500 focus:outline-none dark:border-zinc-700 dark:bg-[#11141C] dark:text-white dark:placeholder:text-zinc-500"
                />
              </div>

              <div className="flex items-center gap-3">
                <label htmlFor="catalog-sort" className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  Sort
                </label>
                <select
                  id="catalog-sort"
                  value={sortBy}
                  onChange={(e) =>
                    setSortBy(e.target.value as 'featured' | 'price-asc' | 'price-desc')
                  }
                  className="h-10 rounded-lg border border-zinc-300 bg-white px-3 text-xs font-medium text-zinc-800 focus:border-blue-500 focus:outline-none dark:border-zinc-700 dark:bg-[#11141C] dark:text-zinc-200"
                >
                  <option value="featured">Featured first</option>
                  <option value="price-asc">Price: low to high</option>
                  <option value="price-desc">Price: high to low</option>
                </select>
              </div>
            </div>

            {/* Category Tabs */}
            <div
              className="mt-5 flex items-center gap-2 overflow-x-auto pb-2"
              role="tablist"
              aria-label="Filter by product category"
            >
              <button
                type="button"
                role="tab"
                aria-selected={selectedCategory === 'all'}
                onClick={() => setSelectedCategory('all')}
                className={`h-9 whitespace-nowrap shrink-0 rounded-lg px-3.5 text-xs font-medium transition-colors ${
                  selectedCategory === 'all'
                    ? 'bg-blue-600 text-white'
                    : 'border border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-[#11141C] dark:text-zinc-300 dark:hover:bg-zinc-800'
                }`}
              >
                All Products
              </button>
              {activeCategoryTabs.map((category) => (
                <button
                  key={category.id}
                  type="button"
                  role="tab"
                  aria-selected={selectedCategory === category.id}
                  onClick={() => setSelectedCategory(category.id)}
                  className={`h-9 whitespace-nowrap shrink-0 rounded-lg px-3.5 text-xs font-medium transition-colors ${
                    selectedCategory === category.id
                      ? 'bg-blue-600 text-white'
                      : 'border border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-[#11141C] dark:text-zinc-300 dark:hover:bg-zinc-800'
                  }`}
                >
                  {category.name}
                </button>
              ))}
            </div>

            {/* Results */}
            {loadError ? (
              <div
                role="alert"
                className="mt-8 flex flex-col items-center justify-center rounded-xl border border-rose-500/30 bg-rose-500/10 px-6 py-12 text-center"
              >
                <p className="text-sm font-medium text-rose-700 dark:text-rose-200">{loadError}</p>
                <button
                  type="button"
                  onClick={fetchStorefront}
                  className="mt-4 rounded-lg bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950"
                >
                  Retry
                </button>
              </div>
            ) : loading ? (
              <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {[0, 1, 2, 3, 4, 5].map((i) => (
                  <div
                    key={i}
                    className="h-96 animate-pulse rounded-xl border border-zinc-200 bg-zinc-200/60 dark:border-zinc-800 dark:bg-zinc-900"
                  />
                ))}
              </div>
            ) : filteredProducts.length === 0 ? (
              <div className="mt-8 rounded-xl border border-dashed border-zinc-300 px-6 py-14 text-center dark:border-zinc-800">
                <p className="text-sm font-medium text-zinc-900 dark:text-white">
                  No digital goods match your current filters.
                </p>
                <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                  Clear your search term or choose another category.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSelectedCategory('all');
                  }}
                  className="mt-4 rounded-lg border border-zinc-300 bg-white px-4 py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-[#11141C] dark:text-zinc-200"
                >
                  Reset Filters
                </button>
              </div>
            ) : (
              <>
                <p className="mt-6 text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
                  Showing {filteredProducts.length}{' '}
                  {filteredProducts.length === 1 ? 'listing' : 'listings'}
                </p>
                <div className="mt-4 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                  {filteredProducts.map((product) => (
                    <ProductCard
                      key={product.id}
                      product={product}
                      categoryName={getCategoryName(categories, product.categoryId)}
                      currency={currency}
                      onSelect={setSelectedProduct}
                      onAddToCart={handleAddToCart}
                    />
                  ))}
                </div>
              </>
            )}
          </div>
        </section>

        {/* Guarantees & Support */}
        <section
          id="support"
          className="border-t border-zinc-200/80 py-16 md:py-20 dark:border-zinc-800/80"
        >
          <div className="mx-auto max-w-6xl px-6">
            <h2 className="font-display text-2xl font-semibold tracking-tight text-zinc-950 dark:text-white">
              Built for secure digital fulfillment
            </h2>
            <div className="mt-10 grid gap-8 border-t border-zinc-200 pt-10 md:grid-cols-3 dark:border-zinc-800">
              <div>
                <Lock className="h-5 w-5 text-blue-600 dark:text-blue-400" />
                <h3 className="font-display mt-4 text-base font-semibold text-zinc-950 dark:text-white">
                  Encrypted Code Vault
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
                  Every gift card and license key is encrypted with AES-256-GCM at rest and unlocked
                  atomically after verified payment.
                </p>
              </div>
              <div>
                <Globe className="h-5 w-5 text-blue-600 dark:text-blue-400" />
                <h3 className="font-display mt-4 text-base font-semibold text-zinc-950 dark:text-white">
                  Clear Regional Labels
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
                  Each listing states its supported region and currency conversion upfront before
                  you add it to your bag.
                </p>
              </div>
              <div>
                <Headphones className="h-5 w-5 text-blue-600 dark:text-blue-400" />
                <h3 className="font-display mt-4 text-base font-semibold text-zinc-950 dark:text-white">
                  Account &amp; Ticket Support
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
                  Protect purchases with OAuth sign-in, TOTP two-factor auth, active session
                  controls, and order ticket tracking.
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>

      <MarketplaceFooter
        categories={categories}
        currency={currency}
        theme={theme}
        onSelectCategory={(categoryId) => setSelectedCategory(categoryId)}
        onCurrencyChange={setCurrency}
        onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
        onOpenAuth={() => setAuthOpen(true)}
        onOpenVault={() => setVaultOpen(true)}
        onOpenOrders={() => setOrdersOpen(true)}
        onOpenDashboard={() => setDashboardOpen(true)}
        onOpenEnterprise={(nextTab) => {
          setEnterpriseTab(nextTab);
          setEnterpriseOpen(true);
        }}
      />

      {selectedProduct && (
        <ProductDetailModal
          product={selectedProduct}
          categoryName={getCategoryName(categories, selectedProduct.categoryId)}
          currency={currency}
          relatedProducts={relatedProducts}
          isSignedIn={Boolean(signedInUser)}
          onClose={() => setSelectedProduct(null)}
          onAddToCart={handleAddToCart}
          onSelectRelated={(next) => setSelectedProduct(next)}
          onOpenAuth={() => setAuthOpen(true)}
        />
      )}

      <CartDrawer
        open={cartOpen}
        items={cart}
        currency={currency}
        onClose={() => setCartOpen(false)}
        onUpdateQty={handleUpdateQty}
        onRemoveItem={handleRemoveItem}
        onClearCart={handleClearCart}
        onProceedToSignIn={() => {
          setCartOpen(false);
          setAuthOpen(true);
        }}
        onOrderCompleted={fetchStorefront}
        onOpenOrdersVault={() => setOrdersOpen(true)}
        isSignedIn={Boolean(signedInUser)}
      />

      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onAuthChange={setSignedInUser}
      />

      <InventoryEngineModal
        open={vaultOpen}
        onClose={() => setVaultOpen(false)}
        onOpenAuth={() => setAuthOpen(true)}
        onInventoryChanged={fetchStorefront}
        categories={categories}
        products={products}
        currency={currency}
      />

      <OrdersVaultModal
        open={ordersOpen}
        currency={currency}
        onClose={() => setOrdersOpen(false)}
        onOpenAuth={() => setAuthOpen(true)}
        onOrdersChanged={fetchStorefront}
      />

      <CustomerDashboardModal
        open={dashboardOpen}
        currency={currency}
        products={products}
        signedInUser={signedInUser}
        onClose={() => setDashboardOpen(false)}
        onOpenAuth={() => setAuthOpen(true)}
        onOpenOrdersVault={() => setOrdersOpen(true)}
        onAddToCart={handleAddToCart}
      />

      <AdminConsoleModal
        open={enterpriseOpen}
        initialTab={enterpriseTab}
        products={products}
        signedInUser={signedInUser}
        onClose={() => setEnterpriseOpen(false)}
        onOpenAuth={() => setAuthOpen(true)}
        onStoreChanged={fetchStorefront}
      />

      {toastText && (
        <div
          role="status"
          className="fixed bottom-6 right-6 z-40 rounded-lg border border-zinc-200 bg-zinc-950 px-4 py-3 text-xs font-medium text-white dark:border-zinc-700 dark:bg-white dark:text-zinc-950"
        >
          {toastText}
        </div>
      )}
    </div>
  );
}
