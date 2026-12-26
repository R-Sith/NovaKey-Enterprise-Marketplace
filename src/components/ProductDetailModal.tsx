import { useEffect, useState } from 'react';
import { Heart, Package, ShoppingBag, Star, X } from 'lucide-react';
import {
  calculateDiscountPercent,
  formatMoney,
  type CurrencyCode,
  type MarketplaceProduct,
} from '../utils/catalog';

interface ProductReviewItem {
  id: string;
  username: string;
  rating: number;
  comment: string;
  verifiedPurchase: boolean;
  createdAt: string;
}

interface ProductDetailModalProps {
  product: MarketplaceProduct;
  categoryName: string;
  currency: CurrencyCode;
  relatedProducts: MarketplaceProduct[];
  isSignedIn?: boolean;
  onClose: () => void;
  onAddToCart: (product: MarketplaceProduct) => void;
  onSelectRelated: (product: MarketplaceProduct) => void;
  onOpenAuth?: () => void;
}

export function ProductDetailModal({
  product,
  categoryName,
  currency,
  relatedProducts,
  isSignedIn = false,
  onClose,
  onAddToCart,
  onSelectRelated,
  onOpenAuth,
}: ProductDetailModalProps) {
  const [imageFailed, setImageFailed] = useState(false);
  const [reviews, setReviews] = useState<ProductReviewItem[]>([]);
  const [averageRating, setAverageRating] = useState(0);
  const [wishlisted, setWishlisted] = useState(false);
  const [wishBusy, setWishBusy] = useState(false);

  const finalCents = Math.max(0, product.priceCents - product.discountCents);
  const discountPct = calculateDiscountPercent(product.priceCents, product.discountCents);
  const primaryImage = product.imageUrls[0];

  useEffect(() => {
    setImageFailed(false);
    fetch(`/api/v1/store/products/${encodeURIComponent(product.id)}/reviews`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { items?: ProductReviewItem[]; averageRating?: number } | null) => {
        setReviews(data?.items ?? []);
        setAverageRating(data?.averageRating ?? 0);
      })
      .catch(() => undefined);

    if (isSignedIn) {
      fetch('/api/v1/customer/wishlist', { credentials: 'include' })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { items?: Array<{ productId: string }> } | null) => {
          setWishlisted(Boolean(data?.items?.some((item) => item.productId === product.id)));
        })
        .catch(() => undefined);
    } else {
      setWishlisted(false);
    }
  }, [product.id, isSignedIn]);

  async function handleToggleWishlist() {
    if (!isSignedIn) {
      onClose();
      onOpenAuth?.();
      return;
    }
    setWishBusy(true);
    try {
      if (wishlisted) {
        await fetch(`/api/v1/customer/wishlist/${encodeURIComponent(product.id)}`, {
          method: 'DELETE',
          credentials: 'include',
        });
        setWishlisted(false);
      } else {
        await fetch(`/api/v1/customer/wishlist/${encodeURIComponent(product.id)}`, {
          method: 'POST',
          credentials: 'include',
        });
        setWishlisted(true);
      }
    } finally {
      setWishBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdp-title"
      onClick={onClose}
    >
      <div
        className="relative max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-[#11141C]"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close product details"
          className="absolute right-4 top-4 z-10 inline-flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-200 bg-white/90 text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900/90 dark:text-zinc-200 dark:hover:bg-zinc-800"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="grid items-stretch gap-0 md:grid-cols-2">
          <div className="aspect-[4/3] w-full overflow-hidden bg-zinc-100 md:aspect-auto md:min-h-[380px] dark:bg-zinc-900">
            {primaryImage && !imageFailed ? (
              <img
                src={primaryImage}
                alt={product.title}
                referrerPolicy="no-referrer"
                onError={() => setImageFailed(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center text-zinc-500">
                <Package className="mb-2 h-10 w-10" />
                <span className="text-sm">{categoryName}</span>
              </div>
            )}
          </div>

          <div className="flex flex-col justify-between p-6 md:p-8">
            <div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                {categoryName} · {product.region} · {product.sku}
              </p>

              <h2
                id="pdp-title"
                className="font-display mt-2 text-2xl font-semibold tracking-tight text-zinc-950 dark:text-white"
              >
                {product.title}
              </h2>

              <div className="mt-3 flex items-center gap-1.5 text-xs text-zinc-600 dark:text-zinc-400">
                <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                <span className="font-medium tabular-nums text-zinc-900 dark:text-zinc-200">
                  {reviews.length > 0 ? averageRating.toFixed(1) : 'New'}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {reviews.length > 0
                    ? `${reviews.length} customer review${reviews.length === 1 ? '' : 's'}`
                    : 'Verified digital delivery'}
                </span>
              </div>

              <p className="mt-4 text-sm leading-relaxed text-zinc-600 dark:text-zinc-300">
                {product.description}
              </p>

              <dl className="mt-6 space-y-2 border-y border-zinc-200 py-4 text-xs dark:border-zinc-800">
                <div className="flex justify-between">
                  <dt className="text-zinc-500 dark:text-zinc-400">Delivery</dt>
                  <dd className="font-medium text-zinc-900 dark:text-zinc-100">
                    Automatic after payment verification
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-zinc-500 dark:text-zinc-400">Region</dt>
                  <dd className="font-medium text-zinc-900 dark:text-zinc-100">{product.region}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-zinc-500 dark:text-zinc-400">Availability</dt>
                  <dd className="font-medium tabular-nums text-zinc-900 dark:text-zinc-100">
                    {product.stockAvailable > 0
                      ? `${product.stockAvailable} encrypted codes ready`
                      : 'Currently out of stock'}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="mt-6">
              <div className="flex items-baseline gap-3">
                <span className="font-mono text-2xl font-semibold tabular-nums text-zinc-950 dark:text-white">
                  {formatMoney(finalCents, currency)}
                </span>
                {discountPct > 0 && (
                  <>
                    <span className="font-mono text-sm tabular-nums text-zinc-500 line-through">
                      {formatMoney(product.priceCents, currency)}
                    </span>
                    <span className="text-xs font-medium text-blue-600 dark:text-blue-400">
                      Save {discountPct}%
                    </span>
                  </>
                )}
              </div>

              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  disabled={product.stockAvailable <= 0}
                  onClick={() => {
                    onAddToCart(product);
                    onClose();
                  }}
                  className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-lg bg-blue-600 px-6 text-sm font-semibold text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <ShoppingBag className="h-4 w-4" />
                  {product.stockAvailable > 0 ? 'Add to Bag' : 'Out of Stock'}
                </button>
                <button
                  type="button"
                  disabled={wishBusy}
                  onClick={handleToggleWishlist}
                  aria-label={wishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
                  className={`inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                    wishlisted
                      ? 'border-rose-500/40 bg-rose-500/10 text-rose-500'
                      : 'border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800'
                  }`}
                >
                  <Heart className={`h-4 w-4 ${wishlisted ? 'fill-current' : ''}`} />
                </button>
              </div>
            </div>
          </div>
        </div>

        {reviews.length > 0 && (
          <div className="border-t border-zinc-200 p-6 md:px-8 dark:border-zinc-800">
            <h3 className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">
              Customer Reviews ({reviews.length})
            </h3>
            <div className="mt-3 space-y-2.5">
              {reviews.slice(0, 4).map((rev) => (
                <div
                  key={rev.id}
                  className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-xs dark:border-zinc-800 dark:bg-zinc-900/60"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-zinc-900 dark:text-white">
                      {rev.username}
                      {rev.verifiedPurchase && (
                        <span className="ml-2 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                          Verified purchase
                        </span>
                      )}
                    </span>
                    <span className="font-mono text-amber-500">
                      {'★'.repeat(rev.rating)}
                      {'☆'.repeat(5 - rev.rating)}
                    </span>
                  </div>
                  <p className="mt-1 text-zinc-600 dark:text-zinc-300">{rev.comment}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {relatedProducts.length > 0 && (
          <div className="border-t border-zinc-200 p-6 md:px-8 dark:border-zinc-800">
            <h3 className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">
              Related Products
            </h3>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              {relatedProducts.slice(0, 3).map((rel) => (
                <button
                  key={rel.id}
                  type="button"
                  onClick={() => onSelectRelated(rel)}
                  className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-left transition-colors hover:border-blue-500/50 dark:border-zinc-800 dark:bg-zinc-900/60"
                >
                  <p className="truncate text-xs font-semibold text-zinc-900 dark:text-white">
                    {rel.title}
                  </p>
                  <p className="mt-1 font-mono text-xs tabular-nums text-zinc-600 dark:text-zinc-400">
                    {formatMoney(Math.max(0, rel.priceCents - rel.discountCents), currency)} ·{' '}
                    {rel.region}
                  </p>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
