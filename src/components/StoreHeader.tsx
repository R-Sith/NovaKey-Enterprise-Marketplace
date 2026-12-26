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
    <header className="sticky top-0 z-30 border-b border-zinc-200/80 bg-[#F6F7F9]/90 backdrop-blur-md dark:border-zinc-800/80 dark:bg-[#090B10]/90">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-6 py-4">
        <a
          href="#top"
          className="font-display whitespace-nowrap shrink-0 text-xl font-semibold tracking-tight text-zinc-950 dark:text-white"
        >
          NovaKey
        </a>

        <nav
          aria-label="Primary navigation"
          className="hidden items-center gap-7 text-sm font-medium text-zinc-600 md:flex dark:text-zinc-400"
        >
          <a
            href="#catalog"
            className="whitespace-nowrap shrink-0 transition-colors hover:text-zinc-950 dark:hover:text-white"
          >
            Catalog
          </a>
          <a
            href="#categories"
            className="whitespace-nowrap shrink-0 transition-colors hover:text-zinc-950 dark:hover:text-white"
          >
            Categories
          </a>
          <a
            href="#featured"
            className="whitespace-nowrap shrink-0 transition-colors hover:text-zinc-950 dark:hover:text-white"
          >
            Featured
          </a>
          <a
            href="#support"
            className="whitespace-nowrap shrink-0 transition-colors hover:text-zinc-950 dark:hover:text-white"
          >
            Support
          </a>
          <button
            type="button"
            onClick={onOpenVault}
            className="whitespace-nowrap shrink-0 transition-colors hover:text-zinc-950 dark:hover:text-white"
          >
            Vault
          </button>
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onOpenAuth}
            aria-label={signedInName ? `Account ${signedInName}` : 'Sign in'}
            className="inline-flex h-10 items-center gap-2 whitespace-nowrap shrink-0 rounded-lg px-3 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-200/60 hover:text-zinc-950 dark:text-zinc-300 dark:hover:bg-zinc-800/80 dark:hover:text-white"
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
            className="inline-flex h-10 items-center gap-2 whitespace-nowrap shrink-0 rounded-lg bg-blue-600 px-4 text-sm font-medium text-white transition-colors hover:bg-blue-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#090B10]"
          >
            <ShoppingBag className="h-4 w-4" />
            <span className="tabular-nums">Bag ({cartCount})</span>
          </button>
        </div>
      </div>
    </header>
  );
}
