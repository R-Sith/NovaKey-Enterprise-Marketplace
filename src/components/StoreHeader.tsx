import { useState } from 'react';
import {
  Gamepad2,
  Gift,
  Heart,
  Monitor,
  Percent,
  Repeat,
  Search,
  ShoppingCart,
  Snowflake,
  Star,
  Store,
  User,
  X,
} from 'lucide-react';
import type { CurrencyCode, MarketplaceCategory } from '../utils/catalog';
import type { SeasonalEventTheme } from '../utils/seasonalEvents';
import type { CampaignAction } from '../utils/storefrontLayout';
import { G2AAccountMenu } from './G2AAccountMenu';
import { BRAND_LOGOS } from './BrandVisuals';

interface StoreHeaderProps {
  activeEvent: SeasonalEventTheme;
  categories: MarketplaceCategory[];
  selectedCategory: string;
  searchQuery: string;
  currency: CurrencyCode;
  cartCount: number;
  signedInUser: { username: string; email: string } | null;
  isStaff: boolean;
  effectsEnabled: boolean;
  onToggleEffects: () => void;
  onSearchChange: (value: string) => void;
  onSearchSubmit: () => void;
  onSelectCategory: (categoryId: string, scrollToCatalog?: boolean) => void;
  onCurrencyChange: (currency: CurrencyCode) => void;
  onTriggerAction: (action: CampaignAction) => void;
  onOpenCart: () => void;
  onOpenAuthModal: (mode: 'login' | 'register') => void;
  onOpenDashboard: () => void;
  onOpenOrders: () => void;
  onOpenVault: () => void;
  onOpenReseller: () => void;
  onOpenAdminEvents: () => void;
  onSignedOut: () => void;
  onOAuthSuccess: () => void;
}

export function StoreHeader({
  activeEvent,
  categories,
  selectedCategory,
  searchQuery,
  currency,
  cartCount,
  signedInUser,
  isStaff,
  effectsEnabled,
  onToggleEffects,
  onSearchChange,
  onSearchSubmit,
  onSelectCategory,
  onCurrencyChange,
  onTriggerAction,
  onOpenCart,
  onOpenAuthModal,
  onOpenDashboard,
  onOpenOrders,
  onOpenVault,
  onOpenReseller,
  onOpenAdminEvents,
  onSignedOut,
  onOAuthSuccess,
}: StoreHeaderProps) {
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [showPromoStrip, setShowPromoStrip] = useState(true);

  return (
    <div className="sticky top-0 z-30">
      {/* Full-width seasonal top promo banner matching G2A Image 2 */}
      {showPromoStrip && (
        <div className={`relative w-full text-white ${activeEvent.promoStrip.bgClass}`}>
          <div className="mx-auto flex h-9 max-w-[1360px] items-center justify-center gap-3 px-10 text-xs sm:text-sm">
            <button
              type="button"
              onClick={() => onTriggerAction(activeEvent.promoStrip.action)}
              className="flex items-center gap-2 truncate whitespace-nowrap font-bold tracking-wide transition-opacity hover:opacity-90"
            >
              {activeEvent.promoStrip.prefix.toUpperCase().includes('XBOX') && (
                <img
                  src={BRAND_LOGOS.xboxWhite}
                  alt="Xbox"
                  className="h-4 w-4 shrink-0 object-contain"
                />
              )}
              <span className="hidden opacity-90 sm:inline">{activeEvent.promoStrip.prefix}</span>
              <span className="uppercase">{activeEvent.promoStrip.highlight}</span>
              <span
                className={`rounded px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums ${activeEvent.promoStrip.badgeClass}`}
              >
                {activeEvent.promoStrip.badge}
              </span>
            </button>
          </div>
          <button
            type="button"
            onClick={() => setShowPromoStrip(false)}
            aria-label="Dismiss promotional banner"
            className="absolute right-3 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-white/80 hover:bg-white/15 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Solid black G2A main header */}
      <header className="border-b border-zinc-800/90 bg-[#0B0D11] text-white">
        <div className="mx-auto flex max-w-[1360px] items-center justify-between gap-3 px-4 py-3 sm:gap-5 sm:px-6">
          {/* Logo */}
          <a
            href="#top"
            className="font-display whitespace-nowrap shrink-0 text-2xl font-extrabold tracking-tight"
          >
            <span className="text-[#FF6B00]">Nova</span>
            <span className="text-[#1472FF]">Key</span>
          </a>

          {/* Pill-shaped G2A search bar (desktop/tablet) */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onSearchSubmit();
            }}
            className="hidden flex-1 max-w-2xl items-center overflow-hidden rounded-full bg-white text-zinc-900 shadow-sm md:flex"
          >
            <label htmlFor="g2a-header-search" className="sr-only">
              What are you looking for?
            </label>
            <input
              id="g2a-header-search"
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="What are you looking for?"
              className="h-10 flex-1 bg-transparent pl-5 pr-3 text-sm text-zinc-900 placeholder:text-zinc-500 focus:outline-none"
            />
            <span className="h-5 w-px bg-zinc-200" aria-hidden="true" />
            <label htmlFor="g2a-header-category" className="sr-only">
              Select category
            </label>
            <select
              id="g2a-header-category"
              value={selectedCategory}
              onChange={(e) => onSelectCategory(e.target.value, true)}
              className="h-10 max-w-[150px] bg-transparent px-3 text-xs font-medium text-zinc-700 focus:outline-none"
            >
              <option value="all">All categories</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
            <button
              type="submit"
              aria-label="Search marketplace"
              className="inline-flex h-10 w-12 shrink-0 items-center justify-center bg-[#1472FF] text-white transition-colors hover:bg-[#0D5CE0]"
            >
              <Search className="h-4 w-4" />
            </button>
          </form>

          {/* Right action cluster */}
          <div className="flex items-center gap-2 shrink-0 sm:gap-2.5">
            <label htmlFor="header-currency" className="sr-only">
              Currency
            </label>
            <select
              id="header-currency"
              value={currency}
              onChange={(e) => onCurrencyChange(e.target.value as CurrencyCode)}
              className="hidden h-9 rounded-full border border-zinc-700 bg-[#151820] px-3 text-xs font-semibold text-zinc-100 focus:border-[#1472FF] focus:outline-none sm:block"
            >
              <option value="USD">EN / USD</option>
              <option value="EUR">EN / EUR</option>
              <option value="GBP">EN / GBP</option>
              <option value="KHR">EN / KHR</option>
            </select>

            {/* Sign in / Register dropdown trigger */}
            <div className="relative">
              <button
                type="button"
                data-account-trigger="true"
                onClick={() => setAccountMenuOpen((prev) => !prev)}
                aria-expanded={accountMenuOpen}
                aria-haspopup="dialog"
                className="inline-flex h-10 items-center gap-2 rounded-full border border-zinc-700/80 bg-[#151820] px-3 text-left transition-colors hover:border-zinc-500"
              >
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-zinc-800 text-zinc-200">
                  <User className="h-4 w-4" />
                </span>
                <span className="hidden leading-tight sm:block">
                  {signedInUser ? (
                    <span className="block max-w-[96px] truncate text-xs font-semibold text-white">
                      {signedInUser.username}
                    </span>
                  ) : (
                    <>
                      <span className="block text-[11px] font-semibold text-white">Sign in</span>
                      <span className="block text-[10px] text-zinc-400">Register</span>
                    </>
                  )}
                </span>
              </button>

              <G2AAccountMenu
                open={accountMenuOpen}
                signedInUser={signedInUser}
                isStaff={isStaff}
                onClose={() => setAccountMenuOpen(false)}
                onOpenAuthModal={onOpenAuthModal}
                onOpenDashboard={onOpenDashboard}
                onOpenOrders={onOpenOrders}
                onOpenVault={onOpenVault}
                onOpenAdminEvents={onOpenAdminEvents}
                onSignedOut={onSignedOut}
                onOAuthSuccess={onOAuthSuccess}
              />
            </div>

            <button
              type="button"
              onClick={onToggleEffects}
              aria-label={effectsEnabled ? 'Turn off seasonal effects' : 'Turn on seasonal effects'}
              title={effectsEnabled ? 'Effects On' : 'Effects Off'}
              className={`inline-flex h-10 w-10 items-center justify-center rounded-full border transition-colors ${
                effectsEnabled
                  ? 'border-sky-500/60 bg-sky-500/15 text-sky-300 hover:bg-sky-500/25'
                  : 'border-zinc-700/80 bg-[#151820] text-zinc-400 hover:border-zinc-500 hover:text-white'
              }`}
            >
              <Snowflake className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={onOpenDashboard}
              aria-label="Open wishlist and dashboard"
              className="hidden h-10 w-10 items-center justify-center rounded-full border border-zinc-700/80 bg-[#151820] text-zinc-200 transition-colors hover:border-zinc-500 hover:text-white sm:inline-flex"
            >
              <Heart className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={onOpenCart}
              aria-label={`Shopping bag with ${cartCount} items`}
              className="relative inline-flex h-10 w-10 items-center justify-center rounded-full border border-zinc-700/80 bg-[#151820] text-zinc-100 transition-colors hover:border-zinc-500 hover:text-white"
            >
              <ShoppingCart className="h-4 w-4" />
              {cartCount > 0 && (
                <span className="absolute -right-1 -top-1 inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#1472FF] px-1 font-mono text-[10px] font-bold tabular-nums text-white">
                  {cartCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Mobile search row */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSearchSubmit();
          }}
          className="px-4 pb-2 md:hidden"
        >
          <div className="flex items-center overflow-hidden rounded-full bg-white">
            <label htmlFor="g2a-mobile-search" className="sr-only">
              Search games and gift cards
            </label>
            <input
              id="g2a-mobile-search"
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="What are you looking for?"
              className="h-10 flex-1 bg-transparent pl-4 pr-2 text-sm text-zinc-900 placeholder:text-zinc-500 focus:outline-none"
            />
            <button
              type="submit"
              aria-label="Search marketplace"
              className="inline-flex h-10 w-11 shrink-0 items-center justify-center bg-[#1472FF] text-white"
            >
              <Search className="h-4 w-4" />
            </button>
          </div>
        </form>

        {/* Mobile scrollable quick category & events bar for phone browsers */}
        <nav
          aria-label="Mobile quick categories"
          className="flex items-center gap-2 overflow-x-auto border-t border-zinc-800/70 bg-[#10131A] px-4 py-2 text-xs font-medium text-zinc-200 md:hidden"
        >
          <button
            type="button"
            onClick={() => onSelectCategory('cat_steam_keys', true)}
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-zinc-800/80 px-3 py-1.5 whitespace-nowrap"
          >
            <Gamepad2 className="h-3.5 w-3.5 text-zinc-400" />
            Gaming
          </button>
          <button
            type="button"
            onClick={() => onSelectCategory('cat_steam_wallet', true)}
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-zinc-800/80 px-3 py-1.5 whitespace-nowrap"
          >
            <Gift className="h-3.5 w-3.5 text-zinc-400" />
            Gifts
          </button>
          <button
            type="button"
            onClick={() => onSelectCategory('cat_xbox', true)}
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-zinc-800/80 px-3 py-1.5 whitespace-nowrap"
          >
            <Repeat className="h-3.5 w-3.5 text-zinc-400" />
            Passes
          </button>
          <a
            href="#top"
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-400/40 bg-amber-500/10 px-3 py-1.5 font-semibold text-amber-300 whitespace-nowrap"
          >
            <Star className="h-3.5 w-3.5" />
            {activeEvent.navLabel}
          </a>
          <a
            href="#trending"
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-red-600/90 px-3 py-1.5 font-bold text-white whitespace-nowrap"
          >
            HOT
          </a>
          <button
            type="button"
            onClick={onOpenReseller}
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#6D28D9] px-3 py-1.5 font-semibold text-white whitespace-nowrap"
          >
            <Store className="h-3.5 w-3.5" />
            Reseller
          </button>
        </nav>

        {/* Secondary icon navigation strip matching G2A Image 2 */}
        <nav
          aria-label="Marketplace categories"
          className="hidden border-t border-zinc-800/70 bg-[#10131A] md:block"
        >
          <div className="mx-auto flex max-w-[1360px] items-center justify-between gap-4 px-6 py-2">
            <div className="flex items-center gap-5 overflow-x-auto text-xs font-medium text-zinc-200">
              <button
                type="button"
                onClick={() => onSelectCategory('cat_steam_keys', true)}
                className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors hover:text-white"
              >
                <Gamepad2 className="h-3.5 w-3.5 text-zinc-400" />
                Gaming
              </button>
              <button
                type="button"
                onClick={() => onSelectCategory('cat_software', true)}
                className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors hover:text-white"
              >
                <Monitor className="h-3.5 w-3.5 text-zinc-400" />
                Software
              </button>
              <button
                type="button"
                onClick={() => onSelectCategory('cat_xbox', true)}
                className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors hover:text-white"
              >
                <Repeat className="h-3.5 w-3.5 text-zinc-400" />
                Subscriptions
              </button>
              <button
                type="button"
                onClick={() => onSelectCategory('cat_steam_wallet', true)}
                className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors hover:text-white"
              >
                <Gift className="h-3.5 w-3.5 text-zinc-400" />
                Gift cards
              </button>
              <a
                href="#top"
                className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 font-semibold text-amber-300 transition-colors hover:text-amber-200"
              >
                <Star className="h-3.5 w-3.5" />
                {activeEvent.navLabel}
              </a>
              <a
                href="#trending"
                className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors hover:text-white"
              >
                <Percent className="h-3.5 w-3.5 text-zinc-400" />
                Best Deals
                <span className="rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                  HOT
                </span>
              </a>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {isStaff && (
                <button
                  type="button"
                  onClick={onOpenAdminEvents}
                  className="whitespace-nowrap rounded-full border border-zinc-700 px-3 py-1 text-[11px] font-semibold text-zinc-200 transition-colors hover:border-amber-400 hover:text-amber-300"
                >
                  Manage Events
                </button>
              )}
              <button
                type="button"
                onClick={onOpenReseller}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-[#6D28D9] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#5B21B6]"
              >
                <Store className="h-3.5 w-3.5" />
                Reseller Hub
              </button>
            </div>
          </div>
        </nav>
      </header>
    </div>
  );
}
