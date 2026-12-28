import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import {
  Archive,
  Check,
  KeyRound,
  PackagePlus,
  PauseCircle,
  PlayCircle,
  Plus,
} from 'lucide-react';
import type { MarketplaceCategory } from '../utils/catalog';
import {
  parseOptionalCodesLines,
  parseUsdToCents,
  slugifyTitle,
  suggestSkuFromTitle,
} from '../utils/productForm';

interface AdminProductRow {
  id: string;
  sku: string;
  slug: string;
  title: string;
  description: string;
  categoryId: string;
  region: string;
  currency: string;
  priceCents: number;
  discountCents: number;
  imageUrls: string[];
  isActive: boolean;
  stockAvailable: number;
  stockReserved?: number;
  stockSold?: number;
}

interface AdminProductsPanelProps {
  categories: MarketplaceCategory[];
  onStoreChanged: () => void;
  onOpenVault: () => void;
  onOk: (message: string) => void;
  onError: (err: unknown) => void;
}

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: { message?: string; details?: { fields?: Record<string, string> } };
  } & T;
  if (!res.ok) {
    const fieldMsg = data.error?.details?.fields
      ? Object.values(data.error.details.fields).filter(Boolean).join(' · ')
      : '';
    throw new Error(fieldMsg || data.error?.message || `Request failed (${res.status})`);
  }
  return data;
}

function usd(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

export function AdminProductsPanel({
  categories,
  onStoreChanged,
  onOpenVault,
  onOk,
  onError,
}: AdminProductsPanelProps) {
  const [items, setItems] = useState<AdminProductRow[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [busy, setBusy] = useState(false);

  // Add new item form state
  const [title, setTitle] = useState('');
  const [sku, setSku] = useState('');
  const [slug, setSlug] = useState('');
  const [skuTouched, setSkuTouched] = useState(false);
  const [slugTouched, setSlugTouched] = useState(false);
  const [categoryId, setCategoryId] = useState(categories[0]?.id ?? 'cat_steam_keys');
  const [region, setRegion] = useState('GLOBAL');
  const [priceUsd, setPriceUsd] = useState('19.99');
  const [discountUsd, setDiscountUsd] = useState('0');
  const [imageUrl, setImageUrl] = useState('');
  const [description, setDescription] = useState('');
  const [initialCodes, setInitialCodes] = useState('');

  // Quick row actions
  const [stockingProductId, setStockingProductId] = useState<string | null>(null);
  const [quickCodes, setQuickCodes] = useState('');
  const [editingPriceId, setEditingPriceId] = useState<string | null>(null);
  const [editPriceValue, setEditPriceValue] = useState('');

  useEffect(() => {
    if (categories.length > 0 && !categories.some((c) => c.id === categoryId)) {
      setCategoryId(categories[0].id);
    }
  }, [categories, categoryId]);

  const onErrorRef = useRef(onError);
  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  const loadProducts = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await apiJson<{ items: AdminProductRow[] }>('/api/v1/admin/products');
      setItems(res.items ?? []);
    } catch (err) {
      onErrorRef.current(err);
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  function handleTitleChange(nextTitle: string) {
    setTitle(nextTitle);
    if (!slugTouched) {
      setSlug(slugifyTitle(nextTitle));
    }
    if (!skuTouched) {
      setSku(suggestSkuFromTitle(nextTitle, region));
    }
  }

  function handleRegionChange(nextRegion: string) {
    const upper = nextRegion.toUpperCase();
    setRegion(upper);
    if (!skuTouched && title.trim()) {
      setSku(suggestSkuFromTitle(title, upper));
    }
  }

  async function handleCreateProduct(e: FormEvent) {
    e.preventDefault();
    const priceCents = parseUsdToCents(priceUsd);
    const discountCents = parseUsdToCents(discountUsd || '0');
    if (priceCents === null) {
      onError(new Error('Enter a valid price in USD (for example 19.99).'));
      return;
    }
    if (discountCents === null || discountCents > priceCents) {
      onError(new Error('Discount must be a valid amount not higher than the price.'));
      return;
    }

    const cleanImage = imageUrl.trim();
    const finalSlug = (slug || slugifyTitle(title)).trim().toLowerCase();
    const finalSku = (sku || suggestSkuFromTitle(title, region)).trim().toUpperCase();
    const codesList = parseOptionalCodesLines(initialCodes);

    setBusy(true);
    try {
      const created = await apiJson<{ item: AdminProductRow }>('/api/v1/admin/products', {
        method: 'POST',
        body: JSON.stringify({
          sku: finalSku,
          slug: finalSlug,
          title: title.trim(),
          description: description.trim(),
          categoryId,
          region: region.trim().toUpperCase() || 'GLOBAL',
          currency: 'USD',
          priceCents,
          discountCents,
          imageUrls: cleanImage ? [cleanImage] : [],
        }),
      });

      let importedText = '';
      if (codesList.length > 0 && created.item?.id) {
        try {
          const imp = await apiJson<{
            insertedCount?: number;
            duplicateCount?: number;
          }>('/api/v1/admin/codes/import', {
            method: 'POST',
            body: JSON.stringify({
              productId: created.item.id,
              source: 'MANUAL',
              codes: codesList,
            }),
          });
          importedText = ` and added ${imp.insertedCount ?? codesList.length} key(s) to stock`;
        } catch (impErr) {
          onError(
            new Error(
              `Item "${created.item.title}" was created, but keys failed to import: ${
                impErr instanceof Error ? impErr.message : 'Unknown error'
              }`,
            ),
          );
          await loadProducts();
          onStoreChanged();
          return;
        }
      }

      onOk(`Added "${created.item.title}" to your store${importedText}!`);
      setTitle('');
      setSku('');
      setSlug('');
      setSkuTouched(false);
      setSlugTouched(false);
      setPriceUsd('19.99');
      setDiscountUsd('0');
      setImageUrl('');
      setDescription('');
      setInitialCodes('');
      await loadProducts();
      onStoreChanged();
    } catch (err) {
      onError(err);
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleActive(item: AdminProductRow) {
    try {
      await apiJson(`/api/v1/admin/products/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !item.isActive }),
      });
      onOk(`${item.title} is now ${!item.isActive ? 'live in the store' : 'paused'}.`);
      await loadProducts();
      onStoreChanged();
    } catch (err) {
      onError(err);
    }
  }

  async function handleSavePrice(item: AdminProductRow) {
    const nextPriceCents = parseUsdToCents(editPriceValue);
    if (nextPriceCents === null) {
      onError(new Error('Enter a valid price in USD (for example 24.99).'));
      return;
    }
    const nextDiscount = Math.min(item.discountCents, nextPriceCents);
    try {
      await apiJson(`/api/v1/admin/products/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ priceCents: nextPriceCents, discountCents: nextDiscount }),
      });
      setEditingPriceId(null);
      setEditPriceValue('');
      onOk(`Updated price for ${item.title} to ${usd(nextPriceCents)}.`);
      await loadProducts();
      onStoreChanged();
    } catch (err) {
      onError(err);
    }
  }

  async function handleQuickImportCodes(item: AdminProductRow) {
    const codes = parseOptionalCodesLines(quickCodes);
    if (codes.length === 0) {
      onError(new Error('Paste at least one key (4+ characters) on its own line.'));
      return;
    }
    setBusy(true);
    try {
      const imp = await apiJson<{ insertedCount?: number; duplicateCount?: number }>(
        '/api/v1/admin/codes/import',
        {
          method: 'POST',
          body: JSON.stringify({
            productId: item.id,
            source: 'MANUAL',
            codes,
          }),
        },
      );
      setQuickCodes('');
      setStockingProductId(null);
      onOk(
        `Encrypted ${imp.insertedCount ?? codes.length} key(s) into ${item.title}` +
          (imp.duplicateCount ? ` (${imp.duplicateCount} duplicate skipped)` : '') +
          '.',
      );
      await loadProducts();
      onStoreChanged();
    } catch (err) {
      onError(err);
    } finally {
      setBusy(false);
    }
  }

  const categoryName = (id: string) => categories.find((c) => c.id === id)?.name ?? id;

  return (
    <div className="space-y-6">
      {/* Header row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-bold tracking-tight">
            Store Products &amp; Stock
          </h3>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            Create new listings, set prices, upload encrypted keys/codes, and pause or publish
            items directly from your Admin Console.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenVault}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3.5 text-xs font-semibold text-zinc-800 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:bg-[#11141C] dark:text-zinc-200 dark:hover:bg-zinc-800"
        >
          <Archive className="h-3.5 w-3.5" />
          Full Inventory Vault (CSV)
        </button>
      </div>

      {/* Add New Item form */}
      <form
        onSubmit={handleCreateProduct}
        className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 sm:p-5 dark:border-zinc-800 dark:bg-[#11141C]"
      >
        <div className="flex items-center gap-2">
          <PackagePlus className="h-4 w-4 text-blue-600 dark:text-blue-400" />
          <h4 className="text-sm font-semibold">Add New Item to Store</h4>
        </div>

        <div className="mt-4 grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
          <div className="sm:col-span-2">
            <label
              htmlFor="adm-prod-title"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              Item Title *
            </label>
            <input
              id="adm-prod-title"
              required
              minLength={3}
              value={title}
              onChange={(e) => handleTitleChange(e.target.value)}
              placeholder="e.g. Steam Wallet $25 Gift Card"
              className="mt-1 h-10 w-full rounded-lg border border-zinc-300 bg-white px-3 text-sm sm:text-xs dark:border-zinc-700 dark:bg-[#0D1017] dark:text-white"
            />
          </div>

          <div>
            <label
              htmlFor="adm-prod-cat"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              Category *
            </label>
            <select
              id="adm-prod-cat"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-zinc-300 bg-white px-3 text-sm sm:text-xs dark:border-zinc-700 dark:bg-[#0D1017] dark:text-white"
            >
              {categories.length > 0 ? (
                categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))
              ) : (
                <option value="cat_steam_keys">Steam Keys</option>
              )}
            </select>
          </div>

          <div>
            <label
              htmlFor="adm-prod-sku"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              SKU *
            </label>
            <input
              id="adm-prod-sku"
              required
              value={sku}
              onChange={(e) => {
                setSkuTouched(true);
                setSku(e.target.value.toUpperCase());
              }}
              placeholder="STM-WAL-25-GL"
              className="mt-1 h-10 w-full rounded-lg border border-zinc-300 bg-white px-3 font-mono text-xs dark:border-zinc-700 dark:bg-[#0D1017] dark:text-white"
            />
          </div>

          <div>
            <label
              htmlFor="adm-prod-slug"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              URL Slug *
            </label>
            <input
              id="adm-prod-slug"
              required
              value={slug}
              onChange={(e) => {
                setSlugTouched(true);
                setSlug(e.target.value.toLowerCase());
              }}
              placeholder="steam-wallet-25-gift-card"
              className="mt-1 h-10 w-full rounded-lg border border-zinc-300 bg-white px-3 font-mono text-xs dark:border-zinc-700 dark:bg-[#0D1017] dark:text-white"
            />
          </div>

          <div>
            <label
              htmlFor="adm-prod-region"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              Region *
            </label>
            <input
              id="adm-prod-region"
              required
              value={region}
              onChange={(e) => handleRegionChange(e.target.value)}
              placeholder="GLOBAL"
              className="mt-1 h-10 w-full rounded-lg border border-zinc-300 bg-white px-3 font-mono text-xs dark:border-zinc-700 dark:bg-[#0D1017] dark:text-white"
            />
          </div>

          <div>
            <label
              htmlFor="adm-prod-price"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              Price (USD) *
            </label>
            <input
              id="adm-prod-price"
              type="number"
              step="0.01"
              min="0"
              required
              value={priceUsd}
              onChange={(e) => setPriceUsd(e.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-zinc-300 bg-white px-3 font-mono text-xs dark:border-zinc-700 dark:bg-[#0D1017] dark:text-white"
            />
          </div>

          <div>
            <label
              htmlFor="adm-prod-discount"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              Discount (USD)
            </label>
            <input
              id="adm-prod-discount"
              type="number"
              step="0.01"
              min="0"
              value={discountUsd}
              onChange={(e) => setDiscountUsd(e.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-zinc-300 bg-white px-3 font-mono text-xs dark:border-zinc-700 dark:bg-[#0D1017] dark:text-white"
            />
          </div>

          <div>
            <label
              htmlFor="adm-prod-img"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              Image URL (optional)
            </label>
            <input
              id="adm-prod-img"
              value={imageUrl}
              onChange={(e) => setImageUrl(e.target.value)}
              placeholder="https://... or /assets/real/steam-deck.png"
              className="mt-1 h-10 w-full rounded-lg border border-zinc-300 bg-white px-3 text-xs dark:border-zinc-700 dark:bg-[#0D1017] dark:text-white"
            />
          </div>

          <div className="sm:col-span-2 lg:col-span-2">
            <label
              htmlFor="adm-prod-desc"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              Description *
            </label>
            <textarea
              id="adm-prod-desc"
              required
              minLength={5}
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Instant digital key delivered straight to the buyer's encrypted order vault."
              className="mt-1 w-full rounded-lg border border-zinc-300 bg-white p-3 text-xs dark:border-zinc-700 dark:bg-[#0D1017] dark:text-white"
            />
          </div>

          <div>
            <label
              htmlFor="adm-prod-codes"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              Initial Keys / Codes (optional)
            </label>
            <textarea
              id="adm-prod-codes"
              rows={3}
              value={initialCodes}
              onChange={(e) => setInitialCodes(e.target.value)}
              placeholder={'One code per line\nXXXX-YYYY-ZZZZ'}
              className="mt-1 w-full rounded-lg border border-zinc-300 bg-white p-2.5 font-mono text-[11px] dark:border-zinc-700 dark:bg-[#0D1017] dark:text-white"
            />
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
            Keys pasted above are encrypted with AES-256-GCM before saving so your item is ready to
            sell right away.
          </p>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-[#1472FF] px-5 text-xs font-semibold text-white transition-colors hover:bg-[#0D5CE0] disabled:opacity-50 sm:w-auto"
          >
            <Plus className="h-4 w-4" />
            {busy ? 'Saving...' : 'Add Item to Store'}
          </button>
        </div>
      </form>

      {/* Current catalog list */}
      <div className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-sm font-semibold">Current Store Items ({items.length})</h4>
          {loadingList && <span className="text-[11px] text-zinc-500">Refreshing...</span>}
        </div>

        {items.length === 0 ? (
          <p className="mt-3 text-xs text-zinc-500">
            No products yet. Add your first item using the form above.
          </p>
        ) : (
          <div className="mt-3 divide-y divide-zinc-200/80 dark:divide-zinc-800/80">
            {items.map((item) => {
              const isStocking = stockingProductId === item.id;
              const isEditingPrice = editingPriceId === item.id;
              const finalCents = Math.max(0, item.priceCents - item.discountCents);
              return (
                <div key={item.id} className="py-3 first:pt-1 last:pb-1">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate text-sm font-semibold text-zinc-950 dark:text-white">
                          {item.title}
                        </p>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            item.isActive
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : 'bg-zinc-200 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400'
                          }`}
                        >
                          {item.isActive ? 'Live' : 'Paused'}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                        <span className="font-mono">{item.sku}</span> · {categoryName(item.categoryId)}{' '}
                        · {item.region} ·{' '}
                        <span
                          className={`font-semibold tabular-nums ${
                            item.stockAvailable > 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {item.stockAvailable} in stock
                        </span>
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {isEditingPrice ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={editPriceValue}
                            onChange={(e) => setEditPriceValue(e.target.value)}
                            aria-label="New price in USD"
                            className="h-8 w-20 rounded-lg border border-zinc-300 bg-white px-2 font-mono text-xs dark:border-zinc-700 dark:bg-[#0D1017]"
                          />
                          <button
                            type="button"
                            onClick={() => handleSavePrice(item)}
                            className="inline-flex h-8 items-center gap-1 rounded-lg bg-blue-600 px-2.5 text-[11px] font-semibold text-white hover:bg-blue-500"
                          >
                            <Check className="h-3 w-3" />
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingPriceId(null)}
                            className="h-8 rounded-lg border border-zinc-300 px-2 text-[11px] dark:border-zinc-700"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPriceId(item.id);
                            setEditPriceValue((item.priceCents / 100).toFixed(2));
                          }}
                          className="h-8 rounded-lg border border-zinc-300 px-2.5 text-xs font-semibold tabular-nums hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                          title="Click to edit price"
                        >
                          {usd(finalCents)}
                          {item.discountCents > 0 && (
                            <span className="ml-1 text-[10px] font-normal text-zinc-400 line-through">
                              {usd(item.priceCents)}
                            </span>
                          )}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setStockingProductId(isStocking ? null : item.id);
                          setQuickCodes('');
                        }}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-blue-500/40 bg-blue-500/10 px-2.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-500/20 dark:text-blue-300"
                      >
                        <KeyRound className="h-3 w-3" />
                        Add Keys
                      </button>

                      <button
                        type="button"
                        onClick={() => handleToggleActive(item)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-zinc-300 px-2.5 text-[11px] font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                      >
                        {item.isActive ? (
                          <>
                            <PauseCircle className="h-3.5 w-3.5 text-amber-500" />
                            Pause
                          </>
                        ) : (
                          <>
                            <PlayCircle className="h-3.5 w-3.5 text-emerald-500" />
                            Activate
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {isStocking && (
                    <div className="mt-3 rounded-lg border border-blue-500/30 bg-blue-500/5 p-3">
                      <label
                        htmlFor={`quick-codes-${item.id}`}
                        className="block text-[11px] font-medium text-zinc-700 dark:text-zinc-300"
                      >
                        Paste digital keys for {item.title} (one per line):
                      </label>
                      <textarea
                        id={`quick-codes-${item.id}`}
                        rows={3}
                        value={quickCodes}
                        onChange={(e) => setQuickCodes(e.target.value)}
                        placeholder={'KEY-AAAA-1111\nKEY-BBBB-2222'}
                        className="mt-1.5 w-full rounded-lg border border-zinc-300 bg-white p-2.5 font-mono text-xs dark:border-zinc-700 dark:bg-[#0D1017] dark:text-white"
                      />
                      <div className="mt-2 flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setStockingProductId(null)}
                          className="h-8 rounded-lg border border-zinc-300 px-3 text-[11px] dark:border-zinc-700"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleQuickImportCodes(item)}
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#1472FF] px-3 text-[11px] font-semibold text-white hover:bg-[#0D5CE0] disabled:opacity-50"
                        >
                          <Plus className="h-3 w-3" />
                          Encrypt &amp; Add Stock
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
