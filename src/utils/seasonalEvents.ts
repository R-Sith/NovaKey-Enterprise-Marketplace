/**
 * Seasonal marketplace event themes managed from the Admin Console.
 * Every event swaps the full-bleed hero backdrop, top promotional strip,
 * navigation highlight label, and the 4 vertical G2A-style hero cards.
 */

import type { CampaignAction } from './storefrontLayout';

export const SEASONAL_EVENT_IDS = [
  'christmas',
  'halloween',
  'chinese_new_year',
  'khmer_new_year',
  'black_friday',
  'summer_sale',
  'new_year',
  'default',
] as const;

export type SeasonalEventId = (typeof SEASONAL_EVENT_IDS)[number];

export interface SeasonalPromoCard {
  id: string;
  tag: string;
  tagClass: string;
  topCallout?: string;
  title: string;
  subtitle: string;
  imageUrl: string;
  imageAlt: string;
  action: CampaignAction;
}

export interface SeasonalEventTheme {
  id: SeasonalEventId;
  name: string;
  navLabel: string;
  dateHint: string;
  description: string;
  backdropUrl: string;
  backdropOverlayClass: string;
  accentBarClass: string;
  promoStrip: {
    prefix: string;
    highlight: string;
    badge: string;
    bgClass: string;
    badgeClass: string;
    action: CampaignAction;
  };
  cards: readonly SeasonalPromoCard[];
}

export const EVENT_ASSETS = {
  bgChristmas: '/src/assets/images/event_bg_christmas_1798340934417.jpg',
  bgHalloween: '/src/assets/images/event_bg_halloween_1798340934623.jpg',
  bgChineseNewYear: '/src/assets/images/event_bg_chinese_new_year_1798340935809.jpg',
  bgKhmerNewYear: '/src/assets/images/event_bg_khmer_new_year_1798340936309.jpg',
  bgBlackFriday: '/src/assets/images/event_bg_black_friday_1798340936151.jpg',
  bgViceCoast: '/src/assets/images/banner_vice_coast_gta_1798339892632.jpg',
  cardHolidayBundle: '/src/assets/images/card_holiday_bundle_vertical_1798340937154.jpg',
  cardVicePoster: '/src/assets/images/poster_vice_vertical_1798339894905.jpg',
  cardSteamWallet: '/src/assets/images/prod_steam_wallet_1798220173803.jpg',
  cardEclipseRpg: '/src/assets/images/banner_promo_side_rpg_1798339893879.jpg',
  cardTacticalFps: '/src/assets/images/banner_promo_side_fps_1798339895002.jpg',
  cardGiftFlatLay: '/src/assets/images/banner_giftcards_row_1798339896208.jpg',
} as const;

const BASE_CARDS: readonly SeasonalPromoCard[] = [
  {
    id: 'holiday-bundle',
    tag: 'PROMO',
    tagClass: 'bg-rose-600 text-white',
    title: 'SANTA 2.0',
    subtitle: 'All your gifts ready in a flash',
    imageUrl: EVENT_ASSETS.cardHolidayBundle,
    imageAlt: 'Glowing wrapped holiday gift boxes beside a matte-black game controller in snow',
    action: { kind: 'category', categoryId: 'cat_steam_wallet' },
  },
  {
    id: 'vice-coast-vi',
    tag: 'NEW',
    tagClass: 'bg-teal-500 text-zinc-950',
    title: 'GTA VI PREP',
    subtitle: 'Load console wallets before launch',
    imageUrl: EVENT_ASSETS.cardVicePoster,
    imageAlt: 'Coastal highway at twilight with convertible muscle car and skyline',
    action: { kind: 'category', categoryId: 'cat_playstation' },
  },
  {
    id: 'steam-gifts',
    tag: 'BESTSELLER',
    tagClass: 'bg-orange-500 text-white',
    topCallout: 'Up to -25%',
    title: 'STEAM GIFTS',
    subtitle: 'Save even more on top PC games',
    imageUrl: EVENT_ASSETS.cardSteamWallet,
    imageAlt: 'Sleek metallic Steam digital wallet card on dark slate surface',
    action: { kind: 'product', productId: 'prd_elden_deluxe_key' },
  },
  {
    id: 'weekend-drop',
    tag: 'HOT',
    tagClass: 'bg-blue-600 text-white',
    title: 'ECLIPSE DROP',
    subtitle: 'Action RPG & Game Pass deals',
    imageUrl: EVENT_ASSETS.cardEclipseRpg,
    imageAlt: 'Armored knight facing a glowing amber eclipse behind a gothic citadel',
    action: { kind: 'product', productId: 'prd_xbox_gp_3m' },
  },
];

export const SEASONAL_EVENTS: readonly SeasonalEventTheme[] = [
  {
    id: 'christmas',
    name: 'Christmas & Winter Sale',
    navLabel: 'Holiday 2.0',
    dateHint: 'Dec 1 – Dec 31',
    description: 'Snowy twilight pine forest backdrop with festive holiday gift bundles and green Xbox strip.',
    backdropUrl: EVENT_ASSETS.bgChristmas,
    backdropOverlayClass: 'from-[#161b40]/65 via-[#1c2352]/40 to-[#0B0D11]/85',
    accentBarClass: 'bg-rose-500',
    promoStrip: {
      prefix: 'XBOX',
      highlight: 'GAME PASS',
      badge: '-20%',
      bgClass: 'bg-gradient-to-r from-[#0e5a16] via-[#1b8a28] to-[#0e5a16]',
      badgeClass: 'bg-[#F97316] text-white',
      action: { kind: 'product', productId: 'prd_xbox_gp_3m' },
    },
    cards: BASE_CARDS,
  },
  {
    id: 'halloween',
    name: 'Halloween Spooky Sale',
    navLabel: 'Halloween',
    dateHint: 'Oct 20 – Nov 2',
    description: 'Glowing jack-o’-lantern autumn forest with deep violet fog and spooky horror key deals.',
    backdropUrl: EVENT_ASSETS.bgHalloween,
    backdropOverlayClass: 'from-[#1d1035]/65 via-[#120b24]/45 to-[#0B0D11]/85',
    accentBarClass: 'bg-orange-500',
    promoStrip: {
      prefix: 'SPOOKY',
      highlight: 'HORROR & RPG SALE',
      badge: 'UP TO -25%',
      bgClass: 'bg-gradient-to-r from-[#2e1065] via-[#4c1d95] to-[#7c2d12]',
      badgeClass: 'bg-[#F97316] text-white',
      action: { kind: 'product', productId: 'prd_elden_deluxe_key' },
    },
    cards: [
      {
        ...BASE_CARDS[0],
        title: 'NIGHTMARE PACK',
        subtitle: 'Dark fantasy & horror picks',
        imageUrl: EVENT_ASSETS.cardEclipseRpg,
        tag: 'SPOOKY',
        tagClass: 'bg-orange-500 text-zinc-950',
      },
      BASE_CARDS[1],
      { ...BASE_CARDS[2], title: 'STEAM TREATS', subtitle: 'No tricks, verified global keys' },
      {
        ...BASE_CARDS[3],
        title: 'SQUAD SURVIVAL',
        subtitle: 'Tactical co-op drops all week',
        imageUrl: EVENT_ASSETS.cardTacticalFps,
      },
    ],
  },
  {
    id: 'chinese_new_year',
    name: 'Chinese New Year',
    navLabel: 'Lunar NY',
    dateHint: 'Late Jan – Feb',
    description: 'Crimson & gold silk lanterns over a starry pavilion night sky with lucky red-envelope promos.',
    backdropUrl: EVENT_ASSETS.bgChineseNewYear,
    backdropOverlayClass: 'from-[#3b0a14]/65 via-[#2a0710]/40 to-[#0B0D11]/85',
    accentBarClass: 'bg-red-500',
    promoStrip: {
      prefix: 'LUNAR NEW YEAR',
      highlight: 'LUCKY RED PACKET DEALS',
      badge: 'SAVE -25%',
      bgClass: 'bg-gradient-to-r from-[#7f1d1d] via-[#b91c1c] to-[#7f1d1d]',
      badgeClass: 'bg-[#FBBF24] text-zinc-950',
      action: { kind: 'category', categoryId: 'cat_steam_wallet' },
    },
    cards: [
      {
        ...BASE_CARDS[0],
        title: 'LUCKY ENVELOPES',
        subtitle: 'Instant Steam & mobile credit',
        imageUrl: EVENT_ASSETS.cardGiftFlatLay,
        tag: 'LUNAR',
        tagClass: 'bg-amber-400 text-zinc-950',
      },
      BASE_CARDS[1],
      { ...BASE_CARDS[2], topCallout: 'Lucky -25%', tagClass: 'bg-red-600 text-white' },
      {
        ...BASE_CARDS[3],
        title: 'GOLD PASSES',
        subtitle: 'Game Pass & PSN top-ups',
        imageUrl: EVENT_ASSETS.cardTacticalFps,
      },
    ],
  },
  {
    id: 'khmer_new_year',
    name: 'Khmer New Year',
    navLabel: 'Khmer NY',
    dateHint: 'Apr 13 – Apr 16',
    description: 'Warm golden star & lotus lanterns lining Angkor silhouettes across calm twilight water.',
    backdropUrl: EVENT_ASSETS.bgKhmerNewYear,
    backdropOverlayClass: 'from-[#1a1608]/55 via-[#131722]/35 to-[#0B0D11]/85',
    accentBarClass: 'bg-amber-500',
    promoStrip: {
      prefix: 'CHAUL CHNAM THMEY',
      highlight: 'KHMER NEW YEAR FESTIVAL',
      badge: 'KHR READY',
      bgClass: 'bg-gradient-to-r from-[#78350f] via-[#b45309] to-[#1e3a8a]',
      badgeClass: 'bg-[#FBBF24] text-zinc-950',
      action: { kind: 'category', categoryId: 'cat_mobile_topup' },
    },
    cards: [
      {
        ...BASE_CARDS[0],
        title: 'SANGKRAN TOP-UP',
        subtitle: 'Mobile Arena credits & KHR pricing',
        imageUrl: '/src/assets/images/prod_mobile_topup_1798220175336.jpg',
        tag: 'FESTIVAL',
        tagClass: 'bg-amber-400 text-zinc-950',
      },
      BASE_CARDS[1],
      { ...BASE_CARDS[2], title: 'STEAM WALLET', subtitle: 'Redeem fast for the holiday' },
      {
        ...BASE_CARDS[3],
        title: 'RPG & CONSOLE',
        subtitle: 'PlayStation & Xbox festival picks',
        imageUrl: EVENT_ASSETS.cardEclipseRpg,
      },
    ],
  },
  {
    id: 'black_friday',
    name: 'Black Friday',
    navLabel: 'Black Friday',
    dateHint: 'Nov 20 – Nov 30',
    description: 'Ultra-sleek matte obsidian geometry with sharp gold and crimson lighting streaks.',
    backdropUrl: EVENT_ASSETS.bgBlackFriday,
    backdropOverlayClass: 'from-black/55 via-black/35 to-[#0B0D11]/90',
    accentBarClass: 'bg-amber-400',
    promoStrip: {
      prefix: 'BLACK FRIDAY',
      highlight: 'DOORBUSTER DIGITAL KEYS',
      badge: 'UP TO -25%',
      bgClass: 'bg-gradient-to-r from-[#09090b] via-[#18181b] to-[#450a0a]',
      badgeClass: 'bg-[#FBBF24] text-zinc-950',
      action: { kind: 'section', sectionId: 'catalog' },
    },
    cards: [
      {
        ...BASE_CARDS[0],
        title: 'BLACK FRIDAY PRO',
        subtitle: 'Best-selling software & wallets',
        imageUrl: EVENT_ASSETS.cardGiftFlatLay,
        tag: 'DOORBUSTER',
        tagClass: 'bg-amber-400 text-zinc-950',
      },
      BASE_CARDS[1],
      { ...BASE_CARDS[2], topCallout: 'Save -25%', tagClass: 'bg-zinc-100 text-zinc-950' },
      {
        ...BASE_CARDS[3],
        title: 'APEX & SHOOTERS',
        subtitle: 'PC keys & Game Pass drops',
        imageUrl: EVENT_ASSETS.cardTacticalFps,
      },
    ],
  },
  {
    id: 'summer_sale',
    name: 'Summer Vice Sale',
    navLabel: 'Summer Sale',
    dateHint: 'Jun 15 – Jul 31',
    description: 'Sun-drenched Miami sunset boulevard backdrop with Vice Coast pre-order wallet deals.',
    backdropUrl: EVENT_ASSETS.bgViceCoast,
    backdropOverlayClass: 'from-[#2e1042]/50 via-[#1b0f26]/35 to-[#0B0D11]/85',
    accentBarClass: 'bg-pink-500',
    promoStrip: {
      prefix: 'SUMMER SALE',
      highlight: 'VICE COAST WALLET WARM-UP',
      badge: 'FROM $25',
      bgClass: 'bg-gradient-to-r from-[#be185d] via-[#ea580c] to-[#0284c7]',
      badgeClass: 'bg-white text-zinc-950',
      action: { kind: 'category', categoryId: 'cat_playstation' },
    },
    cards: [
      {
        ...BASE_CARDS[0],
        title: 'SUMMER WALLETS',
        subtitle: 'PSN, Xbox & Steam cards ready',
        imageUrl: EVENT_ASSETS.cardGiftFlatLay,
        tag: 'SUMMER',
        tagClass: 'bg-pink-500 text-white',
      },
      BASE_CARDS[1],
      BASE_CARDS[2],
      {
        ...BASE_CARDS[3],
        title: 'NIGHT OPS KEYS',
        subtitle: 'Top multiplayer editions',
        imageUrl: EVENT_ASSETS.cardTacticalFps,
      },
    ],
  },
  {
    id: 'new_year',
    name: 'New Year Kickoff',
    navLabel: 'New Year',
    dateHint: 'Jan 1 – Jan 15',
    description: 'Midnight indigo countdown look highlighting fresh year releases and annual software licenses.',
    backdropUrl: EVENT_ASSETS.bgBlackFriday,
    backdropOverlayClass: 'from-[#0f172a]/70 via-[#172554]/45 to-[#0B0D11]/85',
    accentBarClass: 'bg-blue-500',
    promoStrip: {
      prefix: 'NEW YEAR',
      highlight: 'ANNUAL PASS & SOFTWARE DEALS',
      badge: '-24% OFF',
      bgClass: 'bg-gradient-to-r from-[#1e3a8a] via-[#1d4ed8] to-[#0f172a]',
      badgeClass: 'bg-[#FBBF24] text-zinc-950',
      action: { kind: 'category', categoryId: 'cat_software' },
    },
    cards: [
      {
        ...BASE_CARDS[0],
        title: '2027 PASSES',
        subtitle: 'Game Pass & console renewals',
        imageUrl: '/src/assets/images/prod_console_pass_1798220174666.jpg',
        tag: 'NEW YEAR',
        tagClass: 'bg-blue-500 text-white',
      },
      BASE_CARDS[1],
      BASE_CARDS[2],
      {
        ...BASE_CARDS[3],
        title: 'PRO SOFTWARE',
        subtitle: '1-year Workstation Pro license',
        imageUrl: '/src/assets/images/prod_software_license_1798220173774.jpg',
      },
    ],
  },
  {
    id: 'default',
    name: 'Evergreen Marketplace',
    navLabel: 'Hot Deals',
    dateHint: 'Year-round',
    description: 'Clean flagship digital marketplace theme with zero holiday overlays.',
    backdropUrl: EVENT_ASSETS.bgViceCoast,
    backdropOverlayClass: 'from-[#0B0D11]/75 via-[#0B0D11]/55 to-[#0B0D11]/90',
    accentBarClass: 'bg-blue-500',
    promoStrip: {
      prefix: 'NOVAKEY',
      highlight: 'INSTANT ENCRYPTED KEY DELIVERY',
      badge: 'USD / KHR',
      bgClass: 'bg-gradient-to-r from-[#0f172a] via-[#1d4ed8] to-[#0f172a]',
      badgeClass: 'bg-[#F97316] text-white',
      action: { kind: 'section', sectionId: 'catalog' },
    },
    cards: [
      {
        ...BASE_CARDS[0],
        title: 'GIFT WALLETS',
        subtitle: 'Steam, PSN & Xbox credit',
        imageUrl: EVENT_ASSETS.cardGiftFlatLay,
        tag: 'FEATURED',
        tagClass: 'bg-blue-600 text-white',
      },
      BASE_CARDS[1],
      BASE_CARDS[2],
      {
        ...BASE_CARDS[3],
        title: 'TACTICAL DROPS',
        subtitle: 'Top PC & console passes',
        imageUrl: EVENT_ASSETS.cardTacticalFps,
      },
    ],
  },
];

export function isSeasonalEventId(value: unknown): value is SeasonalEventId {
  return typeof value === 'string' && SEASONAL_EVENT_IDS.includes(value as SeasonalEventId);
}

export function getSeasonalEventById(id: string | null | undefined): SeasonalEventTheme {
  const match = SEASONAL_EVENTS.find((ev) => ev.id === id);
  return match ?? SEASONAL_EVENTS[0];
}
