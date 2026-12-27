import { ShoppingBag, User } from 'lucide-react';

interface StoreHeaderProps {
  cartCount: number;
  signedInName: string | null;
  onOpenCart: () => void;
  onOpenAuth: () => void;
  onOpenVault: () => void;
}

export function StoreHeader({
  cartCount,
  signedInName,
  onOpenCart,
  onOpenAuth,
  onOpenVault,
}: StoreHeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-zinc-200/90 bg-white/95 backdrop-blur-md dark:border-zinc-800/90 dark:bg-[#0C0E14]/95">
      <div className="mx-auto flex max-w-[1240px] items-center justify-between gap-8 px-4 py-3.5 sm:px-6">
        <a
          href="#top"
          className="font-display whitespace-nowrap shrink-0 text-xl font-bold tracking-tight text-zinc-950 dark:text-white"
        >
          NovaKey
        </a>

        <nav
          aria-label="Primary navigation"
          className="hidden items-center gap-7 text-sm font-medium text-zinc-600 md:flex dark:text-zinc-300"
        >
          <a
            href="#trending"
            className="whitespace-nowrap shrink-0 transition-colors hover:text-orange-600 dark:hover:text-orange-400"
          >
            Trending
          </a>
          <a
            href="#catalog"
            className="whitespace-nowrap shrink-0 transition-colors hover:text-orange-600 dark:hover:text-orange-400"
          >
            Catalog
          </a>
          <a
            href="#spotlight"
            className="whitespace-nowrap shrink-0 transition-colors hover:text-orange-600 dark:hover:text-orange-400"
          >
            Spotlights
          </a>
          <a
            href="#support"
            className="whitespace-nowrap shrink-0 transition-colors hover:text-orange-600 dark:hover:text-orange-400"
          >
            Support
          </a>
          <button
            type="button"
            onClick={onOpenVault}
            className="whitespace-nowrap shrink-0 transition-colors hover:text-orange-600 dark:hover:text-orange-400"
          >
            Vault
          </button>
        </nav>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onOpenAuth}
            aria-label={signedInName ? `Account ${signedInName}` : 'Sign in'}
            className="inline-flex h-10 items-center gap-2 whitespace-nowrap shrink-0 rounded-lg px-3 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-300 dark:hover:bg-zinc-800/80 dark:hover:text-white"
          >
            <User className="h-4 w-4" />
            <span className="hidden max-w-[110px] truncate sm:inline">
              {signedInName ?? 'Sign In'}
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenCart}
            aria-label={`Shopping bag with ${cartCount} items`}
            className="inline-flex h-10 items-center gap-2 whitespace-nowrap shrink-0 rounded-lg bg-orange-500 px-4 text-sm font-semibold text-white transition-colors hover:bg-orange-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#0C0E14]"
          >
            <ShoppingBag className="h-4 w-4" />
            <span className="tabular-nums">Bag ({cartCount})</span>
          </button>
        </div>
      </div>
    </header>
  );
}
