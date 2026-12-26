import { type ChangeEvent, type FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Database,
  FileSpreadsheet,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  ShieldAlert,
  Upload,
  X,
} from 'lucide-react';
import {
  parseCodeCsv,
  parseCodeLines,
  type InvalidImportRow,
} from '../../services/api/src/inventory';
import {
  formatMoney,
  type CurrencyCode,
  type MarketplaceCategory,
  type MarketplaceProduct,
} from '../utils/catalog';

interface InventoryOverviewRow {
  product: MarketplaceProduct & { isActive: boolean };
  available: number;
  reserved: number;
  sold: number;
  revoked: number;
  total: number;
  lowStock: boolean;
}

interface InventoryTotals {
  available: number;
  reserved: number;
  sold: number;
  revoked: number;
  total: number;
  lowStockCount: number;
}

interface CodeMetadataRow {
  id: string;
  productId: string;
  fingerprintSuffix: string;
  keyVersion: number;
  status: 'AVAILABLE' | 'RESERVED' | 'SOLD' | 'REVOKED';
  reservedByOrderId: string | null;
  reservedUntil: string | null;
  soldToUserId: string | null;
  deliveredAt: string | null;
  importBatchId: string | null;
  createdAt: string;
  updatedAt: string;
}

interface ImportBatchRow {
  id: string;
  productId: string;
  importedBy: string;
  source: 'MANUAL' | 'CSV';
  totalRows: number;
  insertedCount: number;
  duplicateCount: number;
  createdAt: string;
}

interface InventoryEngineModalProps {
  open: boolean;
  onClose: () => void;
  onOpenAuth: () => void;
  onInventoryChanged: () => void;
  categories: MarketplaceCategory[];
  products: MarketplaceProduct[];
  currency: CurrencyCode;
}

type ConsoleTab = 'overview' | 'import' | 'codes' | 'batches' | 'create';

export function InventoryEngineModal({
  open,
  onClose,
  onOpenAuth,
  onInventoryChanged,
  categories,
  products,
  currency,
}: InventoryEngineModalProps) {
  const [tab, setTab] = useState<ConsoleTab>('overview');
  const [accessState, setAccessState] = useState<'loading' | 'authorized' | 'unauth' | 'mfa' | 'forbidden'>('loading');
  const [overview, setOverview] = useState<InventoryOverviewRow[]>([]);
  const [totals, setTotals] = useState<InventoryTotals>({
    available: 0,
    reserved: 0,
    sold: 0,
    revoked: 0,
    total: 0,
    lowStockCount: 0,
  });
  const [batches, setBatches] = useState<ImportBatchRow[]>([]);
  const [selectedProductId, setSelectedProductId] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [codes, setCodes] = useState<CodeMetadataRow[]>([]);
  const [codesTotal, setCodesTotal] = useState(0);

  // Import state (also usable as local CSV validator preview before staff auth)
  const [importSource, setImportSource] = useState<'CSV' | 'MANUAL'>('CSV');
  const [rawImportText, setRawImportText] = useState(
    'code,notes\nNVK-DEMO-1001,sample row\nNVK-DEMO-1002,sample row',
  );
  const [importResult, setImportResult] = useState<{
    insertedCount: number;
    duplicateCount: number;
    stockAvailable: number;
    invalidRows: InvalidImportRow[];
  } | null>(null);

  // Create product form
  const [newSku, setNewSku] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newSlug, setNewSlug] = useState('');
  const [newCategoryId, setNewCategoryId] = useState('cat_steam_wallet');
  const [newRegion, setNewRegion] = useState('GLOBAL');
  const [newPriceUsd, setNewPriceUsd] = useState('25.00');
  const [newDiscountUsd, setNewDiscountUsd] = useState('0.00');
  const [newDescription, setNewDescription] = useState('');

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    function handleEsc(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [open, onClose]);

  const effectiveProductId = selectedProductId || overview[0]?.product.id || products[0]?.id || '';

  const previewParsed = useMemo(() => {
    if (!rawImportText.trim()) return null;
    return importSource === 'CSV'
      ? parseCodeCsv(rawImportText)
      : parseCodeLines(rawImportText);
  }, [rawImportText, importSource]);

  const loadOverviewAndBatches = useCallback(async () => {
    setAccessState('loading');
    setFeedback(null);
    try {
      const statusRes = await fetch('/api/v1/auth/status', { credentials: 'include' });
      if (!statusRes.ok) {
        setAccessState('unauth');
        return;
      }
      const statusData = (await statusRes.json()) as {
        authenticated: boolean;
        user: { roles: string[]; mfaEnabled: boolean } | null;
      };
      if (!statusData.authenticated || !statusData.user) {
        setAccessState('unauth');
        return;
      }
      const allowedRoles = new Set(['SUPER_ADMIN', 'PRODUCT_ADMIN', 'ORDER_ADMIN']);
      const hasInventoryRole = statusData.user.roles.some((r) => allowedRoles.has(r));
      if (!hasInventoryRole) {
        setAccessState('forbidden');
        return;
      }

      const res = await fetch('/api/v1/admin/inventory', { credentials: 'include' });
      if (res.status === 401) {
        setAccessState('unauth');
        return;
      }
      if (res.status === 403) {
        const err = (await res.json().catch(() => null)) as { error?: { code?: string } } | null;
        setAccessState(err?.error?.code === 'MFA_REQUIRED' ? 'mfa' : 'forbidden');
        return;
      }
      if (!res.ok) {
        throw new Error('Failed to load inventory overview.');
      }
      const data = (await res.json()) as {
        items: InventoryOverviewRow[];
        totals: InventoryTotals;
      };
      setOverview(data.items);
      setTotals(data.totals);
      setAccessState('authorized');

      const batchRes = await fetch('/api/v1/admin/inventory/batches?limit=30', {
        credentials: 'include',
      });
      if (batchRes.ok) {
        const batchJson = (await batchRes.json()) as { items: ImportBatchRow[] };
        setBatches(batchJson.items);
      }
    } catch (err) {
      setAccessState('forbidden');
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Unable to reach inventory engine.',
      });
    }
  }, []);

  const loadCodeMetadata = useCallback(async () => {
    if (accessState !== 'authorized' || !effectiveProductId) return;
    const qs = statusFilter !== 'ALL' ? `?status=${encodeURIComponent(statusFilter)}&limit=50` : '?limit=50';
    const res = await fetch(`/api/v1/admin/inventory/${encodeURIComponent(effectiveProductId)}/codes${qs}`, {
      credentials: 'include',
    });
    if (res.ok) {
      const data = (await res.json()) as { items: CodeMetadataRow[]; total: number };
      setCodes(data.items);
      setCodesTotal(data.total);
    }
  }, [accessState, effectiveProductId, statusFilter]);

  useEffect(() => {
    if (open) {
      loadOverviewAndBatches();
    }
  }, [open, loadOverviewAndBatches]);

  useEffect(() => {
    if (open && tab === 'codes' && accessState === 'authorized') {
      loadCodeMetadata();
    }
  }, [open, tab, accessState, loadCodeMetadata]);

  async function handleCsvFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 256 * 1024) {
      setFeedback({ kind: 'err', text: 'CSV file exceeds the 256 KB batch limit.' });
      return;
    }
    const text = await file.text();
    setImportSource('CSV');
    setRawImportText(text);
    setImportResult(null);
    setFeedback({ kind: 'ok', text: `Loaded ${file.name} for validation preview.` });
  }

  async function handleBulkImport(e: FormEvent) {
    e.preventDefault();
    if (!effectiveProductId) {
      setFeedback({ kind: 'err', text: 'Select a target product first.' });
      return;
    }
    setBusy(true);
    setFeedback(null);
    setImportResult(null);
    try {
      const res = await fetch('/api/v1/admin/codes/import-bulk', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productId: effectiveProductId,
          source: importSource,
          rawText: rawImportText,
        }),
      });
      const json = (await res.json()) as {
        batch?: { insertedCount: number; duplicateCount: number; stockAvailable: number };
        invalidRows?: InvalidImportRow[];
        error?: { message?: string };
      };
      if (!res.ok || !json.batch) {
        throw new Error(json.error?.message || 'Import failed.');
      }
      setImportResult({
        insertedCount: json.batch.insertedCount,
        duplicateCount: json.batch.duplicateCount,
        stockAvailable: json.batch.stockAvailable,
        invalidRows: json.invalidRows ?? [],
      });
      setFeedback({
        kind: 'ok',
        text: `Encrypted ${json.batch.insertedCount} code(s) into vault (${json.batch.duplicateCount} duplicates skipped).`,
      });
      await loadOverviewAndBatches();
      onInventoryChanged();
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Import failed.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleRevokeCode(codeId: string) {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/v1/admin/codes/${encodeURIComponent(codeId)}/revoke`, {
        method: 'POST',
        credentials: 'include',
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) throw new Error(json.error?.message || 'Unable to revoke code.');
      setFeedback({ kind: 'ok', text: `Revoked code ${codeId.slice(0, 12)}… and recalculated stock.` });
      await Promise.all([loadCodeMetadata(), loadOverviewAndBatches()]);
      onInventoryChanged();
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Revocation failed.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleReleaseCode(codeId: string) {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/v1/admin/codes/${encodeURIComponent(codeId)}/release`, {
        method: 'POST',
        credentials: 'include',
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) throw new Error(json.error?.message || 'Unable to release reservation.');
      setFeedback({ kind: 'ok', text: `Released reservation for ${codeId.slice(0, 12)}…` });
      await Promise.all([loadCodeMetadata(), loadOverviewAndBatches()]);
      onInventoryChanged();
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Release failed.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleSweepExpired() {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/v1/admin/inventory/release-expired', {
        method: 'POST',
        credentials: 'include',
      });
      const json = (await res.json()) as { releasedCount?: number; error?: { message?: string } };
      if (!res.ok) throw new Error(json.error?.message || 'Sweep failed.');
      setFeedback({
        kind: 'ok',
        text: `Released ${json.releasedCount ?? 0} expired reservation(s).`,
      });
      await loadOverviewAndBatches();
      onInventoryChanged();
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Sweep failed.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateProduct(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const priceCents = Math.round(Number.parseFloat(newPriceUsd || '0') * 100);
      const discountCents = Math.round(Number.parseFloat(newDiscountUsd || '0') * 100);
      const res = await fetch('/api/v1/admin/products', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sku: newSku.trim().toUpperCase(),
          title: newTitle.trim(),
          slug: newSlug.trim().toLowerCase(),
          categoryId: newCategoryId,
          region: newRegion.trim().toUpperCase(),
          currency: 'USD',
          priceCents,
          discountCents,
          description: newDescription.trim(),
          imageUrls: ['/src/assets/images/prod_steam_wallet_1798220173803.jpg'],
        }),
      });
      const json = (await res.json()) as { item?: { id: string; title: string }; error?: { message?: string; details?: { fields?: Record<string, string> } } };
      if (!res.ok || !json.item) {
        const fieldMsg = json.error?.details?.fields
          ? Object.values(json.error.details.fields).join(' · ')
          : '';
        throw new Error(fieldMsg || json.error?.message || 'Could not create product.');
      }
      setFeedback({ kind: 'ok', text: `Created product "${json.item.title}".` });
      setSelectedProductId(json.item.id);
      setNewSku('');
      setNewTitle('');
      setNewSlug('');
      setNewDescription('');
      await loadOverviewAndBatches();
      onInventoryChanged();
      setTab('overview');
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Creation failed.' });
    } finally {
      setBusy(false);
    }
  }

  if (!open) return null;

  const productOptions = overview.length > 0 ? overview.map((r) => r.product) : products;
  const lookupProductTitle = (id: string) =>
    productOptions.find((p) => p.id === id)?.title ?? id;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="vault-modal-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-[#11141C]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-zinc-200 px-6 py-4 dark:border-zinc-800">
          <div className="flex items-center gap-2.5">
            <Database className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            <div>
              <h2
                id="vault-modal-title"
                className="font-display text-base font-semibold text-zinc-950 dark:text-white"
              >
                Digital Inventory Engine
              </h2>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                AES-256-GCM vault · HMAC-SHA256 duplicate detection · Zero plaintext exposure
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {accessState === 'authorized' && (
              <button
                type="button"
                onClick={loadOverviewAndBatches}
                aria-label="Refresh inventory"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-200 text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close inventory console"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          {feedback && (
            <div
              role={feedback.kind === 'err' ? 'alert' : 'status'}
              className={`mb-5 flex items-center gap-2 rounded-lg border px-4 py-3 text-xs font-medium ${
                feedback.kind === 'ok'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-200'
                  : 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-200'
              }`}
            >
              {feedback.kind === 'ok' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : (
                <ShieldAlert className="h-4 w-4 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          {accessState !== 'authorized' ? (
            <div className="space-y-6">
              <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-6 dark:border-zinc-800 dark:bg-[#090B10]">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <Lock className="mt-0.5 h-5 w-5 shrink-0 text-blue-600 dark:text-blue-400" />
                    <div>
                      <h3 className="font-display text-sm font-semibold text-zinc-950 dark:text-white">
                        {accessState === 'loading'
                          ? 'Checking vault authorization...'
                          : accessState === 'mfa'
                            ? 'TOTP Two-Factor Verification Required'
                            : accessState === 'forbidden'
                              ? 'Staff Inventory Role Required'
                              : 'Protected Vault Management Console'}
                      </h3>
                      <p className="mt-1 max-w-xl text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                        {accessState === 'mfa'
                          ? 'Your account has staff access, but Vault mutations require an active TOTP 2FA session.'
                          : accessState === 'forbidden'
                            ? 'Only PRODUCT_ADMIN or SUPER_ADMIN accounts with MFA enabled can inspect or mutate encrypted digital inventory.'
                            : 'Live vault imports, code metadata inspection, and revocations are protected by RBAC + MFA on the centralized API. You can still validate CSV batches locally below before signing in.'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenAuth();
                    }}
                    className="whitespace-nowrap shrink-0 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-500"
                  >
                    Open Account &amp; Security
                  </button>
                </div>
              </div>

              {/* Client-side CSV Format & Duplicate Previewer */}
              <div className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-[#090B10]/60">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h4 className="flex items-center gap-2 font-display text-sm font-semibold text-zinc-950 dark:text-white">
                      <FileSpreadsheet className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                      Local CSV &amp; Batch Validator Preview
                    </h4>
                    <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                      Files stay strictly inside your browser for format and duplicate checking.
                    </p>
                  </div>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-zinc-300 bg-zinc-50 px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-[#11141C] dark:text-zinc-200 dark:hover:bg-zinc-800">
                    <Upload className="h-3.5 w-3.5" />
                    Load .csv file
                    <input
                      type="file"
                      accept=".csv,.txt,text/csv,text/plain"
                      onChange={handleCsvFileChange}
                      className="sr-only"
                    />
                  </label>
                </div>

                <div className="mt-4 flex gap-2">
                  {(['CSV', 'MANUAL'] as const).map((src) => (
                    <button
                      key={src}
                      type="button"
                      onClick={() => setImportSource(src)}
                      className={`whitespace-nowrap shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                        importSource === src
                          ? 'bg-blue-600 text-white'
                          : 'border border-zinc-300 text-zinc-700 dark:border-zinc-700 dark:text-zinc-300'
                      }`}
                    >
                      {src === 'CSV' ? 'CSV Format' : 'One Code Per Line'}
                    </button>
                  ))}
                </div>

                <textarea
                  value={rawImportText}
                  onChange={(e) => setRawImportText(e.target.value)}
                  rows={5}
                  aria-label="Digital codes preview input"
                  className="mt-3 w-full rounded-lg border border-zinc-300 bg-zinc-50 p-3 font-mono text-xs text-zinc-900 focus:border-blue-500 focus:outline-none dark:border-zinc-700 dark:bg-[#11141C] dark:text-zinc-100"
                />

                {previewParsed && (
                  <div className="mt-3 flex flex-wrap items-center gap-4 text-xs tabular-nums text-zinc-600 dark:text-zinc-400">
                    <span>
                      Valid rows:{' '}
                      <strong className="text-zinc-950 dark:text-white">
                        {previewParsed.codes.length}
                      </strong>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      In-batch duplicates:{' '}
                      <strong className="text-amber-600 dark:text-amber-400">
                        {previewParsed.inBatchDuplicates}
                      </strong>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      Invalid rows:{' '}
                      <strong className="text-rose-600 dark:text-rose-400">
                        {previewParsed.invalidRows.length}
                      </strong>
                    </span>
                    {previewParsed.headerSkipped && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-emerald-600 dark:text-emerald-400">
                          Header row detected
                        </span>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Navigation Tabs */}
              <div
                className="flex flex-wrap items-center gap-2 border-b border-zinc-200 pb-3 dark:border-zinc-800"
                role="tablist"
                aria-label="Inventory engine sections"
              >
                {(
                  [
                    ['overview', 'Stock Overview'],
                    ['import', 'Import Codes'],
                    ['codes', 'Vault Metadata'],
                    ['batches', 'Import Batches'],
                    ['create', 'New Product'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={tab === key}
                    onClick={() => setTab(key)}
                    className={`whitespace-nowrap shrink-0 rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors ${
                      tab === key
                        ? 'bg-blue-600 text-white'
                        : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {tab === 'overview' && (
                <div className="space-y-5">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                    {[
                      { label: 'Available', val: totals.available, accent: 'text-emerald-600 dark:text-emerald-400' },
                      { label: 'Reserved', val: totals.reserved, accent: 'text-amber-600 dark:text-amber-400' },
                      { label: 'Sold', val: totals.sold, accent: 'text-blue-600 dark:text-blue-400' },
                      { label: 'Revoked', val: totals.revoked, accent: 'text-zinc-500 dark:text-zinc-400' },
                      { label: 'Low Stock', val: totals.lowStockCount, accent: totals.lowStockCount > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-zinc-950 dark:text-white' },
                    ].map((kpi) => (
                      <div
                        key={kpi.label}
                        className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 dark:border-zinc-800 dark:bg-[#090B10]/70"
                      >
                        <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                          {kpi.label}
                        </p>
                        <p className={`font-mono mt-1 text-xl font-semibold tabular-nums ${kpi.accent}`}>
                          {kpi.val}
                        </p>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      {overview.length} catalog SKUs tracked in encrypted vault storage
                    </p>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleSweepExpired}
                      className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-zinc-300 bg-white px-3 text-xs font-medium text-zinc-800 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:bg-[#090B10] dark:text-zinc-200 dark:hover:bg-zinc-800"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Release Expired Holds
                    </button>
                  </div>

                  <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
                    <table className="w-full min-w-[640px] text-left text-xs">
                      <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-500 dark:border-zinc-800 dark:bg-[#090B10] dark:text-zinc-400">
                        <tr>
                          <th className="px-4 py-3 font-medium">Product</th>
                          <th className="px-4 py-3 font-medium">Price</th>
                          <th className="px-4 py-3 font-medium text-right">Available</th>
                          <th className="px-4 py-3 font-medium text-right">Reserved</th>
                          <th className="px-4 py-3 font-medium text-right">Sold</th>
                          <th className="px-4 py-3 font-medium text-right">Revoked</th>
                          <th className="px-4 py-3 font-medium text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                        {overview.map((row) => (
                          <tr key={row.product.id} className="hover:bg-zinc-50/70 dark:hover:bg-zinc-900/40">
                            <td className="px-4 py-3">
                              <p className="font-medium text-zinc-950 dark:text-white">
                                {row.product.title}
                              </p>
                              <p className="font-mono text-[11px] text-zinc-500">
                                {row.product.sku} · {row.product.region}
                                {row.lowStock && (
                                  <span className="ml-2 inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                                    <AlertTriangle className="h-3 w-3" /> Low stock
                                  </span>
                                )}
                              </p>
                            </td>
                            <td className="px-4 py-3 font-mono tabular-nums text-zinc-800 dark:text-zinc-200">
                              {formatMoney(Math.max(0, row.product.priceCents - row.product.discountCents), currency)}
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-emerald-600 dark:text-emerald-400">
                              {row.available}
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums text-amber-600 dark:text-amber-400">
                              {row.reserved}
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums text-blue-600 dark:text-blue-400">
                              {row.sold}
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums text-zinc-500">
                              {row.revoked}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <div className="inline-flex gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedProductId(row.product.id);
                                    setTab('import');
                                  }}
                                  className="whitespace-nowrap rounded border border-zinc-300 px-2 py-1 text-[11px] font-medium text-zinc-700 hover:border-blue-500 dark:border-zinc-700 dark:text-zinc-300"
                                >
                                  Import
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedProductId(row.product.id);
                                    setTab('codes');
                                  }}
                                  className="whitespace-nowrap rounded border border-zinc-300 px-2 py-1 text-[11px] font-medium text-zinc-700 hover:border-blue-500 dark:border-zinc-700 dark:text-zinc-300"
                                >
                                  Inspect
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {tab === 'import' && (
                <form onSubmit={handleBulkImport} className="space-y-4">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor="inv-product" className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                        Target Product
                      </label>
                      <select
                        id="inv-product"
                        value={effectiveProductId}
                        onChange={(e) => setSelectedProductId(e.target.value)}
                        className="mt-1.5 h-10 w-full rounded-lg border border-zinc-300 bg-white px-3 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-[#090B10] dark:text-white"
                      >
                        {productOptions.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.title} ({p.sku})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex items-end gap-2">
                      {(['CSV', 'MANUAL'] as const).map((src) => (
                        <button
                          key={src}
                          type="button"
                          onClick={() => setImportSource(src)}
                          className={`h-10 flex-1 whitespace-nowrap rounded-lg text-xs font-medium transition-colors ${
                            importSource === src
                              ? 'bg-blue-600 text-white'
                              : 'border border-zinc-300 text-zinc-700 dark:border-zinc-700 dark:text-zinc-300'
                          }`}
                        >
                          {src === 'CSV' ? 'CSV Bulk Upload' : 'Manual Lines'}
                        </button>
                      ))}
                      <label className="inline-flex h-10 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-zinc-300 px-3 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800">
                        <Upload className="h-3.5 w-3.5" />
                        .csv
                        <input
                          type="file"
                          accept=".csv,.txt,text/csv,text/plain"
                          onChange={handleCsvFileChange}
                          className="sr-only"
                        />
                      </label>
                    </div>
                  </div>

                  <textarea
                    value={rawImportText}
                    onChange={(e) => setRawImportText(e.target.value)}
                    rows={8}
                    required
                    aria-label="Codes or CSV payload"
                    placeholder={
                      importSource === 'CSV'
                        ? 'code,notes\nXXXX-YYYY-ZZZZ,batch-1'
                        : 'XXXX-YYYY-ZZZZ\nAAAA-BBBB-CCCC'
                    }
                    className="w-full rounded-lg border border-zinc-300 bg-zinc-50 p-3 font-mono text-xs text-zinc-950 focus:border-blue-500 focus:outline-none dark:border-zinc-700 dark:bg-[#090B10] dark:text-zinc-100"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <p className="text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
                      {previewParsed
                        ? `${previewParsed.codes.length} valid · ${previewParsed.inBatchDuplicates} duplicate(s) · ${previewParsed.invalidRows.length} invalid`
                        : 'Paste codes or load a .csv file (max 500 per batch)'}
                    </p>
                    <button
                      type="submit"
                      disabled={busy || !previewParsed || previewParsed.codes.length === 0}
                      className="inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-lg bg-blue-600 px-5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      Encrypt &amp; Import to Vault
                    </button>
                  </div>

                  {importResult && (
                    <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs text-emerald-800 dark:text-emerald-200">
                      <p className="font-semibold">
                        Batch complete: {importResult.insertedCount} inserted ·{' '}
                        {importResult.duplicateCount} duplicates rejected ·{' '}
                        {importResult.stockAvailable} total available
                      </p>
                      {importResult.invalidRows.length > 0 && (
                        <ul className="mt-2 space-y-1 font-mono text-[11px]">
                          {importResult.invalidRows.slice(0, 5).map((r) => (
                            <li key={`${r.line}-${r.reason}`}>
                              Line {r.line}: {r.reason}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </form>
              )}

              {tab === 'codes' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <select
                      aria-label="Inspect product codes"
                      value={effectiveProductId}
                      onChange={(e) => setSelectedProductId(e.target.value)}
                      className="h-9 rounded-lg border border-zinc-300 bg-white px-3 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-[#090B10] dark:text-white"
                    >
                      {productOptions.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.title}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Filter code status"
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value)}
                      className="h-9 rounded-lg border border-zinc-300 bg-white px-3 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-[#090B10] dark:text-white"
                    >
                      <option value="ALL">All Statuses</option>
                      <option value="AVAILABLE">AVAILABLE</option>
                      <option value="RESERVED">RESERVED</option>
                      <option value="SOLD">SOLD</option>
                      <option value="REVOKED">REVOKED</option>
                    </select>
                    <span className="text-xs tabular-nums text-zinc-500">
                      {codesTotal} metadata record(s)
                    </span>
                  </div>

                  <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
                    <table className="w-full min-w-[600px] text-left text-xs">
                      <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-500 dark:border-zinc-800 dark:bg-[#090B10] dark:text-zinc-400">
                        <tr>
                          <th className="px-4 py-2.5 font-medium">Code ID</th>
                          <th className="px-4 py-2.5 font-medium">HMAC Suffix</th>
                          <th className="px-4 py-2.5 font-medium">Key Ver</th>
                          <th className="px-4 py-2.5 font-medium">Status</th>
                          <th className="px-4 py-2.5 font-medium">Batch</th>
                          <th className="px-4 py-2.5 font-medium text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                        {codes.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="px-4 py-8 text-center text-zinc-500">
                              No digital code records match this filter.
                            </td>
                          </tr>
                        ) : (
                          codes.map((c) => (
                            <tr key={c.id}>
                              <td className="px-4 py-2.5 font-mono text-[11px] text-zinc-900 dark:text-zinc-200">
                                {c.id}
                              </td>
                              <td className="px-4 py-2.5 font-mono text-[11px] text-zinc-500">
                                …{c.fingerprintSuffix}
                              </td>
                              <td className="px-4 py-2.5 font-mono text-[11px] tabular-nums text-zinc-500">
                                v{c.keyVersion}
                              </td>
                              <td className="px-4 py-2.5 font-mono text-[11px] font-medium">
                                <span
                                  className={
                                    c.status === 'AVAILABLE'
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : c.status === 'RESERVED'
                                        ? 'text-amber-600 dark:text-amber-400'
                                        : c.status === 'SOLD'
                                          ? 'text-blue-600 dark:text-blue-400'
                                          : 'text-zinc-500'
                                  }
                                >
                                  {c.status}
                                </span>
                              </td>
                              <td className="px-4 py-2.5 font-mono text-[11px] text-zinc-500">
                                {c.importBatchId ?? '—'}
                              </td>
                              <td className="px-4 py-2.5 text-right">
                                <div className="inline-flex gap-1.5">
                                  {c.status === 'RESERVED' && (
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() => handleReleaseCode(c.id)}
                                      className="rounded border border-zinc-300 px-2 py-1 text-[11px] text-zinc-700 hover:border-blue-500 dark:border-zinc-700 dark:text-zinc-300"
                                    >
                                      Release
                                    </button>
                                  )}
                                  {(c.status === 'AVAILABLE' || c.status === 'RESERVED') && (
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() => handleRevokeCode(c.id)}
                                      className="rounded border border-rose-500/30 px-2 py-1 text-[11px] text-rose-600 hover:bg-rose-500/10 dark:text-rose-400"
                                    >
                                      Revoke
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {tab === 'batches' && (
                <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
                  <table className="w-full min-w-[600px] text-left text-xs">
                    <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-500 dark:border-zinc-800 dark:bg-[#090B10] dark:text-zinc-400">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">Batch ID</th>
                        <th className="px-4 py-2.5 font-medium">Product</th>
                        <th className="px-4 py-2.5 font-medium">Source</th>
                        <th className="px-4 py-2.5 font-medium text-right">Inserted</th>
                        <th className="px-4 py-2.5 font-medium text-right">Duplicates</th>
                        <th className="px-4 py-2.5 font-medium">Timestamp</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                      {batches.map((b) => (
                        <tr key={b.id}>
                          <td className="px-4 py-2.5 font-mono text-[11px] text-zinc-800 dark:text-zinc-200">
                            {b.id}
                          </td>
                          <td className="px-4 py-2.5 text-zinc-900 dark:text-white">
                            {lookupProductTitle(b.productId)}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-[11px] text-zinc-500">
                            {b.source}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                            {b.insertedCount}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-amber-600 dark:text-amber-400">
                            {b.duplicateCount}
                          </td>
                          <td className="px-4 py-2.5 text-[11px] text-zinc-500">
                            {new Date(b.createdAt).toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {tab === 'create' && (
                <form onSubmit={handleCreateProduct} className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="np-sku" className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      SKU
                    </label>
                    <input
                      id="np-sku"
                      required
                      value={newSku}
                      onChange={(e) => setNewSku(e.target.value)}
                      placeholder="NIN-ESH-20-US"
                      className="mt-1 h-10 w-full rounded-lg border border-zinc-300 bg-white px-3 font-mono text-xs dark:border-zinc-700 dark:bg-[#090B10] dark:text-white"
                    />
                  </div>
                  <div>
                    <label htmlFor="np-slug" className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      Slug
                    </label>
                    <input
                      id="np-slug"
                      required
                      value={newSlug}
                      onChange={(e) => setNewSlug(e.target.value)}
                      placeholder="nintendo-eshop-20-usd"
                      className="mt-1 h-10 w-full rounded-lg border border-zinc-300 bg-white px-3 font-mono text-xs dark:border-zinc-700 dark:bg-[#090B10] dark:text-white"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="np-title" className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      Title
                    </label>
                    <input
                      id="np-title"
                      required
                      value={newTitle}
                      onChange={(e) => setNewTitle(e.target.value)}
                      placeholder="Nintendo eShop $20 Gift Card"
                      className="mt-1 h-10 w-full rounded-lg border border-zinc-300 bg-white px-3 text-xs dark:border-zinc-700 dark:bg-[#090B10] dark:text-white"
                    />
                  </div>
                  <div>
                    <label htmlFor="np-cat" className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      Category
                    </label>
                    <select
                      id="np-cat"
                      value={newCategoryId}
                      onChange={(e) => setNewCategoryId(e.target.value)}
                      className="mt-1 h-10 w-full rounded-lg border border-zinc-300 bg-white px-3 text-xs dark:border-zinc-700 dark:bg-[#090B10] dark:text-white"
                    >
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="np-region" className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      Region
                    </label>
                    <input
                      id="np-region"
                      required
                      value={newRegion}
                      onChange={(e) => setNewRegion(e.target.value)}
                      placeholder="GLOBAL"
                      className="mt-1 h-10 w-full rounded-lg border border-zinc-300 bg-white px-3 font-mono text-xs dark:border-zinc-700 dark:bg-[#090B10] dark:text-white"
                    />
                  </div>
                  <div>
                    <label htmlFor="np-price" className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      Price (USD)
                    </label>
                    <input
                      id="np-price"
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      value={newPriceUsd}
                      onChange={(e) => setNewPriceUsd(e.target.value)}
                      className="mt-1 h-10 w-full rounded-lg border border-zinc-300 bg-white px-3 font-mono text-xs dark:border-zinc-700 dark:bg-[#090B10] dark:text-white"
                    />
                  </div>
                  <div>
                    <label htmlFor="np-disc" className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      Discount (USD)
                    </label>
                    <input
                      id="np-disc"
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      value={newDiscountUsd}
                      onChange={(e) => setNewDiscountUsd(e.target.value)}
                      className="mt-1 h-10 w-full rounded-lg border border-zinc-300 bg-white px-3 font-mono text-xs dark:border-zinc-700 dark:bg-[#090B10] dark:text-white"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="np-desc" className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      Description
                    </label>
                    <textarea
                      id="np-desc"
                      rows={3}
                      required
                      value={newDescription}
                      onChange={(e) => setNewDescription(e.target.value)}
                      placeholder="Redeemable digital voucher delivered automatically after verified payment."
                      className="mt-1 w-full rounded-lg border border-zinc-300 bg-white p-3 text-xs dark:border-zinc-700 dark:bg-[#090B10] dark:text-white"
                    />
                  </div>
                  <div className="sm:col-span-2 flex justify-end">
                    <button
                      type="submit"
                      disabled={busy}
                      className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-blue-600 px-5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Create Listing
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-zinc-200 bg-zinc-50 px-6 py-3 text-[11px] text-zinc-500 dark:border-zinc-800 dark:bg-[#090B10] dark:text-zinc-400">
          <span className="inline-flex items-center gap-1.5">
            <Archive className="h-3.5 w-3.5" />
            All mutations write immutable audit entries
          </span>
          <span>Stage 5 · Inventory Engine</span>
        </div>
      </div>
    </div>
  );
}
