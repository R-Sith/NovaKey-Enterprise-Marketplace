import { useEffect, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, Moon, Search, Sun } from 'lucide-react';
import type { CurrencyCode, MarketplaceCategory } from '../utils/catalog';
import {
  HERO_CAMPAIGNS,
  SIDE_AD_BANNERS,
  getNextSlideIndex,
  type CampaignAction,
} from '../utils/storefrontLayout';

interface HeroShowcaseProps {
  categories: MarketplaceCategory[];
  selectedCategory: string;
  searchQuery: string;
  currency: CurrencyCode;
  theme: 'dark' | 'light';
  onSearchChange: (value: string) => void;
  onSearchSubmit: () => void;
  onSelectCategory: (categoryId: string, scrollToCatalog?: boolean) => void;
  onCurrencyChange: (currency: CurrencyCode) => void;
  onToggleTheme: () => void;
  onTriggerAction: (action: CampaignAction) => void;
}

export function HeroShowcase({
  categories,
  selectedCategory,
  searchQuery,
  currency,
  theme,
  onSearchChange,
  onSearchSubmit,
  onSelectCategory,
  onCurrencyChange,
  onToggleTheme,
  onTriggerAction,
}: HeroShowcaseProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [isPaused, setIsPaused] = useState(false);

  const activeSlide = HERO_CAMPAIGNS[activeIndex] ?? HERO_CAMPAIGNS[0];

  useEffect(() => {
    if (isPaused) return;
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => getNextSlideIndex(prev, 1, HERO_CAMPAIGNS.length));
    }, 6500);
    return () => window.clearInterval(timer);
  }, [isPaused]);

  const markFailed = (key: string) => {
    setFailedImages((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  };

  return (
    <section className="border-b border-zinc-200/80 bg-white dark:border-zinc-800/80 dark:bg-[#0C0E14]">
      {/* G2A-style search + currency/theme strip inside main */}
      <div className="mx-auto max-w-[1240px] px-4 pt-5 sm:px-6">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSearchSubmit();
          }}
          className="flex flex-wrap items-center gap-3 md:flex-nowrap"
        >
          <div className="relative flex-1 min-w-[220px]">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
            <label htmlFor="hero-marketplace-search" className="sr-only">
              Search games, gift cards, software, and regions
            </label>
            <input
              id="hero-marketplace-search"
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search Steam keys, gift cards, PlayStation, Xbox, software..."
              className="h-11 w-full rounded-lg border border-zinc-300 bg-zinc-50 pl-10 pr-24 text-sm text-zinc-950 placeholder:text-zinc-500 transition-colors focus:border-orange-500 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-[#141821] dark:text-white dark:placeholder:text-zinc-500 dark:focus:border-orange-500 dark:focus:bg-[#171C27]"
            />
            <button
              type="submit"
              className="absolute right-1.5 top-1/2 inline-flex h-8 -translate-y-1/2 items-center whitespace-nowrap rounded-md bg-orange-500 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-orange-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
            >
              Search
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <label htmlFor="hero-currency-select" className="sr-only">
              Display currency
            </label>
            <select
              id="hero-currency-select"
              value={currency}
              onChange={(e) => onCurrencyChange(e.target.value as CurrencyCode)}
              className="h-11 rounded-lg border border-zinc-300 bg-zinc-50 px-3 text-xs font-semibold text-zinc-800 focus:border-orange-500 focus:outline-none dark:border-zinc-800 dark:bg-[#141821] dark:text-zinc-200"
            >
              <option value="USD">USD ($)</option>
              <option value="EUR">EUR (€)</option>
              <option value="GBP">GBP (£)</option>
              <option value="KHR">KHR (៛)</option>
            </select>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-zinc-300 bg-zinc-50 text-zinc-700 transition-colors hover:border-orange-500/50 hover:text-zinc-950 dark:border-zinc-800 dark:bg-[#141821] dark:text-zinc-200 dark:hover:border-orange-500/50 dark:hover:text-white"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </form>
      </div>

      {/* Asymmetric Campaign Banner Grid (G2A Style) */}
      <div
        className="mx-auto max-w-[1240px] px-4 pb-6 pt-5 sm:px-6"
        onMouseEnter={() => setIsPaused(true)}
        onMouseLeave={() => setIsPaused(false)}
      >
        <div className="grid items-stretch gap-4 lg:grid-cols-12">
          {/* Primary Hero Ad Carousel */}
          <div className="relative flex min-h-[360px] flex-col justify-between overflow-hidden rounded-xl bg-zinc-900 sm:min-h-[410px] lg:col-span-8 lg:min-h-[440px]">
            {!failedImages[activeSlide.id] ? (
              <img
                key={activeSlide.id}
                src={activeSlide.imageUrl}
                alt={activeSlide.imageAlt}
                referrerPolicy="no-referrer"
                onError={() => markFailed(activeSlide.id)}
                className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 ease-out"
              />
            ) : (
              <div className="absolute inset-0 h-full w-full bg-gradient-to-br from-orange-950 via-zinc-900 to-zinc-950" />
            )}

            {/* Measured dark contrast scrim */}
            <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-black/20" />
            <div className="absolute inset-0 bg-gradient-to-r from-black/75 via-black/30 to-transparent" />

            {/* Carousel prev/next in flow so they never overlap text on mobile */}
            <div className="relative z-10 flex items-center justify-end gap-2 p-4 sm:p-5">
              <button
                type="button"
                aria-label="Previous featured ad"
                onClick={() =>
                  setActiveIndex((prev) => getNextSlideIndex(prev, -1, HERO_CAMPAIGNS.length))
                }
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/20 bg-black/45 text-white backdrop-blur-sm transition-colors hover:bg-black/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Next featured ad"
                onClick={() =>
                  setActiveIndex((prev) => getNextSlideIndex(prev, 1, HERO_CAMPAIGNS.length))
                }
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/20 bg-black/45 text-white backdrop-blur-sm transition-colors hover:bg-black/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {/* Slide Content */}
            <div className="relative z-10 mt-auto p-6 pt-10 sm:p-8 lg:p-10">
              <p className="text-xs font-semibold tracking-wide text-orange-300">
                {activeSlide.kicker}
              </p>
              <h1 className="font-display mt-2.5 max-w-2xl text-balance text-2xl font-bold leading-[1.1] tracking-tight text-white sm:text-4xl lg:text-[2.65rem]">
                {activeSlide.title}
              </h1>
              <p className="mt-3 max-w-xl text-sm leading-relaxed text-zinc-200 sm:text-base">
                {activeSlide.subtitle}
              </p>

              <div className="mt-6 flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={() => onTriggerAction(activeSlide.action)}
                  className="inline-flex h-11 items-center gap-2 whitespace-nowrap shrink-0 rounded-lg bg-orange-500 px-5 text-sm font-semibold text-white transition-colors hover:bg-orange-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400"
                >
                  {activeSlide.ctaLabel}
                  <ArrowRight className="h-4 w-4" />
                </button>
                <span className="font-mono text-xs font-medium tabular-nums text-zinc-200">
                  {activeSlide.priceNote}
                </span>
              </div>

              {/* Slide selector bars */}
              <div className="mt-6 flex items-center gap-2" role="tablist" aria-label="Featured promotions">
                {HERO_CAMPAIGNS.map((slide, idx) => {
                  const isActive = idx === activeIndex;
                  return (
                    <button
                      key={slide.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      aria-label={`Show promotion ${idx + 1}: ${slide.title}`}
                      onClick={() => setActiveIndex(idx)}
                      className={`h-1.5 rounded-full transition-all duration-200 ${
                        isActive ? 'w-10 bg-orange-500' : 'w-5 bg-white/40 hover:bg-white/70'
                      }`}
                    />
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right-side Stacked Promo Ads */}
          <div className="grid gap-4 sm:grid-cols-2 lg:col-span-4 lg:grid-cols-1">
            {SIDE_AD_BANNERS.map((banner) => (
              <button
                key={banner.id}
                type="button"
                onClick={() => onTriggerAction(banner.action)}
                className="group relative min-h-[190px] overflow-hidden rounded-xl bg-zinc-900 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 lg:min-h-[212px]"
              >
                {!failedImages[banner.id] ? (
                  <img
                    src={banner.imageUrl}
                    alt={banner.imageAlt}
                    referrerPolicy="no-referrer"
                    onError={() => markFailed(banner.id)}
                    className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.04]"
                  />
                ) : (
                  <div className="h-full w-full bg-gradient-to-br from-zinc-800 to-zinc-950" />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/40 to-black/10" />
                <div className="absolute inset-x-0 bottom-0 p-5">
                  <p className="text-xs font-semibold text-orange-300">{banner.kicker}</p>
                  <h2 className="font-display mt-1 text-lg font-bold leading-snug text-white">
                    {banner.title}
                  </h2>
                  <p className="mt-1 flex items-center justify-between text-xs text-zinc-200">
                    <span>{banner.meta}</span>
                    <span className="inline-flex items-center gap-1 font-semibold text-white transition-transform group-hover:translate-x-0.5">
                      Open <ArrowRight className="h-3.5 w-3.5" />
                    </span>
                  </p>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Horizontal Platform / Category Quick Bar */}
        <div
          className="mt-5 flex items-center gap-2 overflow-x-auto pb-1"
          role="tablist"
          aria-label="Quick category shortcuts"
        >
          <button
            type="button"
            role="tab"
            aria-selected={selectedCategory === 'all'}
            onClick={() => onSelectCategory('all', true)}
            className={`h-9 whitespace-nowrap shrink-0 rounded-lg px-3.5 text-xs font-semibold transition-colors ${
              selectedCategory === 'all'
                ? 'bg-orange-500 text-white'
                : 'border border-zinc-200 bg-zinc-100 text-zinc-700 hover:border-orange-500/40 hover:text-zinc-950 dark:border-zinc-800 dark:bg-[#141821] dark:text-zinc-300 dark:hover:border-orange-500/40 dark:hover:text-white'
            }`}
          >
            All Deals
          </button>
          {categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              role="tab"
              aria-selected={selectedCategory === cat.id}
              onClick={() => onSelectCategory(cat.id, true)}
              className={`h-9 whitespace-nowrap shrink-0 rounded-lg px-3.5 text-xs font-semibold transition-colors ${
                selectedCategory === cat.id
                  ? 'bg-orange-500 text-white'
                  : 'border border-zinc-200 bg-zinc-100 text-zinc-700 hover:border-orange-500/40 hover:text-zinc-950 dark:border-zinc-800 dark:bg-[#141821] dark:text-zinc-300 dark:hover:border-orange-500/40 dark:hover:text-white'
              }`}
            >
              {cat.name}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
