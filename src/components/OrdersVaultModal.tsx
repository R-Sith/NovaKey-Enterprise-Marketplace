import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldAlert,
  X,
} from 'lucide-react';
import { formatMoney, type CurrencyCode } from '../utils/catalog';

interface OrderSummaryItem {
  id: string;
  productId: string;
  productTitle?: string;
  quantity: number;
  unitPriceCents: number;
  codeCount: number;
}

interface OrderSummary {
  id: string;
  orderNumber: string;
  currency: string;
  subtotalCents: number;
  discountCents: number;
  totalCents: number;
  status: string;
  items: OrderSummaryItem[];
  createdAt: string;
}

interface DeliveredCode {
  codeId: string;
  productId: string;
  productTitle: string;
  plaintext: string;
  deliveredAt: string | null;
}

interface OrdersVaultModalProps {
  open: boolean;
  currency: CurrencyCode;
  onClose: () => void;
  onOpenAuth: () => void;
  onOrdersChanged: () => void;
}

export function OrdersVaultModal({
  open,
  currency,
  onClose,
  onOpenAuth,
  onOrdersChanged,
}: OrdersVaultModalProps) {
  const [authState, setAuthState] = useState<'loading' | 'signed-in' | 'signed-out'>('loading');
  const [orders, setOrders] = useState<OrderSummary[]>([]);
  const [revealedCodes, setRevealedCodes] = useState<Record<string, DeliveredCode[]>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    function handleEsc(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [open, onClose]);

  const loadOrders = useCallback(async () => {
    setAuthState('loading');
    setFeedback(null);
    try {
      const statusRes = await fetch('/api/v1/auth/status', { credentials: 'include' });
      if (!statusRes.ok) {
        setAuthState('signed-out');
        return;
      }
      const statusData = (await statusRes.json()) as { authenticated?: boolean };
      if (!statusData.authenticated) {
        setAuthState('signed-out');
        setOrders([]);
        return;
      }
      setAuthState('signed-in');
      const res = await fetch('/api/v1/orders', { credentials: 'include' });
      if (res.ok) {
        const data = (await res.json()) as { items: OrderSummary[] };
        setOrders(data.items);
      }
    } catch {
      setAuthState('signed-out');
    }
  }, []);

  useEffect(() => {
    if (open) {
      loadOrders();
    }
  }, [open, loadOrders]);

  async function handleRevealCodes(orderId: string) {
    if (revealedCodes[orderId]) {
      setRevealedCodes((prev) => {
        const next = { ...prev };
        delete next[orderId];
        return next;
      });
      return;
    }
    setBusyId(orderId);
    setFeedback(null);
    try {
      const res = await fetch(`/api/v1/orders/${encodeURIComponent(orderId)}/codes`, {
        credentials: 'include',
      });
      const json = (await res.json()) as { codes?: DeliveredCode[]; error?: { message?: string } };
      if (!res.ok || !json.codes) {
        throw new Error(json.error?.message || 'Unable to decrypt codes.');
      }
      setRevealedCodes((prev) => ({ ...prev, [orderId]: json.codes! }));
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Unable to load codes.' });
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirmSandbox(orderId: string) {
    setBusyId(orderId);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/v1/orders/${encodeURIComponent(orderId)}/confirm-sandbox-payment`,
        {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ provider: 'STRIPE' }),
        },
      );
      const json = (await res.json()) as { status?: string; error?: { message?: string } };
      if (!res.ok) throw new Error(json.error?.message || 'Payment verification failed.');
      setFeedback({ kind: 'ok', text: 'Verified payment captured. Digital codes unlocked in your vault.' });
      await loadOrders();
      onOrdersChanged();
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Payment error.' });
    } finally {
      setBusyId(null);
    }
  }

  async function handleCancelOrder(orderId: string) {
    setBusyId(orderId);
    setFeedback(null);
    try {
      const res = await fetch(`/api/v1/orders/${encodeURIComponent(orderId)}/cancel`, {
        method: 'POST',
        credentials: 'include',
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) throw new Error(json.error?.message || 'Could not cancel order.');
      setFeedback({ kind: 'ok', text: 'Order cancelled and reserved stock released.' });
      await loadOrders();
      onOrdersChanged();
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Cancel failed.' });
    } finally {
      setBusyId(null);
    }
  }

  async function handleCopy(codeId: string, plaintext: string) {
    try {
      await navigator.clipboard.writeText(plaintext);
      setCopiedId(codeId);
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      setFeedback({ kind: 'err', text: 'Clipboard unavailable in this browser context.' });
    }
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="orders-vault-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-[#11141C]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-zinc-200 px-6 py-4 dark:border-zinc-800">
          <div className="flex items-center gap-2.5">
            <KeyRound className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            <div>
              <h2
                id="orders-vault-title"
                className="font-display text-base font-semibold text-zinc-950 dark:text-white"
              >
                My Orders &amp; Code Vault
              </h2>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Codes decrypt exclusively after verified server-side payment capture
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close orders vault"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          {feedback && (
            <div
              role={feedback.kind === 'err' ? 'alert' : 'status'}
              className={`mb-4 flex items-center gap-2 rounded-lg border px-4 py-3 text-xs font-medium ${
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

          {authState === 'loading' ? (
            <div className="py-12 text-center text-xs text-zinc-500">Loading your vault…</div>
          ) : authState === 'signed-out' ? (
            <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-8 text-center dark:border-zinc-800 dark:bg-[#090B10]">
              <Lock className="mx-auto mb-3 h-7 w-7 text-blue-600 dark:text-blue-400" />
              <h3 className="font-display text-sm font-semibold text-zinc-950 dark:text-white">
                Sign in to access your purchased keys
              </h3>
              <p className="mx-auto mt-1.5 max-w-sm text-xs text-zinc-600 dark:text-zinc-400">
                Your order history and encrypted digital code vault are strictly private to your
                authenticated account.
              </p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAuth();
                }}
                className="mt-5 rounded-lg bg-blue-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-blue-500"
              >
                Sign In / Create Account
              </button>
            </div>
          ) : orders.length === 0 ? (
            <div className="rounded-xl border border-dashed border-zinc-300 p-10 text-center dark:border-zinc-800">
              <p className="text-sm font-medium text-zinc-900 dark:text-white">No orders yet</p>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                Add digital goods to your bag to reserve stock and check out.
              </p>
            </div>
          ) : (
            <ul className="space-y-4">
              {orders.map((order) => {
                const decrypted = revealedCodes[order.id];
                const isBusy = busyId === order.id;
                return (
                  <li
                    key={order.id}
                    className="rounded-xl border border-zinc-200 bg-zinc-50/60 p-5 dark:border-zinc-800 dark:bg-[#090B10]/70"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="font-mono text-xs font-semibold text-zinc-950 dark:text-white">
                          {order.orderNumber}
                        </p>
                        <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                          {new Date(order.createdAt).toLocaleString()} ·{' '}
                          <span
                            className={
                              order.status === 'DELIVERED'
                                ? 'font-medium text-emerald-600 dark:text-emerald-400'
                                : order.status === 'PENDING_PAYMENT'
                                  ? 'font-medium text-amber-600 dark:text-amber-400'
                                  : 'font-medium text-zinc-500'
                            }
                          >
                            {order.status}
                          </span>
                        </p>
                      </div>
                      <p className="font-mono text-sm font-semibold tabular-nums text-zinc-950 dark:text-white">
                        {formatMoney(order.totalCents, currency)}
                      </p>
                    </div>

                    <ul className="mt-3 space-y-1 border-t border-zinc-200 pt-3 text-xs text-zinc-600 dark:border-zinc-800 dark:text-zinc-400">
                      {order.items.map((item) => (
                        <li key={item.id} className="flex justify-between gap-2">
                          <span>
                            {item.quantity}× {item.productTitle ?? item.productId}
                          </span>
                          <span className="font-mono tabular-nums">
                            {formatMoney(item.unitPriceCents * item.quantity, currency)}
                          </span>
                        </li>
                      ))}
                      {order.discountCents > 0 && (
                        <li className="flex justify-between gap-2 text-emerald-600 dark:text-emerald-400">
                          <span>Coupon discount</span>
                          <span className="font-mono tabular-nums">
                            -{formatMoney(order.discountCents, currency)}
                          </span>
                        </li>
                      )}
                    </ul>

                    <div className="mt-4 flex flex-wrap gap-2">
                      {order.status === 'DELIVERED' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleRevealCodes(order.id)}
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                        >
                          {decrypted ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                          {decrypted ? 'Hide Codes' : 'Reveal Codes'}
                        </button>
                      )}
                      {order.status === 'PENDING_PAYMENT' && (
                        <>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleConfirmSandbox(order.id)}
                            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                          >
                            Verify Sandbox Payment
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleCancelOrder(order.id)}
                            className="inline-flex h-9 items-center rounded-lg border border-zinc-300 px-3.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                          >
                            Cancel &amp; Release Hold
                          </button>
                        </>
                      )}
                    </div>

                    {decrypted && decrypted.length > 0 && (
                      <div className="mt-4 space-y-2 border-t border-zinc-200 pt-3 dark:border-zinc-800">
                        {decrypted.map((code) => (
                          <div
                            key={code.codeId}
                            className="flex items-center justify-between gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3 py-2"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                                {code.productTitle}
                              </p>
                              <code className="block truncate font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                                {code.plaintext}
                              </code>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleCopy(code.codeId, code.plaintext)}
                              aria-label={`Copy code for ${code.productTitle}`}
                              className="inline-flex h-8 shrink-0 items-center gap-1 rounded border border-zinc-300 bg-white px-2.5 text-[11px] font-medium text-zinc-800 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-[#11141C] dark:text-zinc-200 dark:hover:bg-zinc-800"
                            >
                              {copiedId === code.codeId ? (
                                <>
                                  <Check className="h-3 w-3 text-emerald-500" /> Copied
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3 w-3" /> Copy
                                </>
                              )}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
