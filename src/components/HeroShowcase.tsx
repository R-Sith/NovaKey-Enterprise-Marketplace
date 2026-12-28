import { useState } from 'react';
import type { SeasonalEventTheme } from '../utils/seasonalEvents';
import type { CampaignAction } from '../utils/storefrontLayout';
import { BRAND_LOGOS, REAL_PHOTOS } from './BrandVisuals';

interface HeroShowcaseProps {
  activeEvent: SeasonalEventTheme;
  onTriggerAction: (action: CampaignAction) => void;
}

const PLATFORM_TILES: ReadonlyArray<{
  id: string;
  logo: string;
  logoAlt: string;
  label?: string;
  sub: string;
  bgClass: string;
  isWordmark?: boolean;
  action: CampaignAction;
}> = [
  {
    id: 'tile-vi',
    logo: BRAND_LOGOS.gta6,
    logoAlt: 'Grand Theft Auto VI',
    sub: 'GTA VI',
    bgClass: 'from-[#3b154f] via-[#7e22ce] to-[#db2777]',
    isWordmark: true,
    action: { kind: 'category', categoryId: 'cat_playstation' },
  },
  {
    id: 'tile-steam',
    logo: BRAND_LOGOS.steamWhite,
    logoAlt: 'Steam',
    label: '-25%',
    sub: 'Steam',
    bgClass: 'from-[#171a21] via-[#1b2838] to-[#2a475e]',
    action: { kind: 'category', categoryId: 'cat_steam_keys' },
  },
  {
    id: 'tile-xbox',
    logo: BRAND_LOGOS.xboxWhite,
    logoAlt: 'Xbox',
    label: '-20%',
    sub: 'Xbox',
    bgClass: 'from-[#0a520a] via-[#107C10] to-[#1b9e1b]',
    action: { kind: 'category', categoryId: 'cat_xbox' },
  },
  {
    id: 'tile-psn',
    logo: BRAND_LOGOS.playstationWhite,
    logoAlt: 'PlayStation',
    label: 'PSN',
    sub: 'PlayStation',
    bgClass: 'from-[#002460] via-[#00439C] to-[#0070D1]',
    action: { kind: 'category', categoryId: 'cat_playstation' },
  },
  {
    id: 'tile-mobile',
    logo: BRAND_LOGOS.googlePlay,
    logoAlt: 'Google Play',
    label: '-10%',
    sub: 'Mobile',
    bgClass: 'from-[#18181b] via-[#1f2937] to-[#111827]',
    action: { kind: 'category', categoryId: 'cat_mobile_topup' },
  },
  {
    id: 'tile-software',
    logo: BRAND_LOGOS.windows11,
    logoAlt: 'Windows',
    label: '-24%',
    sub: 'Software',
    bgClass: 'from-[#0f172a] via-[#1e3a8a] to-[#0c4a6e]',
    action: { kind: 'category', categoryId: 'cat_software' },
  },
];

function getHeroCardBrandOverlay(cardId: string, cardTitle: string) {
  const key = `${cardId} ${cardTitle}`.toLowerCase();
  if (key.includes('gta') || key.includes('vice')) {
    return {
      logo: BRAND_LOGOS.gta6,
      logoAlt: 'Grand Theft Auto VI',
      bgClass: 'from-[#2e1065] via-[#701a75] to-[#0f172a]',
      hardwareSrc: REAL_PHOTOS.ps5Console,
      hardwareAlt: 'PlayStation 5 console and DualSense controller',
      isGta: true,
    };
  }
  if (key.includes('steam')) {
    return {
      logo: BRAND_LOGOS.steam,
      logoAlt: 'Steam',
      bgClass: 'from-[#171a21] via-[#1b2838] to-[#2a475e]',
      hardwareSrc: REAL_PHOTOS.steamDeck,
      hardwareAlt: 'Valve Steam Deck handheld gaming PC',
      isSteam: true,
    };
  }
  if (key.includes('sangkran') || key.includes('mobile')) {
    return {
      logo: BRAND_LOGOS.googlePlay,
      logoAlt: 'Google Play',
      bgClass: 'from-[#0f172a] via-[#1e293b] to-[#111827]',
      photoBg: REAL_PHOTOS.angkorWat,
      photoAlt: 'Angkor Wat temple reflection in Cambodia',
    };
  }
  if (key.includes('nightmare') || key.includes('spooky')) {
    return {
      logo: BRAND_LOGOS.steamWhite,
      logoAlt: 'Steam',
      bgClass: 'from-[#1c1026] via-[#09090b] to-black',
      photoBg: REAL_PHOTOS.jackOLantern,
      photoAlt: 'Glowing carved Halloween jack-o-lantern',
    };
  }
  if (key.includes('pass') || key.includes('eclipse') || key.includes('rpg') || key.includes('shooter') || key.includes('gold')) {
    return {
      logo: BRAND_LOGOS.xboxGamePass,
      logoAlt: 'Xbox Game Pass',
      bgClass: 'from-[#052e16] via-[#107C10] to-[#064e3b]',
      isWordmark: true,
    };
  }
  if (key.includes('software')) {
    return {
      logo: BRAND_LOGOS.windows11,
      logoAlt: 'Windows 11',
      bgClass: 'from-[#0f172a] via-[#1e3a8a] to-[#0284c7]',
      secondaryLogo: BRAND_LOGOS.microsoft,
    };
  }
  if (key.includes('santa') || key.includes('gift') || key.includes('holiday') || key.includes('lucky') || key.includes('friday') || key.includes('summer')) {
    return {
      logo: BRAND_LOGOS.playstationWhite,
      logoAlt: 'PlayStation',
      bgClass: 'from-[#001F54] via-[#00439C] to-[#0070D1]',
      hardwareSrc: REAL_PHOTOS.ps5Console,
      hardwareAlt: 'PlayStation 5 console and DualSense controller',
    };
  }
  return null;
}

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
          {/* 4 Vertical G2A-style Promo Cards using official brand logos & real hardware photos */}
          <div className="mx-auto grid max-w-[980px] grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            {activeEvent.cards.map((card) => {
              const brand = getHeroCardBrandOverlay(card.id, card.title);
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => onTriggerAction(card.action)}
                  className={`group relative flex aspect-[3/4] w-full flex-col justify-between overflow-hidden rounded-xl bg-gradient-to-br text-left shadow-xl ring-1 ring-white/15 transition-transform duration-200 ease-out hover:-translate-y-1 hover:ring-white/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                    brand?.bgClass ?? 'from-zinc-900 to-zinc-950'
                  }`}
                >
                  {/* Real photo background when assigned (Angkor Wat / jack-o-lantern) */}
                  {brand?.photoBg && !failedImages[card.id] && (
                    <img
                      src={brand.photoBg}
                      alt={brand.photoAlt ?? card.imageAlt}
                      onError={() => markFailed(card.id)}
                      className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.05]"
                    />
                  )}

                  {/* Decorative ambient radial glow for brand studio cards */}
                  {!brand?.photoBg && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute -right-10 -top-10 h-44 w-44 rounded-full bg-white/15 blur-3xl"
                    />
                  )}

                  {/* Authentic real hardware cutout (PS5 / Steam Deck) */}
                  {brand?.hardwareSrc && (
                    <img
                      src={brand.hardwareSrc}
                      alt={brand.hardwareAlt ?? ''}
                      className={`pointer-events-none absolute object-contain drop-shadow-2xl transition-transform duration-300 ease-out group-hover:scale-[1.06] ${
                        brand.isSteam
                          ? 'inset-x-3 top-[38%] mx-auto w-[86%]'
                          : brand.isGta
                            ? '-right-4 bottom-8 h-[60%] w-auto opacity-30'
                            : 'bottom-12 right-0 left-0 mx-auto h-[58%] w-auto'
                      }`}
                    />
                  )}

                  {/* Centered official logo badge */}
                  {brand && (
                    <div
                      className={`pointer-events-none absolute inset-x-0 flex items-center justify-center gap-2 px-4 ${
                        brand.isSteam
                          ? 'top-[18%]'
                          : brand.hardwareSrc && !brand.isGta
                            ? 'top-[12%]'
                            : 'top-[22%]'
                      }`}
                    >
                      <img
                        src={brand.logo}
                        alt={brand.logoAlt}
                        className={`object-contain drop-shadow-2xl transition-transform duration-300 ease-out group-hover:scale-105 ${
                          brand.isGta
                            ? 'h-24 w-auto sm:h-28'
                            : brand.isWordmark
                              ? 'h-20 w-auto max-w-[168px]'
                              : brand.isSteam
                                ? 'h-14 w-14 sm:h-16 sm:w-16'
                                : 'h-14 w-14 sm:h-16 sm:w-16'
                        }`}
                      />
                      {brand.secondaryLogo && (
                        <img
                          src={brand.secondaryLogo}
                          alt=""
                          aria-hidden="true"
                          className="h-10 w-10 object-contain drop-shadow-lg sm:h-12 sm:w-12"
                        />
                      )}
                    </div>
                  )}

                  {/* Bottom legibility scrim */}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/35 to-transparent" />

                  {/* Optional top callout badge matching Steam Gifts "-25%" sticker */}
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
              );
            })}
          </div>
        </div>
      </div>

      {/* Horizontal platform discount quick-tiles with official brand SVG logos */}
      <div className="border-b border-zinc-200/80 bg-white dark:border-zinc-800/80 dark:bg-[#0B0D11]">
        <div className="mx-auto flex max-w-[1360px] items-center gap-3 overflow-x-auto px-4 py-4 sm:justify-center sm:px-6">
          {PLATFORM_TILES.map((tile) => (
            <button
              key={tile.id}
              type="button"
              onClick={() => onTriggerAction(tile.action)}
              className={`group relative flex h-12 min-w-[132px] shrink-0 items-center justify-center gap-2 overflow-hidden rounded-xl bg-gradient-to-r px-4 text-white shadow-sm ring-1 ring-white/10 transition-transform duration-150 hover:-translate-y-0.5 hover:ring-white/25 ${tile.bgClass}`}
            >
              <img
                src={tile.logo}
                alt={tile.logoAlt}
                className={`relative z-10 shrink-0 object-contain ${
                  tile.isWordmark ? 'h-8 w-auto' : 'h-5 w-5'
                }`}
              />
              {tile.label && (
                <span className="relative z-10 font-mono text-xs font-extrabold tabular-nums text-white">
                  {tile.label}
                </span>
              )}
              <span className="relative z-10 text-xs font-semibold text-white/90">{tile.sub}</span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
