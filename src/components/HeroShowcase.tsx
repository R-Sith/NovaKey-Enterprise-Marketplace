import { useState } from 'react';
import type { SeasonalEventTheme } from '../utils/seasonalEvents';
import { EVENT_ASSETS } from '../utils/seasonalEvents';
import type { CampaignAction } from '../utils/storefrontLayout';

interface HeroShowcaseProps {
  activeEvent: SeasonalEventTheme;
  onTriggerAction: (action: CampaignAction) => void;
}

const PLATFORM_TILES: ReadonlyArray<{
  id: string;
  label: string;
  sub: string;
  bgClass: string;
  imageUrl?: string;
  action: CampaignAction;
}> = [
  {
    id: 'tile-vi',
    label: 'VI',
    sub: 'Vice Coast',
    bgClass: 'from-pink-500 via-orange-400 to-sky-400',
    imageUrl: EVENT_ASSETS.cardVicePoster,
    action: { kind: 'category', categoryId: 'cat_playstation' },
  },
  {
    id: 'tile-steam',
    label: '-25%',
    sub: 'Steam',
    bgClass: 'from-[#1b2838] via-[#2a475e] to-[#171a21]',
    action: { kind: 'category', categoryId: 'cat_steam_keys' },
  },
  {
    id: 'tile-xbox',
    label: '-20%',
    sub: 'Xbox',
    bgClass: 'from-[#107C10] via-[#1b9e1b] to-[#0a520a]',
    action: { kind: 'category', categoryId: 'cat_xbox' },
  },
  {
    id: 'tile-psn',
    label: 'PSN',
    sub: 'PlayStation',
    bgClass: 'from-[#003791] via-[#0070D1] to-[#002460]',
    action: { kind: 'category', categoryId: 'cat_playstation' },
  },
  {
    id: 'tile-mobile',
    label: '-10%',
    sub: 'Mobile',
    bgClass: 'from-[#6D28D9] via-[#7C3AED] to-[#4C1D95]',
    action: { kind: 'category', categoryId: 'cat_mobile_topup' },
  },
  {
    id: 'tile-software',
    label: '-24%',
    sub: 'Software',
    bgClass: 'from-[#0f172a] via-[#334155] to-[#1e293b]',
    action: { kind: 'category', categoryId: 'cat_software' },
  },
];

export function HeroShowcase({ activeEvent, onTriggerAction }: HeroShowcaseProps) {
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const markFailed = (key: string) => {
    setFailedImages((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  };

  return (
    <section aria-label={`${activeEvent.name} hero showcase`}>
      {/* Full-bleed seasonal hero backdrop with 4 vertical portrait promo cards */}
      <div className="relative overflow-hidden bg-[#0F1326]">
        {!failedImages[activeEvent.id] ? (
          <img
            key={activeEvent.id}
            src={activeEvent.backdropUrl}
            alt={`${activeEvent.name} seasonal backdrop`}
            referrerPolicy="no-referrer"
            onError={() => markFailed(activeEvent.id)}
            className="absolute inset-0 h-full w-full object-cover object-center"
          />
        ) : (
          <div className="absolute inset-0 h-full w-full bg-gradient-to-br from-[#161b40] via-[#0B0D11] to-[#1e293b]" />
        )}

        {/* Atmospheric overlay preserving outer seasonal art while keeping cards crisp */}
        <div
          className={`absolute inset-0 bg-gradient-to-b ${activeEvent.backdropOverlayClass}`}
        />

        <div className="relative z-10 mx-auto max-w-[1360px] px-4 py-5 sm:px-6 sm:py-8 md:py-10">
          {/* 4 Vertical G2A-style Promo Cards */}
          <div className="mx-auto grid max-w-[980px] grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            {activeEvent.cards.map((card) => (
              <button
                key={card.id}
                type="button"
                onClick={() => onTriggerAction(card.action)}
                className="group relative flex aspect-[3/4] w-full flex-col justify-between overflow-hidden rounded-xl bg-zinc-900 text-left shadow-xl ring-1 ring-white/10 transition-transform duration-200 ease-out hover:-translate-y-1 hover:ring-white/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                {!failedImages[card.id] ? (
                  <img
                    src={card.imageUrl}
                    alt={card.imageAlt}
                    referrerPolicy="no-referrer"
                    onError={() => markFailed(card.id)}
                    className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.05]"
                  />
                ) : (
                  <div className="absolute inset-0 bg-gradient-to-br from-zinc-800 to-zinc-950" />
                )}

                {/* Bottom legibility scrim */}
                <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/35 to-transparent" />

                {/* Optional top callout badge matching Steam Gifts "-62%" sticker */}
                <div className="relative z-10 flex w-full justify-center pt-2.5 sm:pt-3">
                  {card.topCallout && (
                    <span className="inline-flex items-center overflow-hidden rounded-md shadow-md">
                      <span className="bg-[#1472FF] px-2 py-0.5 text-[10px] font-bold text-white sm:px-2.5 sm:py-1 sm:text-[11px]">
                        {card.topCallout.split(' ')[0]}
                      </span>
                      <span className="bg-[#FF6B00] px-2 py-0.5 font-mono text-[10px] font-extrabold tabular-nums text-white sm:px-2.5 sm:py-1 sm:text-[11px]">
                        {card.topCallout.split(' ').slice(1).join(' ') || card.topCallout}
                      </span>
                    </span>
                  )}
                </div>

                {/* Bottom copy */}
                <div className="relative z-10 p-3 sm:p-4">
                  <span
                    className={`inline-block rounded-full px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wider sm:px-2.5 sm:text-[10px] ${card.tagClass}`}
                  >
                    {card.tag}
                  </span>
                  <h2 className="font-display mt-1.5 text-sm font-extrabold uppercase leading-tight tracking-normal [word-spacing:0.08em] text-white sm:mt-2 sm:text-lg">
                    {card.title}
                  </h2>
                  <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-zinc-200 sm:mt-1 sm:text-xs">
                    {card.subtitle}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Horizontal platform discount quick-tiles matching G2A Image 2 strip */}
      <div className="border-b border-zinc-200/80 bg-white dark:border-zinc-800/80 dark:bg-[#0B0D11]">
        <div className="mx-auto flex max-w-[1360px] items-center gap-3 overflow-x-auto px-4 py-4 sm:justify-center sm:px-6">
          {PLATFORM_TILES.map((tile) => (
            <button
              key={tile.id}
              type="button"
              onClick={() => onTriggerAction(tile.action)}
              className={`group relative flex h-12 min-w-[128px] shrink-0 items-center justify-center gap-2 overflow-hidden rounded-xl bg-gradient-to-r px-4 text-white shadow-sm transition-transform duration-150 hover:-translate-y-0.5 ${tile.bgClass}`}
            >
              {tile.imageUrl && (
                <>
                  <img
                    src={tile.imageUrl}
                    alt=""
                    aria-hidden="true"
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 h-full w-full object-cover opacity-50 transition-transform duration-200 group-hover:scale-105"
                  />
                  <span className="absolute inset-0 bg-black/30" aria-hidden="true" />
                </>
              )}
              <span className="relative z-10 font-display text-base font-extrabold tracking-tight">
                {tile.label}
              </span>
              <span className="relative z-10 text-xs font-semibold text-white/90">{tile.sub}</span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
