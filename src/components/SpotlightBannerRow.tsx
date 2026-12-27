import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { HERO_BANNER_ASSETS, type CampaignAction } from '../utils/storefrontLayout';

interface SpotlightBannerRowProps {
  onTriggerAction: (action: CampaignAction) => void;
}

export function SpotlightBannerRow({ onTriggerAction }: SpotlightBannerRowProps) {
  const [posterFailed, setPosterFailed] = useState(false);
  const [giftCardFailed, setGiftCardFailed] = useState(false);

  return (
    <section
      aria-label="Campaign spotlights"
      className="border-t border-zinc-200/80 py-14 md:py-16 dark:border-zinc-800/80"
    >
      <div className="mx-auto max-w-[1240px] px-4 sm:px-6">
        <div className="grid items-stretch gap-5 lg:grid-cols-12">
          {/* Vertical Vice Coast Poster Spotlight */}
          <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-[#141821] lg:col-span-7">
            <div className="grid h-full sm:grid-cols-12">
              <div className="relative min-h-[280px] bg-zinc-900 sm:col-span-5">
                {!posterFailed ? (
                  <img
                    src={HERO_BANNER_ASSETS.viceCoastPoster}
                    alt="Coastal highway at twilight with convertible muscle car and city skyline"
                    referrerPolicy="no-referrer"
                    onError={() => setPosterFailed(true)}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="h-full w-full bg-gradient-to-br from-rose-950 via-zinc-900 to-zinc-950" />
                )}
              </div>
              <div className="flex flex-col justify-center p-6 sm:col-span-7 sm:p-8">
                <p className="text-xs font-semibold text-orange-600 dark:text-orange-400">
                  Upcoming Launch Hub
                </p>
                <h2 className="font-display mt-2 text-balance text-2xl font-bold leading-tight tracking-tight text-zinc-950 dark:text-white">
                  Ready for Vice Coast day one?
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
                  Beat launch-day payment queues by funding your PlayStation Store, Xbox, or Steam
                  wallet ahead of time. Every code is region-checked and locked inside your
                  encrypted order vault.
                </p>
                <div className="mt-6 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => onTriggerAction({ kind: 'category', categoryId: 'cat_playstation' })}
                    className="inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-lg bg-orange-500 px-4 text-xs font-semibold text-white transition-colors hover:bg-orange-600"
                  >
                    PlayStation Cards
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onTriggerAction({ kind: 'category', categoryId: 'cat_xbox' })}
                    className="inline-flex h-10 items-center whitespace-nowrap rounded-lg border border-zinc-300 bg-zinc-50 px-4 text-xs font-semibold text-zinc-800 transition-colors hover:border-orange-500/40 hover:text-zinc-950 dark:border-zinc-700 dark:bg-[#0C0E14] dark:text-zinc-200 dark:hover:text-white"
                  >
                    Xbox &amp; Game Pass
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Gift Cards & Subscriptions Banner */}
          <button
            type="button"
            onClick={() => onTriggerAction({ kind: 'category', categoryId: 'cat_steam_wallet' })}
            className="group relative flex min-h-[280px] overflow-hidden rounded-xl bg-zinc-900 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 lg:col-span-5"
          >
            {!giftCardFailed ? (
              <img
                src={HERO_BANNER_ASSETS.giftCardsFlatLay}
                alt="Minimalist digital gift cards and wireless game controller on dark slate"
                referrerPolicy="no-referrer"
                onError={() => setGiftCardFailed(true)}
                className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
              />
            ) : (
              <div className="h-full w-full bg-gradient-to-br from-zinc-800 to-zinc-950" />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-black/15" />
            <div className="absolute inset-x-0 bottom-0 p-6 sm:p-7">
              <p className="text-xs font-semibold text-orange-300">Digital Wallets &amp; Top-Ups</p>
              <h3 className="font-display mt-1.5 text-xl font-bold leading-snug text-white">
                Instant Steam &amp; mobile credit in seconds
              </h3>
              <p className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-white transition-transform group-hover:translate-x-0.5">
                Explore gift cards
                <ArrowRight className="h-3.5 w-3.5" />
              </p>
            </div>
          </button>
        </div>
      </div>
    </section>
  );
}
