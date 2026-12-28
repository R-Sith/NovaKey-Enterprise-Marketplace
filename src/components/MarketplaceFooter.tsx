import { Moon, Sun } from 'lucide-react';
import type { CurrencyCode, MarketplaceCategory } from '../utils/catalog';

interface MarketplaceFooterProps {
  categories: MarketplaceCategory[];
  currency: CurrencyCode;
  theme: 'dark' | 'light';
  isStaff: boolean;
  onSelectCategory: (categoryId: string) => void;
  onCurrencyChange: (currency: CurrencyCode) => void;
  onToggleTheme: () => void;
  onOpenAuth: () => void;
  onOpenVault: () => void;
  onOpenOrders: () => void;
  onOpenDashboard: () => void;
  onOpenEnterprise: (tab: 'admin' | 'security' | 'builder' | 'reseller') => void;
}

export function MarketplaceFooter({
  categories,
  currency,
  theme,
  isStaff,
  onSelectCategory,
  onCurrencyChange,
  onToggleTheme,
  onOpenAuth,
  onOpenVault,
  onOpenOrders,
  onOpenDashboard,
  onOpenEnterprise,
}: MarketplaceFooterProps) {
  return (
    <footer className="border-t border-zinc-200 bg-white dark:border-zinc-800/80 dark:bg-[#0C0E14]">
      <div className="mx-auto max-w-[1240px] px-4 py-14 sm:px-6">
        <div className="grid gap-10 md:grid-cols-4">
          <div className="md:col-span-2">
            <a
              href="#top"
              className="font-display text-xl font-bold tracking-tight text-zinc-950 dark:text-white"
            >
              NovaKey
            </a>
            <p className="mt-3 max-w-sm text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
              Verified digital gift cards, PC game keys, console memberships, mobile top-ups, and
              software licenses backed by encrypted vault delivery.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <label htmlFor="footer-currency" className="sr-only">
                Currency
              </label>
              <select
                id="footer-currency"
                value={currency}
                onChange={(e) => onCurrencyChange(e.target.value as CurrencyCode)}
                className="h-9 rounded-lg border border-zinc-300 bg-zinc-50 px-3 text-xs font-medium text-zinc-800 focus:border-orange-500 focus:outline-none dark:border-zinc-700 dark:bg-[#141821] dark:text-zinc-200"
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
                className="inline-flex h-9 items-center gap-2 whitespace-nowrap shrink-0 rounded-lg border border-zinc-300 bg-zinc-50 px-3 text-xs font-medium text-zinc-800 transition-colors hover:bg-zinc-200/70 dark:border-zinc-700 dark:bg-[#141821] dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                {theme === 'dark' ? (
                  <>
                    <Sun className="h-3.5 w-3.5" />
                    Light Mode
                  </>
                ) : (
                  <>
                    <Moon className="h-3.5 w-3.5" />
                    Dark Mode
                  </>
                )}
              </button>
            </div>
          </div>

          <div>
            <h3 className="text-xs font-semibold tracking-wide text-zinc-500 dark:text-zinc-400">
              Categories
            </h3>
            <ul className="mt-4 space-y-2.5 text-sm">
              {categories.slice(0, 6).map((cat) => (
                <li key={cat.id}>
                  <a
                    href="#catalog"
                    onClick={() => onSelectCategory(cat.id)}
                    className="text-zinc-600 transition-colors hover:text-orange-600 dark:text-zinc-400 dark:hover:text-orange-400"
                  >
                    {cat.name}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="text-xs font-semibold tracking-wide text-zinc-500 dark:text-zinc-400">
              Marketplace
            </h3>
            <ul className="mt-4 space-y-2.5 text-sm">
              <li>
                <a
                  href="#trending"
                  className="text-zinc-600 transition-colors hover:text-orange-600 dark:text-zinc-400 dark:hover:text-orange-400"
                >
                  Trending Keys
                </a>
              </li>
              <li>
                <a
                  href="#support"
                  className="text-zinc-600 transition-colors hover:text-orange-600 dark:text-zinc-400 dark:hover:text-orange-400"
                >
                  Delivery Guarantee
                </a>
              </li>
              <li>
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="text-zinc-600 transition-colors hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white"
                >
                  Account &amp; Security
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={onOpenDashboard}
                  className="text-zinc-600 transition-colors hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white"
                >
                  Dashboard &amp; Wallet
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={onOpenOrders}
                  className="text-zinc-600 transition-colors hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white"
                >
                  My Orders &amp; Codes
                </button>
              </li>
              {isStaff && (
                <>
                  <li>
                    <button
                      type="button"
                      onClick={onOpenVault}
                      className="text-zinc-600 transition-colors hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white"
                    >
                      Inventory Vault Console
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      onClick={() => onOpenEnterprise('admin')}
                      className="text-zinc-600 transition-colors hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white"
                    >
                      Admin &amp; Security Center
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      onClick={() => onOpenEnterprise('builder')}
                      className="text-zinc-600 transition-colors hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white"
                    >
                      Website Builder
                    </button>
                  </li>
                </>
              )}
              <li>
                <button
                  type="button"
                  onClick={() => onOpenEnterprise('reseller')}
                  className="text-zinc-600 transition-colors hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white"
                >
                  Reseller Hub
                </button>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-12 flex flex-wrap items-center justify-between gap-4 border-t border-zinc-200 pt-6 text-xs text-zinc-500 dark:border-zinc-800/80 dark:text-zinc-500">
          <p>© {new Date().getFullYear()} NovaKey Enterprise Marketplace. All rights reserved.</p>
          <p>AES-256-GCM encrypted code vault · Regional verification enabled</p>
        </div>
      </div>
    </footer>
  );
}
