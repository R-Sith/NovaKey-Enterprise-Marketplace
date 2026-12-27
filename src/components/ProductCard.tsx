import { useState } from 'react';
import { Package, Plus } from 'lucide-react';
import {
  calculateDiscountPercent,
  formatMoney,
  type CurrencyCode,
  type MarketplaceProduct,
} from '../utils/catalog';

interface ProductCardProps {
  product: MarketplaceProduct;
  categoryName: string;
  currency: CurrencyCode;
  onSelect: (product: MarketplaceProduct) => void;
  onAddToCart: (product: MarketplaceProduct) => void;
}

export function ProductCard({
  product,
  categoryName,
  currency,
  onSelect,
  onAddToCart,
}: ProductCardProps) {
  const [imageFailed, setImageFailed] = useState(false);
  const finalCents = Math.max(0, product.priceCents - product.discountCents);
  const discountPct = calculateDiscountPercent(product.priceCents, product.discountCents);
  const primaryImage = product.imageUrls[0];

  return (
    <article className="group flex flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white transition-[transform,border-color] duration-200 ease-out hover:-translate-y-0.5 hover:border-orange-500/50 dark:border-zinc-800 dark:bg-[#141821] dark:hover:border-orange-500/60">
      <button
        type="button"
        onClick={() => onSelect(product)}
        aria-label={`View details for ${product.title}`}
        className="relative aspect-[4/3] w-full overflow-hidden bg-zinc-200/70 text-left dark:bg-zinc-900"
      >
        {primaryImage && !imageFailed ? (
          <img
            src={primaryImage}
            alt={product.title}
            referrerPolicy="no-referrer"
            onError={() => setImageFailed(true)}
            className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.04]"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-zinc-200 to-zinc-300 p-6 text-zinc-500 dark:from-zinc-800 dark:to-zinc-900 dark:text-zinc-400">
            <Package className="mb-2 h-8 w-8 opacity-70" />
            <span className="text-xs font-medium">{categoryName}</span>
          </div>
        )}
        {discountPct > 0 && (
          <span className="absolute left-3 top-3 rounded-md bg-orange-500 px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-white shadow-sm">
            -{discountPct}%
          </span>
        )}
      </button>

      <div className="flex flex-1 flex-col justify-between p-5">
        <div>
          <p className="flex flex-wrap items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
            <span className="font-medium text-zinc-700 dark:text-zinc-300">{categoryName}</span>
            <span aria-hidden="true">·</span>
            <span>{product.region}</span>
            <span aria-hidden="true">·</span>
            <span>Digital Key</span>
          </p>

          <button
            type="button"
            onClick={() => onSelect(product)}
            className="mt-2 block text-left"
          >
            <h3 className="font-display text-base font-bold leading-snug text-zinc-950 transition-colors group-hover:text-orange-600 dark:text-white dark:group-hover:text-orange-400">
              {product.title}
            </h3>
          </button>

          <p className="mt-1.5 line-clamp-2 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
            {product.description}
          </p>
        </div>

        <div className="mt-5 flex items-end justify-between gap-3 border-t border-zinc-100 pt-4 dark:border-zinc-800/80">
          <div>
            <p className="font-mono text-lg font-semibold tabular-nums text-zinc-950 dark:text-white">
              {formatMoney(finalCents, currency)}
            </p>
            <p className="mt-0.5 text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
              {product.discountCents > 0 ? (
                <span className="mr-2 line-through">{formatMoney(product.priceCents, currency)}</span>
              ) : null}
              <span>
                {product.stockAvailable > 0 ? `${product.stockAvailable} in stock` : 'Out of stock'}
              </span>
            </p>
          </div>

          <button
            type="button"
            disabled={product.stockAvailable <= 0}
            onClick={() => onAddToCart(product)}
            aria-label={`Add ${product.title} to bag`}
            className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-orange-500 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-orange-600 disabled:cursor-not-allowed disabled:bg-zinc-300 disabled:text-zinc-500 dark:disabled:bg-zinc-800 dark:disabled:text-zinc-500"
          >
            <Plus className="h-3.5 w-3.5" />
            Add
          </button>
        </div>
      </div>
    </article>
  );
}
