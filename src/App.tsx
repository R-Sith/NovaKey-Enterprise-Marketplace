/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Globe,
  Headphones,
  Lock,
  Search,
} from 'lucide-react';
import { AdminConsoleModal, type EnterpriseTab } from './components/AdminConsoleModal';
import { AuthModal } from './components/AuthModal';
import { CartDrawer } from './components/CartDrawer';
import { CustomerDashboardModal } from './components/CustomerDashboardModal';
import { HeroShowcase } from './components/HeroShowcase';
import { InventoryEngineModal } from './components/InventoryEngineModal';
import { MarketplaceFooter } from './components/MarketplaceFooter';
import { OrdersVaultModal } from './components/OrdersVaultModal';
import { ProductCard } from './components/ProductCard';
import { ProductDetailModal } from './components/ProductDetailModal';
import { SeasonalEffectsOverlay } from './components/SeasonalEffectsOverlay';
import { SpotlightBannerRow } from './components/SpotlightBannerRow';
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
import {
  filterAndSortProducts,
  pickTrendingProducts,
  type CampaignAction,
  type SortOption,
} from './utils/storefrontLayout';
import {
  getSeasonalEventById,
  isSeasonalEventId,
  type SeasonalEventId,
} from './utils/seasonalEvents';
import { hasStaffAccess, type SignedInUser } from './utils/roles';

const STORAGE_CART_KEY = 'novakey_cart_v1';
const STORAGE_THEME_KEY = 'novakey_theme_v1';
const STORAGE_CURRENCY_KEY = 'novakey_currency_v1';
const STORAGE_EVENT_KEY = 'novakey_active_event_v1';
const STORAGE_EFFECTS_KEY = 'novakey_effects_v1';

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

function loadInitialEventId(): SeasonalEventId {
  try {
    const saved = window.localStorage.getItem(STORAGE_EVENT_KEY);
    if (isSeasonalEventId(saved)) return saved;
  } catch {
    // ignore storage errors
  }
  return 'christmas';
}

function loadInitialEffectsEnabled(): boolean {
  try {
    const saved = window.localStorage.getItem(STORAGE_EFFECTS_KEY);
    if (saved === '0') return false;
  } catch {
    // ignore storage errors
  }
  return true;
}

export default function App() {
  const [products, setProducts] = useState<MarketplaceProduct[]>([]);
  const [categories, setCategories] = useState<MarketplaceCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [theme, setTheme] = useState<'dark' | 'light'>(loadInitialTheme);
  const [currency, setCurrency] = useState<CurrencyCode>(loadInitialCurrency);
  const [activeEventId, setActiveEventId] = useState<SeasonalEventId>(loadInitialEventId);
  const [effectsEnabled, setEffectsEnabled] = useState<boolean>(loadInitialEffectsEnabled);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [sortBy, setSortBy] = useState<SortOption>('featured');

  const [cart, setCart] = useState<CartItem[]>(loadInitialCart);
  const [selectedProduct, setSelectedProduct] = useState<MarketplaceProduct | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [vaultOpen, setVaultOpen] = useState(false);
  const [ordersOpen, setOrdersOpen] = useState(false);
  const [dashboardOpen, setDashboardOpen] = useState(false);
  const [enterpriseOpen, setEnterpriseOpen] = useState(false);
  const [enterpriseTab, setEnterpriseTab] = useState<EnterpriseTab>('admin');
  const [signedInUser, setSignedInUser] = useState<SignedInUser | null>(null);
  const [toastText, setToastText] = useState<string | null>(null);

  const isStaff = useMemo(() => hasStaffAccess(signedInUser?.roles), [signedInUser]);
  const activeEvent = useMemo(() => getSeasonalEventById(activeEventId), [activeEventId]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_EVENT_KEY, activeEventId);
    } catch {
      // ignore storage errors
    }
  }, [activeEventId]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_EFFECTS_KEY, effectsEnabled ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }, [effectsEnabled]);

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

  const refreshAuthStatus = useCallback(() => {
    fetch('/api/v1/auth/status', { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            authenticated?: boolean;
            user?: { username: string; email: string; roles?: string[] } | null;
          } | null,
        ) => {
          if (data?.authenticated && data.user) {
            setSignedInUser({
              username: data.user.username,
              email: data.user.email,
              roles: data.user.roles ?? [],
            });
          } else {
            setSignedInUser(null);
          }
        },
      )
      .catch(() => undefined);
  }, []);

  // Direct owner/staff entry via /admin, #admin, or ?admin=1 keeps admin links hidden from customers.
  useEffect(() => {
    const isAdminRoute =
      window.location.pathname === '/admin' ||
      window.location.pathname === '/admin/' ||
      window.location.hash === '#admin' ||
      new URLSearchParams(window.location.search).get('admin') === '1';
    if (isAdminRoute) {
      setEnterpriseTab('admin');
      setEnterpriseOpen(true);
    }
    const handleHashChange = () => {
      if (window.location.hash === '#admin') {
        setEnterpriseTab('admin');
        setEnterpriseOpen(true);
      }
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  useEffect(() => {
    fetchStorefront();
    refreshAuthStatus();

    fetch('/api/v1/store/theme', { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { storeSettings?: { activeEventId?: string } } | null) => {
        const nextEvent = data?.storeSettings?.activeEventId;
        if (isSeasonalEventId(nextEvent)) {
          setActiveEventId(nextEvent);
        }
      })
      .catch(() => undefined);
  }, [fetchStorefront, refreshAuthStatus]);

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

  const trendingProducts = useMemo(() => pickTrendingProducts(products, 3), [products]);

  const filteredProducts = useMemo(
    () => filterAndSortProducts(products, categories, { selectedCategory, searchQuery, sortBy }),
    [products, categories, selectedCategory, searchQuery, sortBy],
  );

  const scrollToSection = useCallback((sectionId: string) => {
    const target = document.getElementById(sectionId);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);

  const handleSelectCategory = useCallback(
    (categoryId: string, shouldScroll = false) => {
      setSelectedCategory(categoryId);
      if (shouldScroll) {
        scrollToSection('catalog');
      }
    },
    [scrollToSection],
  );

  const handleCampaignAction = useCallback(
    (action: CampaignAction) => {
      if (action.kind === 'product') {
        const match = products.find((p) => p.id === action.productId);
        if (match) {
          setSelectedProduct(match);
          return;
        }
        scrollToSection('catalog');
        return;
      }
      if (action.kind === 'category') {
        setSelectedCategory(action.categoryId);
        setSearchQuery('');
        scrollToSection('catalog');
        return;
      }
      if (action.kind === 'search') {
        setSelectedCategory('all');
        setSearchQuery(action.query);
        scrollToSection('catalog');
        return;
      }
      scrollToSection(action.sectionId);
    },
    [products, scrollToSection],
  );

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
      className="min-h-screen bg-[#F5F6F8] text-zinc-950 transition-colors dark:bg-[#0C0E14] dark:text-zinc-100"
    >
      <SeasonalEffectsOverlay eventId={activeEventId} enabled={effectsEnabled} />
      <StoreHeader
        activeEvent={activeEvent}
        categories={activeCategoryTabs}
        selectedCategory={selectedCategory}
        searchQuery={searchQuery}
        currency={currency}
        cartCount={cartTotals.itemCount}
        signedInUser={signedInUser}
        isStaff={isStaff}
        effectsEnabled={effectsEnabled}
        onToggleEffects={() => {
          setEffectsEnabled((prev) => {
            const next = !prev;
            setToastText(next ? 'Seasonal effects turned on' : 'Seasonal effects turned off');
            return next;
          });
        }}
        onSearchChange={setSearchQuery}
        onSearchSubmit={() => scrollToSection('catalog')}
        onSelectCategory={handleSelectCategory}
        onCurrencyChange={setCurrency}
        onTriggerAction={handleCampaignAction}
        onOpenCart={() => setCartOpen(true)}
        onOpenAuthModal={(mode) => {
          setAuthMode(mode);
          setAuthOpen(true);
        }}
        onOpenDashboard={() => setDashboardOpen(true)}
        onOpenOrders={() => setOrdersOpen(true)}
        onOpenVault={() => setVaultOpen(true)}
        onOpenReseller={() => {
          setEnterpriseTab('reseller');
          setEnterpriseOpen(true);
        }}
        onOpenAdminEvents={() => {
          setEnterpriseTab('events');
          setEnterpriseOpen(true);
        }}
        onSignedOut={() => {
          setSignedInUser(null);
          setToastText('Signed out');
        }}
        onOAuthSuccess={() => {
          refreshAuthStatus();
          setToastText('Signed in successfully');
        }}
      />

      <main>
        <HeroShowcase
          activeEvent={activeEvent}
          onTriggerAction={handleCampaignAction}
        />

        {/* Trending & Best Sellers */}
        <section
          id="trending"
          className="py-14 md:py-16"
        >
          <div className="mx-auto max-w-[1240px] px-4 sm:px-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 className="font-display text-2xl font-bold tracking-tight text-zinc-950 sm:text-3xl dark:text-white">
                  Trending keys &amp; top deals
                </h2>
                <p className="mt-1.5 text-sm text-zinc-600 dark:text-zinc-400">
                  Best-selling Steam wallets, PC game editions, and console passes ready to unlock.
                </p>
              </div>
              <a
                href="#catalog"
                className="text-sm font-semibold text-orange-600 transition-colors hover:text-orange-500 dark:text-orange-400 dark:hover:text-orange-300"
              >
                See all listings
              </a>
            </div>

            {loading ? (
              <div className="mt-7 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {[0, 1, 2].map((i) => (
                  <div
                    key={i}
                    className="h-80 animate-pulse rounded-xl border border-zinc-200 bg-zinc-200/60 dark:border-zinc-800 dark:bg-zinc-900"
                  />
                ))}
              </div>
            ) : trendingProducts.length > 0 ? (
              <div className="mt-7 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {trendingProducts.map((product) => (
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

        {/* Vice Coast Poster Spotlight + Gift Cards Banner */}
        <div id="spotlight">
          <SpotlightBannerRow onTriggerAction={handleCampaignAction} />
        </div>

        {/* Full Catalog & Filters */}
        <section
          id="catalog"
          className="border-t border-zinc-200/80 bg-white/70 py-14 md:py-16 dark:border-zinc-800/80 dark:bg-[#10131B]"
        >
          <div className="mx-auto max-w-[1240px] px-4 sm:px-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2
                  id="categories"
                  className="font-display text-2xl font-bold tracking-tight text-zinc-950 sm:text-3xl dark:text-white"
                >
                  Browse full marketplace
                </h2>
                <p className="mt-1.5 text-sm text-zinc-600 dark:text-zinc-400">
                  Filter by platform, search titles or region codes, and sort by biggest savings.
                </p>
              </div>

              <div className="flex items-center gap-3">
                <label
                  htmlFor="catalog-sort"
                  className="text-xs font-medium text-zinc-500 dark:text-zinc-400"
                >
                  Sort
                </label>
                <select
                  id="catalog-sort"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortOption)}
                  className="h-10 rounded-lg border border-zinc-300 bg-white px-3 text-xs font-semibold text-zinc-800 focus:border-orange-500 focus:outline-none dark:border-zinc-700 dark:bg-[#141821] dark:text-zinc-200"
                >
                  <option value="featured">Featured first</option>
                  <option value="discount">Biggest discount</option>
                  <option value="price-asc">Price: low to high</option>
                  <option value="price-desc">Price: high to low</option>
                </select>
              </div>
            </div>

            {/* Secondary Search + Category Tabs */}
            <div className="mt-7 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
              <div className="relative flex-1 md:max-w-md">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                <label htmlFor="catalog-search" className="sr-only">
                  Filter marketplace listings
                </label>
                <input
                  id="catalog-search"
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter by title, region, or SKU..."
                  className="h-10 w-full rounded-lg border border-zinc-300 bg-white pl-10 pr-4 text-sm text-zinc-950 placeholder:text-zinc-400 focus:border-orange-500 focus:outline-none dark:border-zinc-700 dark:bg-[#141821] dark:text-white dark:placeholder:text-zinc-500"
                />
              </div>

              <div
                className="flex items-center gap-2 overflow-x-auto pb-1"
                role="tablist"
                aria-label="Filter by product category"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={selectedCategory === 'all'}
                  onClick={() => setSelectedCategory('all')}
                  className={`h-9 whitespace-nowrap shrink-0 rounded-lg px-3.5 text-xs font-semibold transition-colors ${
                    selectedCategory === 'all'
                      ? 'bg-orange-500 text-white'
                      : 'border border-zinc-300 bg-white text-zinc-700 hover:border-orange-500/40 dark:border-zinc-700 dark:bg-[#141821] dark:text-zinc-300 dark:hover:text-white'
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
                    className={`h-9 whitespace-nowrap shrink-0 rounded-lg px-3.5 text-xs font-semibold transition-colors ${
                      selectedCategory === category.id
                        ? 'bg-orange-500 text-white'
                        : 'border border-zinc-300 bg-white text-zinc-700 hover:border-orange-500/40 dark:border-zinc-700 dark:bg-[#141821] dark:text-zinc-300 dark:hover:text-white'
                    }`}
                  >
                    {category.name}
                  </button>
                ))}
              </div>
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
                  className="mt-4 rounded-lg border border-zinc-300 bg-white px-4 py-2 text-xs font-semibold text-zinc-800 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-[#141821] dark:text-zinc-200"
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
          className="border-t border-zinc-200/80 py-14 md:py-16 dark:border-zinc-800/80"
        >
          <div className="mx-auto max-w-[1240px] px-4 sm:px-6">
            <h2 className="font-display text-2xl font-bold tracking-tight text-zinc-950 dark:text-white">
              Verified digital fulfillment on every order
            </h2>
            <div className="mt-8 grid gap-8 border-t border-zinc-200 pt-8 md:grid-cols-3 dark:border-zinc-800">
              <div>
                <Lock className="h-5 w-5 text-orange-500" />
                <h3 className="font-display mt-3.5 text-base font-bold text-zinc-950 dark:text-white">
                  Encrypted Code Vault
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
                  Every gift card and license key is encrypted with AES-256-GCM at rest and unlocked
                  atomically after verified payment.
                </p>
              </div>
              <div>
                <Globe className="h-5 w-5 text-orange-500" />
                <h3 className="font-display mt-3.5 text-base font-bold text-zinc-950 dark:text-white">
                  Clear Regional Labels
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
                  Each listing states its supported region and currency conversion upfront before
                  you add it to your bag.
                </p>
              </div>
              <div>
                <Headphones className="h-5 w-5 text-orange-500" />
                <h3 className="font-display mt-3.5 text-base font-bold text-zinc-950 dark:text-white">
                  Account &amp; Ticket Support
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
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
        isStaff={isStaff}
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
        initialMode={authMode}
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
        activeEventId={activeEventId}
        products={products}
        categories={categories}
        signedInUser={signedInUser}
        onClose={() => setEnterpriseOpen(false)}
        onOpenAuth={() => {
          setAuthMode('login');
          setAuthOpen(true);
        }}
        onOpenVault={() => setVaultOpen(true)}
        onStoreChanged={fetchStorefront}
        onEventPreview={(nextEventId) => {
          setActiveEventId(nextEventId);
          setToastText(`Switched event theme to ${getSeasonalEventById(nextEventId).name}`);
        }}
        onRolesChanged={(nextRoles) => {
          setSignedInUser((prev) => (prev ? { ...prev, roles: nextRoles } : prev));
        }}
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
