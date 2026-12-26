import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Minus,
  Plus,
  ShieldAlert,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import {
  calculateCartTotals,
  formatMoney,
  type CartItem,
  type CurrencyCode,
  type MarketplaceProduct,
} from '../utils/catalog';

interface PendingOrderState {
  id: string;
  orderNumber: string;
  totalCents: number;
  provider: string;
  sandboxAllowed: boolean;
}

interface CartDrawerProps {
  open: boolean;
  items: CartItem[];
  currency: CurrencyCode;
  onClose: () => void;
  onUpdateQty: (product: MarketplaceProduct, delta: number) => void;
  onRemoveItem: (productId: string) => void;
  onClearCart: () => void;
  onProceedToSignIn: () => void;
  onOrderCompleted: () => void;
  onOpenOrdersVault: () => void;
  isSignedIn: boolean;
}

const PROVIDERS = [
  { id: 'STRIPE', label: 'Card (Stripe)' },
  { id: 'WALLET', label: 'NovaKey Wallet' },
  { id: 'PAYPAL', label: 'PayPal' },
  { id: 'ABA_PAYWAY', label: 'ABA PayWay' },
  { id: 'BAKONG_KHQR', label: 'Bakong KHQR' },
] as const;

export function CartDrawer({
  open,
  items,
  currency,
  onClose,
  onUpdateQty,
  onRemoveItem,
  onClearCart,
  onProceedToSignIn,
  onOrderCompleted,
  onOpenOrdersVault,
  isSignedIn,
}: CartDrawerProps) {
  const [provider, setProvider] = useState<string>('STRIPE');
  const [couponCode, setCouponCode] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{ code: string; discountCents: number } | null>(null);
  const [pendingOrder, setPendingOrder] = useState<PendingOrderState | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [walletBalanceCents, setWalletBalanceCents] = useState<number | null>(null);

  useEffect(() => {
    if (!open || !isSignedIn) {
      setWalletBalanceCents(null);
      return;
    }
    fetch('/api/v1/customer/wallet', { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { wallet?: { balanceCents: number } } | null) => {
        if (typeof data?.wallet?.balanceCents === 'number') {
          setWalletBalanceCents(data.wallet.balanceCents);
        }
      })
      .catch(() => undefined);
  }, [open, isSignedIn, pendingOrder]);

  if (!open) return null;

  const totals = calculateCartTotals(items);
  const couponDiscountCents = appliedCoupon?.discountCents ?? 0;
  const finalCheckoutCents = Math.max(0, totals.totalCents - couponDiscountCents);

  async function handleApplyCoupon() {
    if (!couponCode.trim()) return;
    setFeedback(null);
    const res = await fetch(
      `/api/v1/store/coupons/check?code=${encodeURIComponent(couponCode.trim())}&subtotalCents=${totals.totalCents}`,
      { credentials: 'include' },
    );
    const json = (await res.json()) as {
      valid?: boolean;
      code?: string;
      discountCents?: number;
      reason?: string | null;
    };
    if (!res.ok || !json.valid) {
      setAppliedCoupon(null);
      setFeedback({ kind: 'err', text: json.reason || 'Coupon cannot be applied.' });
      return;
    }
    setAppliedCoupon({ code: json.code ?? couponCode.trim().toUpperCase(), discountCents: json.discountCents ?? 0 });
    setFeedback({ kind: 'ok', text: `Applied ${json.code} (-${formatMoney(json.discountCents ?? 0, currency)}).` });
  }

  async function handleCreateOrder() {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/v1/orders', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: items.map((i) => ({ productId: i.product.id, quantity: i.quantity })),
          paymentProvider: provider,
          couponCode: appliedCoupon?.code || undefined,
        }),
      });
      const json = (await res.json()) as {
        order?: { id: string; orderNumber: string; totalCents: number };
        paymentSession?: { provider: string; sandboxAllowed: boolean };
        error?: { message?: string };
      };
      if (!res.ok || !json.order) {
        throw new Error(json.error?.message || 'Unable to reserve inventory for checkout.');
      }
      setPendingOrder({
        id: json.order.id,
        orderNumber: json.order.orderNumber,
        totalCents: json.order.totalCents,
        provider: json.paymentSession?.provider ?? provider,
        sandboxAllowed: Boolean(json.paymentSession?.sandboxAllowed),
      });
      setFeedback({
        kind: 'ok',
        text: `Reserved inventory for ${json.order.orderNumber}. Complete payment to unlock codes.`,
      });
      onOrderCompleted();
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Checkout failed.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmSandboxPayment() {
    if (!pendingOrder) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/v1/orders/${encodeURIComponent(pendingOrder.id)}/confirm-sandbox-payment`,
        {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ provider: pendingOrder.provider }),
        },
      );
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) throw new Error(json.error?.message || 'Payment verification failed.');
      setPendingOrder(null);
      setAppliedCoupon(null);
      setCouponCode('');
      onClearCart();
      onOrderCompleted();
      onClose();
      onOpenOrdersVault();
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Payment error.' });
    } finally {
      setBusy(false);
    }
  }

  async function handlePayWithWallet() {
    if (!pendingOrder) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/v1/orders/${encodeURIComponent(pendingOrder.id)}/pay-with-wallet`,
        {
          method: 'POST',
          credentials: 'include',
        },
      );
      const json = (await res.json()) as { walletBalanceCents?: number; error?: { message?: string } };
      if (!res.ok) throw new Error(json.error?.message || 'Wallet payment failed.');
      if (typeof json.walletBalanceCents === 'number') {
        setWalletBalanceCents(json.walletBalanceCents);
      }
      setPendingOrder(null);
      setAppliedCoupon(null);
      setCouponCode('');
      onClearCart();
      onOrderCompleted();
      onClose();
      onOpenOrdersVault();
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Wallet payment error.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleCancelPending() {
    if (!pendingOrder) return;
    setBusy(true);
    setFeedback(null);
    try {
      await fetch(`/api/v1/orders/${encodeURIComponent(pendingOrder.id)}/cancel`, {
        method: 'POST',
        credentials: 'include',
      });
      setPendingOrder(null);
      setFeedback({ kind: 'ok', text: 'Reservation cancelled and stock returned to inventory.' });
      onOrderCompleted();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Shopping bag"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-md flex-col border-l border-zinc-200 bg-white dark:border-zinc-800 dark:bg-[#11141C]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-zinc-200 px-6 py-4 dark:border-zinc-800">
          <div className="flex items-center gap-2">
            <ShoppingBag className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            <h2 className="font-display text-base font-semibold text-zinc-950 dark:text-white">
              Your Bag ({totals.itemCount})
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shopping bag"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-4">
          {feedback && (
            <div
              role={feedback.kind === 'err' ? 'alert' : 'status'}
              className={`mb-4 flex items-start gap-2 rounded-lg border px-3 py-2.5 text-xs ${
                feedback.kind === 'ok'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-200'
                  : 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-200'
              }`}
            >
              {feedback.kind === 'ok' ? (
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              ) : (
                <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          {pendingOrder ? (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                Stock Reserved · Pending Payment
              </p>
              <p className="mt-2 font-mono text-sm font-semibold text-zinc-950 dark:text-white">
                {pendingOrder.orderNumber}
              </p>
              <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
                Provider: {pendingOrder.provider} · Hold expires in 10 min
              </p>
              <p className="mt-3 font-mono text-xl font-semibold tabular-nums text-zinc-950 dark:text-white">
                {formatMoney(pendingOrder.totalCents, currency)}
              </p>
              <p className="mt-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                Digital codes remain encrypted and locked until payment is verified server-side.
              </p>
              {walletBalanceCents !== null && (
                <button
                  type="button"
                  disabled={busy || walletBalanceCents < pendingOrder.totalCents}
                  onClick={handlePayWithWallet}
                  className="mt-4 inline-flex h-11 w-full items-center justify-center rounded-lg bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-45"
                >
                  {walletBalanceCents >= pendingOrder.totalCents
                    ? `Pay with Wallet (${formatMoney(walletBalanceCents, currency)} avail.)`
                    : `Wallet Balance Too Low (${formatMoney(walletBalanceCents, currency)})`}
                </button>
              )}
              {pendingOrder.sandboxAllowed && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleConfirmSandboxPayment}
                  className="mt-2 inline-flex h-11 w-full items-center justify-center rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                >
                  {busy ? 'Verifying…' : 'Complete Verified Sandbox Payment'}
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={handleCancelPending}
                className="mt-2 w-full rounded-lg border border-zinc-300 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                Cancel &amp; Release Hold
              </button>
            </div>
          ) : items.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center py-12 text-center">
              <ShoppingBag className="mb-3 h-10 w-10 text-zinc-300 dark:text-zinc-700" />
              <p className="text-sm font-medium text-zinc-900 dark:text-white">Your bag is empty</p>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                Browse gift cards, game keys, and licenses to add items.
              </p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenOrdersVault();
                }}
                className="mt-5 rounded-lg border border-zinc-300 px-4 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                View My Orders &amp; Codes
              </button>
            </div>
          ) : (
            <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {items.map((item) => {
                const unitFinal = Math.max(0, item.product.priceCents - item.product.discountCents);
                return (
                  <li key={item.product.id} className="flex gap-4 py-4">
                    <div className="flex-1">
                      <p className="text-sm font-semibold text-zinc-950 dark:text-white">
                        {item.product.title}
                      </p>
                      <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                        {item.product.region} · {formatMoney(unitFinal, currency)} each
                      </p>
                      <div className="mt-3 flex items-center gap-2">
                        <button
                          type="button"
                          aria-label={`Decrease quantity for ${item.product.title}`}
                          onClick={() => {
                            setAppliedCoupon(null);
                            onUpdateQty(item.product, -1);
                          }}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-zinc-200 text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="w-7 text-center font-mono text-xs font-medium tabular-nums text-zinc-900 dark:text-white">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          aria-label={`Increase quantity for ${item.product.title}`}
                          onClick={() => {
                            setAppliedCoupon(null);
                            onUpdateQty(item.product, 1);
                          }}
                          disabled={item.quantity >= item.product.stockAvailable}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-zinc-200 text-zinc-700 hover:bg-zinc-100 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-col items-end justify-between">
                      <p className="font-mono text-sm font-semibold tabular-nums text-zinc-950 dark:text-white">
                        {formatMoney(unitFinal * item.quantity, currency)}
                      </p>
                      <button
                        type="button"
                        aria-label={`Remove ${item.product.title} from bag`}
                        onClick={() => {
                          setAppliedCoupon(null);
                          onRemoveItem(item.product.id);
                        }}
                        className="rounded p-1.5 text-zinc-400 hover:bg-rose-500/10 hover:text-rose-500"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {!pendingOrder && items.length > 0 && (
          <div className="border-t border-zinc-200 px-6 py-5 dark:border-zinc-800">
            {isSignedIn && (
              <div className="mb-4 space-y-3">
                <div>
                  <label htmlFor="checkout-provider" className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                    Payment Method
                  </label>
                  <select
                    id="checkout-provider"
                    value={provider}
                    onChange={(e) => setProvider(e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border border-zinc-300 bg-white px-3 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-[#090B10] dark:text-white"
                  >
                    {PROVIDERS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={couponCode}
                    onChange={(e) => setCouponCode(e.target.value)}
                    placeholder="Coupon (e.g. WELCOME10)"
                    aria-label="Coupon code"
                    className="h-9 flex-1 rounded-lg border border-zinc-300 bg-white px-3 font-mono text-xs text-zinc-900 uppercase placeholder:normal-case dark:border-zinc-700 dark:bg-[#090B10] dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={handleApplyCoupon}
                    className="h-9 whitespace-nowrap rounded-lg border border-zinc-300 px-3 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  >
                    Apply
                  </button>
                </div>
              </div>
            )}

            <dl className="space-y-1.5 text-xs">
              <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                <dt>Subtotal</dt>
                <dd className="font-mono tabular-nums">
                  {formatMoney(totals.originalSubtotalCents, currency)}
                </dd>
              </div>
              {totals.savingsCents > 0 && (
                <div className="flex justify-between text-blue-600 dark:text-blue-400">
                  <dt>Catalog discounts</dt>
                  <dd className="font-mono tabular-nums">
                    -{formatMoney(totals.savingsCents, currency)}
                  </dd>
                </div>
              )}
              {couponDiscountCents > 0 && appliedCoupon && (
                <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                  <dt>Coupon ({appliedCoupon.code})</dt>
                  <dd className="font-mono tabular-nums">
                    -{formatMoney(couponDiscountCents, currency)}
                  </dd>
                </div>
              )}
              <div className="flex justify-between border-t border-zinc-200 pt-2.5 text-sm font-semibold text-zinc-950 dark:border-zinc-800 dark:text-white">
                <dt>Total</dt>
                <dd className="font-mono tabular-nums">
                  {formatMoney(finalCheckoutCents, currency)}
                </dd>
              </div>
            </dl>

            <button
              type="button"
              disabled={busy}
              onClick={isSignedIn ? handleCreateOrder : onProceedToSignIn}
              className="mt-4 inline-flex h-11 w-full items-center justify-center rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-blue-500 disabled:opacity-50"
            >
              {!isSignedIn
                ? 'Sign In to Checkout'
                : busy
                  ? 'Reserving Stock…'
                  : 'Create Order & Reserve Stock'}
            </button>
            <div className="mt-2 flex items-center justify-between text-xs">
              <button
                type="button"
                onClick={onClearCart}
                className="py-1 font-medium text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"
              >
                Clear bag
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenOrdersVault();
                }}
                className="py-1 font-medium text-blue-600 hover:text-blue-500 dark:text-blue-400"
              >
                My Orders &amp; Codes
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
