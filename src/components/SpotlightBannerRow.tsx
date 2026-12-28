import { ArrowRight } from 'lucide-react';
import type { CampaignAction } from '../utils/storefrontLayout';
import { BRAND_LOGOS, REAL_PHOTOS } from './BrandVisuals';

interface SpotlightBannerRowProps {
  onTriggerAction: (action: CampaignAction) => void;
}

const PARTNER_LOGOS = [
  { src: BRAND_LOGOS.steamWhite, alt: 'Steam' },
  { src: BRAND_LOGOS.playstationWhite, alt: 'PlayStation' },
  { src: BRAND_LOGOS.xboxWhite, alt: 'Xbox' },
  { src: BRAND_LOGOS.googlePlay, alt: 'Google Play' },
  { src: BRAND_LOGOS.epicGames, alt: 'Epic Games' },
  { src: BRAND_LOGOS.roblox, alt: 'Roblox' },
] as const;

export function SpotlightBannerRow({ onTriggerAction }: SpotlightBannerRowProps) {
  return (
    <section
      aria-label="Campaign spotlights"
      className="border-t border-zinc-200/80 py-14 md:py-16 dark:border-zinc-800/80"
    >
      <div className="mx-auto max-w-[1240px] px-4 sm:px-6">
        <div className="grid items-stretch gap-5 lg:grid-cols-12">
          {/* Official GTA VI Launch Hub with real PS5 + GTA VI SVG logo */}
          <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-[#141821] lg:col-span-7">
            <div className="grid h-full sm:grid-cols-12">
              <div className="relative flex min-h-[280px] flex-col items-center justify-center overflow-hidden bg-gradient-to-br from-[#2e1065] via-[#701a75] to-[#0f172a] p-6 sm:col-span-5">
                <img
                  src={REAL_PHOTOS.ps5Console}
                  alt="PlayStation 5 console and DualSense controller"
                  className="pointer-events-none absolute -bottom-4 -right-6 h-[72%] w-auto object-contain opacity-30"
                />
                <img
                  src={BRAND_LOGOS.gta6}
                  alt="Grand Theft Auto VI official logo"
                  className="relative z-10 h-32 w-auto object-contain drop-shadow-2xl"
                />
              </div>
              <div className="flex flex-col justify-center p-6 sm:col-span-7 sm:p-8">
                <p className="text-xs font-semibold text-orange-600 dark:text-orange-400">
                  Upcoming Launch Hub
                </p>
                <h2 className="font-display mt-2 text-balance text-2xl font-bold leading-tight tracking-tight text-zinc-950 dark:text-white">
                  Ready for GTA VI day one?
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
                    className="inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-lg bg-[#00439C] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#003791]"
                  >
                    <img
                      src={BRAND_LOGOS.playstationWhite}
                      alt=""
                      aria-hidden="true"
                      className="h-4 w-4 object-contain"
                    />
                    PlayStation Cards
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onTriggerAction({ kind: 'category', categoryId: 'cat_xbox' })}
                    className="inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-lg bg-[#107C10] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#0a630a]"
                  >
                    <img
                      src={BRAND_LOGOS.xboxWhite}
                      alt=""
                      aria-hidden="true"
                      className="h-4 w-4 object-contain"
                    />
                    Xbox &amp; Game Pass
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Multi-Brand Gift Cards Showcase using official brand SVGs + real Steam Deck */}
          <button
            type="button"
            onClick={() => onTriggerAction({ kind: 'category', categoryId: 'cat_steam_wallet' })}
            className="group relative flex min-h-[280px] flex-col justify-between overflow-hidden rounded-xl bg-gradient-to-br from-[#171a21] via-[#1b2838] to-[#0f172a] p-6 text-left text-white ring-1 ring-white/10 transition-transform duration-200 hover:-translate-y-0.5 hover:ring-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 sm:p-7 lg:col-span-5"
          >
            <img
              src={REAL_PHOTOS.steamDeck}
              alt="Valve Steam Deck handheld PC"
              className="pointer-events-none absolute -right-12 top-1/2 w-[78%] -translate-y-1/2 object-contain opacity-40 transition-transform duration-300 group-hover:scale-[1.04]"
            />
            <div className="relative z-10 grid w-fit grid-cols-3 gap-2.5">
              {PARTNER_LOGOS.map((brand) => (
                <span
                  key={brand.alt}
                  className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-white/10 p-2 backdrop-blur-sm ring-1 ring-white/15"
                >
                  <img src={brand.src} alt={brand.alt} className="h-6 w-6 object-contain" />
                </span>
              ))}
            </div>
            <div className="relative z-10 mt-6">
              <p className="text-xs font-semibold text-orange-300">Official Digital Wallets</p>
              <h3 className="font-display mt-1.5 text-xl font-bold leading-snug text-white">
                Instant Steam, PSN &amp; Xbox credit in seconds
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
