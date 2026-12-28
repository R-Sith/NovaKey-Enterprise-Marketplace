/**
 * Centralized registry of official brand vector logos & authentic hardware photos
 * stored locally under /assets/brands/ and /assets/real/ (zero AI imagery).
 */

import type { MarketplaceProduct } from '../utils/catalog';

export const BRAND_LOGOS = {
  google: '/assets/brands/google.svg',
  discord: '/assets/brands/discord.svg',
  discordWhite: '/assets/brands/discord-white.svg',
  tiktokColor: '/assets/brands/tiktok-color.svg',
  tiktokWhite: '/assets/brands/tiktok-icon.svg',
  microsoft: '/assets/brands/microsoft.svg',
  windows11: '/assets/brands/windows11.svg',
  steam: '/assets/brands/steam.svg',
  steamWhite: '/assets/brands/steam-white.svg',
  xbox: '/assets/brands/xbox.svg',
  xboxWhite: '/assets/brands/xbox-white.svg',
  xboxGamePass: '/assets/brands/xbox-gamepass-white.svg',
  playstation: '/assets/brands/playstation.svg',
  playstationWhite: '/assets/brands/playstation-white.svg',
  playstationStore: '/assets/brands/playstation-store.svg',
  gta6: '/assets/brands/gta6.svg',
  googlePlay: '/assets/brands/google-play.svg',
  android: '/assets/brands/android.svg',
  apple: '/assets/brands/apple.svg',
  epicGames: '/assets/brands/epicgames.svg',
  roblox: '/assets/brands/roblox.svg',
} as const;

export const REAL_PHOTOS = {
  steamDeck: '/assets/real/steam-deck.png',
  ps5Console: '/assets/real/ps5-console.png',
  angkorWat: '/assets/real/angkor-real.jpg',
  jackOLantern: '/assets/real/halloween-real.jpg',
  smartphone: '/assets/real/mobile-gaming-real.jpg',
} as const;

export type OAuthProviderKey = 'google' | 'discord' | 'tiktok' | 'microsoft';

export function OAuthBrandLogo({
  provider,
  className = 'h-5 w-5',
}: {
  provider: OAuthProviderKey;
  className?: string;
}) {
  const meta: Record<OAuthProviderKey, { src: string; alt: string; extra?: string }> = {
    google: { src: BRAND_LOGOS.google, alt: 'Google' },
    discord: { src: BRAND_LOGOS.discord, alt: 'Discord' },
    tiktok: { src: BRAND_LOGOS.tiktokColor, alt: 'TikTok', extra: 'rounded' },
    microsoft: { src: BRAND_LOGOS.microsoft, alt: 'Microsoft' },
  };
  const info = meta[provider];
  return (
    <img
      src={info.src}
      alt={info.alt}
      className={`shrink-0 object-contain ${info.extra ?? ''} ${className}`}
    />
  );
}

interface BrandCoverSpec {
  logo: string;
  logoAlt: string;
  label: string;
  sublabel: string;
  gradientClass: string;
  accentClass: string;
  hardwareSrc?: string;
  hardwareAlt?: string;
  secondaryLogo?: string;
}

export function getProductBrandSpec(product: MarketplaceProduct): BrandCoverSpec {
  const text = `${product.categoryId} ${product.sku} ${product.slug} ${product.title}`.toLowerCase();

  if (text.includes('xbox') || text.includes('game pass') || text.includes('xbx')) {
    const isGamePass = text.includes('game pass');
    return {
      logo: isGamePass ? BRAND_LOGOS.xboxGamePass : BRAND_LOGOS.xboxWhite,
      logoAlt: isGamePass ? 'Xbox Game Pass' : 'Xbox',
      label: isGamePass ? 'ULTIMATE PASS' : 'XBOX GIFT CARD',
      sublabel: product.region,
      gradientClass: 'from-[#063806] via-[#107C10] to-[#0a520a]',
      accentClass: 'bg-emerald-400/20 text-emerald-100',
    };
  }

  if (text.includes('playstation') || text.includes('psn')) {
    return {
      logo: BRAND_LOGOS.playstationWhite,
      logoAlt: 'PlayStation',
      label: 'PLAYSTATION STORE',
      sublabel: product.region,
      gradientClass: 'from-[#001F54] via-[#00439C] to-[#0070D1]',
      accentClass: 'bg-sky-300/20 text-sky-100',
      hardwareSrc: REAL_PHOTOS.ps5Console,
      hardwareAlt: 'PlayStation 5 console and DualSense controller',
    };
  }

  if (text.includes('steam') && text.includes('wallet')) {
    return {
      logo: BRAND_LOGOS.steam,
      logoAlt: 'Steam',
      label: 'STEAM WALLET',
      sublabel: product.region,
      gradientClass: 'from-[#171a21] via-[#1b2838] to-[#2a475e]',
      accentClass: 'bg-sky-400/20 text-sky-100',
    };
  }

  if (text.includes('steam') || text.includes('stm-key') || text.includes('elden') || text.includes('eclipse')) {
    return {
      logo: BRAND_LOGOS.steamWhite,
      logoAlt: 'Steam',
      label: 'STEAM PC KEY',
      sublabel: product.region,
      gradientClass: 'from-[#111827] via-[#1b2838] to-[#0f172a]',
      accentClass: 'bg-blue-400/20 text-blue-100',
      hardwareSrc: REAL_PHOTOS.steamDeck,
      hardwareAlt: 'Valve Steam Deck handheld PC',
    };
  }

  if (text.includes('mobile') || text.includes('google') || text.includes('gem') || text.includes('mob-')) {
    return {
      logo: BRAND_LOGOS.googlePlay,
      logoAlt: 'Google Play',
      label: 'MOBILE TOP-UP',
      sublabel: product.region,
      gradientClass: 'from-[#111827] via-[#1e293b] to-[#0f172a]',
      accentClass: 'bg-emerald-400/20 text-emerald-100',
      secondaryLogo: BRAND_LOGOS.apple,
    };
  }

  if (text.includes('software') || text.includes('workstation') || text.includes('windows') || text.includes('sft-')) {
    return {
      logo: BRAND_LOGOS.windows11,
      logoAlt: 'Windows & Microsoft Software',
      label: 'SOFTWARE LICENSE',
      sublabel: product.region,
      gradientClass: 'from-[#0f172a] via-[#172554] to-[#0c4a6e]',
      accentClass: 'bg-sky-400/20 text-sky-100',
      secondaryLogo: BRAND_LOGOS.microsoft,
    };
  }

  return {
    logo: BRAND_LOGOS.steamWhite,
    logoAlt: 'Digital Key',
    label: 'DIGITAL KEY',
    sublabel: product.region,
    gradientClass: 'from-[#18181b] via-[#27272a] to-[#09090b]',
    accentClass: 'bg-orange-400/20 text-orange-100',
  };
}

/**
 * Renders an authentic G2A-style digital card cover using official SVG brand
 * logos and real hardware photos (Steam Deck / PS5) — zero AI imagery.
 */
export function BrandProductCover({
  product,
  compact = false,
}: {
  product: MarketplaceProduct;
  compact?: boolean;
}) {
  const spec = getProductBrandSpec(product);
  const priceTag = product.title.match(/\$(\d+)/)?.[0];
  const isWordmark = spec.logo === BRAND_LOGOS.xboxGamePass;

  return (
    <div
      className={`relative flex h-full w-full flex-col justify-between overflow-hidden bg-gradient-to-br text-white ${spec.gradientClass} ${
        compact ? 'p-4' : 'p-6 sm:p-8'
      }`}
    >
      {/* Subtle geometric diagonal sheen */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-12 -top-12 h-48 w-48 rounded-full bg-white/10 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-16 -left-10 h-44 w-44 rounded-full bg-black/30 blur-2xl"
      />

      {/* Real hardware overlay when applicable (Steam Deck / PS5) */}
      {spec.hardwareSrc && (
        <img
          src={spec.hardwareSrc}
          alt={spec.hardwareAlt ?? ''}
          className={`pointer-events-none absolute object-contain drop-shadow-2xl transition-transform duration-300 ease-out group-hover:scale-[1.04] ${
            spec.hardwareSrc === REAL_PHOTOS.ps5Console
              ? compact
                ? '-bottom-3 right-2 h-[82%] w-auto opacity-95'
                : '-bottom-4 right-5 h-[84%] w-auto opacity-95'
              : compact
                ? 'bottom-8 right-3 h-[44%] w-auto opacity-95'
                : 'bottom-10 right-5 h-[46%] w-auto opacity-95'
          }`}
        />
      )}

      {/* Top row: Brand pill + denomination */}
      <div className="relative z-10 flex items-start justify-between gap-2">
        <span
          className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider backdrop-blur-sm ${spec.accentClass}`}
        >
          {spec.label}
        </span>
        {priceTag && (
          <span className="font-mono text-xl font-extrabold tabular-nums text-white drop-shadow">
            {priceTag}
          </span>
        )}
      </div>

      {/* Center / left official logo */}
      <div
        className={`relative z-10 flex items-center gap-3 ${
          spec.hardwareSrc === REAL_PHOTOS.steamDeck
            ? compact
              ? '-mt-6 justify-start pl-1'
              : '-mt-10 justify-start pl-2'
            : spec.hardwareSrc
              ? 'max-w-[54%]'
              : 'justify-center'
        }`}
      >
        <img
          src={spec.logo}
          alt={spec.logoAlt}
          className={`object-contain drop-shadow-lg ${
            isWordmark
              ? compact
                ? 'h-16 w-auto max-w-[175px]'
                : 'h-24 w-auto max-w-[240px]'
              : spec.hardwareSrc === REAL_PHOTOS.steamDeck
                ? compact
                  ? 'h-10 w-10'
                  : 'h-14 w-14'
                : compact
                  ? 'h-14 w-14'
                  : 'h-20 w-20'
          }`}
        />
        {spec.secondaryLogo && !spec.hardwareSrc && (
          <img
            src={spec.secondaryLogo}
            alt=""
            aria-hidden="true"
            className={`object-contain opacity-90 drop-shadow ${compact ? 'h-9 w-9' : 'h-12 w-12'}`}
          />
        )}
      </div>

      {/* Bottom meta bar */}
      <div className="relative z-10 flex items-center justify-between text-[11px] font-semibold text-white/80">
        <span>{spec.sublabel} REGION</span>
        <span className="font-mono text-[10px] uppercase tracking-wider opacity-75">
          {product.sku}
        </span>
      </div>
    </div>
  );
}
