import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Gift,
  Heart,
  KeyRound,
  LayoutDashboard,
  LifeBuoy,
  Lock,
  Shield,
  ShieldAlert,
  ShoppingBag,
  Star,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { formatMoney, type CurrencyCode, type MarketplaceProduct } from '../utils/catalog';

type DashboardTab = 'overview' | 'wallet' | 'wishlist' | 'reviews' | 'referrals' | 'support';

interface WalletData {
  wallet: { userId: string; currency: string; balanceCents: number; updatedAt: string };
  entries: Array<{
    id: string;
    entryType: string;
    amountCents: number;
    balanceAfterCents: number;
    referenceType: string;
    note: string | null;
    createdAt: string;
  }>;
  sandboxTopupEnabled: boolean;
}

interface OverviewData {
  wallet: { balanceCents: number; currency: string };
  stats: {
    ordersTotal: number;
    deliveredOrders: number;
    deliveredKeysCount: number;
    wishlistCount: number;
    reviewsCount: number;
    openTicketsCount: number;
    referralsCount: number;
  };
  referralCode: string;
}

interface WishlistEntry {
  productId: string;
  createdAt: string;
  product: MarketplaceProduct;
}

interface ReviewEntry {
  id: string;
  productId: string;
  rating: number;
  comment: string;
  verifiedPurchase: boolean;
  createdAt: string;
}

interface ReferralData {
  code: string;
  totalReferrals: number;
  totalEarnedCents: number;
  hasClaimedReferral: boolean;
  claimedCode: string | null;
}

interface SupportTicketEntry {
  id: string;
  subject: string;
  status: string;
  priority: string;
  messages: Array<{ id: string; senderRole: string; body: string; createdAt: string }>;
  createdAt: string;
  updatedAt: string;
}

interface CustomerDashboardModalProps {
  open: boolean;
  initialTab?: DashboardTab;
  currency: CurrencyCode;
  products: MarketplaceProduct[];
  signedInUser: { username: string; email: string } | null;
  onClose: () => void;
  onOpenAuth: () => void;
  onOpenOrdersVault: () => void;
  onAddToCart: (product: MarketplaceProduct) => void;
}

const TABS: Array<{ id: DashboardTab; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'wallet', label: 'Wallet', icon: Wallet },
  { id: 'wishlist', label: 'Wishlist', icon: Heart },
  { id: 'reviews', label: 'Reviews', icon: Star },
  { id: 'referrals', label: 'Referrals', icon: Gift },
  { id: 'support', label: 'Support', icon: LifeBuoy },
];

export function CustomerDashboardModal({
  open,
  initialTab = 'overview',
  currency,
  products,
  signedInUser,
  onClose,
  onOpenAuth,
  onOpenOrdersVault,
  onAddToCart,
}: CustomerDashboardModalProps) {
  const [tab, setTab] = useState<DashboardTab>(initialTab);
  const [authState, setAuthState] = useState<'loading' | 'signed-in' | 'signed-out'>('loading');
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [walletData, setWalletData] = useState<WalletData | null>(null);
  const [wishlist, setWishlist] = useState<WishlistEntry[]>([]);
  const [reviews, setReviews] = useState<ReviewEntry[]>([]);
  const [referral, setReferral] = useState<ReferralData | null>(null);
  const [tickets, setTickets] = useState<SupportTicketEntry[]>([]);

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [copiedRef, setCopiedRef] = useState(false);

  // Forms
  const [topupCustom, setTopupCustom] = useState('25');
  const [reviewProductId, setReviewProductId] = useState(products[0]?.id ?? '');
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [claimCode, setClaimCode] = useState('');
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketPriority, setTicketPriority] = useState<'LOW' | 'NORMAL' | 'HIGH' | 'URGENT'>('NORMAL');
  const [ticketMessage, setTicketMessage] = useState('');
  const [expandedTicketId, setExpandedTicketId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setFeedback(null);
    }
  }, [open, initialTab]);

  useEffect(() => {
    if (!reviewProductId && products[0]) {
      setReviewProductId(products[0].id);
    }
  }, [products, reviewProductId]);

  useEffect(() => {
    if (!open) return;
    function handleEsc(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [open, onClose]);

  const loadAll = useCallback(async () => {
    setAuthState('loading');
    try {
      const statusRes = await fetch('/api/v1/auth/status', { credentials: 'include' });
      if (!statusRes.ok) {
        setAuthState('signed-out');
        return;
      }
      const statusData = (await statusRes.json()) as { authenticated?: boolean };
      if (!statusData.authenticated) {
        setAuthState('signed-out');
        return;
      }
      setAuthState('signed-in');

      const [ovRes, walRes, wlRes, revRes, refRes, tktRes] = await Promise.all([
        fetch('/api/v1/customer/overview', { credentials: 'include' }),
        fetch('/api/v1/customer/wallet', { credentials: 'include' }),
        fetch('/api/v1/customer/wishlist', { credentials: 'include' }),
        fetch('/api/v1/customer/reviews', { credentials: 'include' }),
        fetch('/api/v1/customer/referrals', { credentials: 'include' }),
        fetch('/api/v1/customer/tickets', { credentials: 'include' }),
      ]);

      if (ovRes.ok) setOverview((await ovRes.json()) as OverviewData);
      if (walRes.ok) setWalletData((await walRes.json()) as WalletData);
      if (wlRes.ok) setWishlist(((await wlRes.json()) as { items: WishlistEntry[] }).items);
      if (revRes.ok) setReviews(((await revRes.json()) as { items: ReviewEntry[] }).items);
      if (refRes.ok) setReferral(((await refRes.json()) as { referral: ReferralData }).referral);
      if (tktRes.ok) setTickets(((await tktRes.json()) as { items: SupportTicketEntry[] }).items);
    } catch {
      setAuthState('signed-out');
    }
  }, []);

  useEffect(() => {
    if (open) {
      loadAll();
    }
  }, [open, loadAll]);

  async function handleSandboxTopup(amountCents: number) {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/v1/customer/wallet/sandbox-topup', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amountCents }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) throw new Error(json.error?.message || 'Top-up failed.');
      setFeedback({
        kind: 'ok',
        text: `Added ${formatMoney(amountCents, currency)} to your NovaKey Wallet.`,
      });
      await loadAll();
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Top-up failed.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveWishlist(productId: string) {
    setBusy(true);
    try {
      await fetch(`/api/v1/customer/wishlist/${encodeURIComponent(productId)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitReview(e: React.FormEvent) {
    e.preventDefault();
    if (!reviewProductId) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/v1/customer/reviews', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productId: reviewProductId,
          rating: reviewRating,
          comment: reviewComment.trim(),
        }),
      });
      const json = (await res.json()) as {
        review?: { verifiedPurchase: boolean };
        error?: { message?: string };
      };
      if (!res.ok) throw new Error(json.error?.message || 'Could not post review.');
      setReviewComment('');
      setFeedback({
        kind: 'ok',
        text: json.review?.verifiedPurchase
          ? 'Verified purchase review saved.'
          : 'Review saved.',
      });
      await loadAll();
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Review error.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleApplyReferral(e: React.FormEvent) {
    e.preventDefault();
    if (!claimCode.trim()) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/v1/customer/referrals/apply', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: claimCode.trim() }),
      });
      const json = (await res.json()) as {
        bonusCreditedCents?: number;
        error?: { message?: string };
      };
      if (!res.ok) throw new Error(json.error?.message || 'Could not redeem referral code.');
      setClaimCode('');
      setFeedback({
        kind: 'ok',
        text: `Referral redeemed! ${formatMoney(json.bonusCreditedCents ?? 200, currency)} added to your wallet.`,
      });
      await loadAll();
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Referral failed.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateTicket(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/v1/customer/tickets', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subject: ticketSubject.trim(),
          priority: ticketPriority,
          message: ticketMessage.trim(),
        }),
      });
      const json = (await res.json()) as {
        ticket?: SupportTicketEntry;
        error?: { message?: string };
      };
      if (!res.ok) throw new Error(json.error?.message || 'Could not create ticket.');
      setTicketSubject('');
      setTicketMessage('');
      if (json.ticket) setExpandedTicketId(json.ticket.id);
      setFeedback({ kind: 'ok', text: 'Support ticket created.' });
      await loadAll();
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Ticket error.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleReplyTicket(ticketId: string) {
    if (!replyText.trim()) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/v1/customer/tickets/${encodeURIComponent(ticketId)}/messages`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: replyText.trim() }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) throw new Error(json.error?.message || 'Could not send reply.');
      setReplyText('');
      await loadAll();
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Reply error.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleCopyReferral() {
    if (!referral?.code) return;
    try {
      await navigator.clipboard.writeText(referral.code);
      setCopiedRef(true);
      window.setTimeout(() => setCopiedRef(false), 1800);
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
      aria-labelledby="customer-dashboard-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-[#11141C]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-200 px-6 py-4 dark:border-zinc-800">
          <div className="flex items-center gap-2.5">
            <LayoutDashboard className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            <div>
              <h2
                id="customer-dashboard-title"
                className="font-display text-base font-semibold text-zinc-950 dark:text-white"
              >
                Customer Dashboard &amp; Wallet
              </h2>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                {signedInUser
                  ? `${signedInUser.username} · ${signedInUser.email}`
                  : 'Wallet ledger, wishlist, reviews, referrals, and support tickets'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close customer dashboard"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Auth Gate */}
        {authState === 'loading' ? (
          <div className="py-16 text-center text-xs text-zinc-500">Loading your dashboard…</div>
        ) : authState === 'signed-out' ? (
          <div className="p-8">
            <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-8 text-center dark:border-zinc-800 dark:bg-[#090B10]">
              <Lock className="mx-auto mb-3 h-7 w-7 text-blue-600 dark:text-blue-400" />
              <h3 className="font-display text-sm font-semibold text-zinc-950 dark:text-white">
                Sign in to manage your dashboard
              </h3>
              <p className="mx-auto mt-1.5 max-w-sm text-xs text-zinc-600 dark:text-zinc-400">
                Access your NovaKey Wallet balance, saved wishlist, verified reviews, referral code,
                and support ticket history.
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
          </div>
        ) : (
          <>
            {/* Navigation Tabs */}
            <div
              role="tablist"
              aria-label="Customer dashboard sections"
              className="flex gap-1 overflow-x-auto border-b border-zinc-200 px-6 py-2.5 dark:border-zinc-800"
            >
              {TABS.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={tab === id}
                  onClick={() => {
                    setTab(id);
                    setFeedback(null);
                  }}
                  className={`inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-medium transition-colors ${
                    tab === id
                      ? 'bg-blue-600 text-white'
                      : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              ))}
            </div>

            {/* Body */}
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

              {/* OVERVIEW */}
              {tab === 'overview' && overview && (
                <div className="space-y-6">
                  <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                    <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 dark:border-zinc-800 dark:bg-[#090B10]/80">
                      <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                        Wallet Balance
                      </p>
                      <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-zinc-950 dark:text-white">
                        {formatMoney(overview.wallet.balanceCents, currency)}
                      </p>
                    </div>
                    <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 dark:border-zinc-800 dark:bg-[#090B10]/80">
                      <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                        Delivered Keys
                      </p>
                      <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-zinc-950 dark:text-white">
                        {overview.stats.deliveredKeysCount}
                      </p>
                    </div>
                    <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 dark:border-zinc-800 dark:bg-[#090B10]/80">
                      <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                        Saved Wishlist
                      </p>
                      <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-zinc-950 dark:text-white">
                        {overview.stats.wishlistCount}
                      </p>
                    </div>
                    <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 dark:border-zinc-800 dark:bg-[#090B10]/80">
                      <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                        Open Tickets
                      </p>
                      <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-zinc-950 dark:text-white">
                        {overview.stats.openTicketsCount}
                      </p>
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-3">
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenOrdersVault();
                      }}
                      className="flex items-center gap-3 rounded-xl border border-zinc-200 p-4 text-left transition-colors hover:border-blue-500/50 dark:border-zinc-800 dark:bg-[#090B10]/50"
                    >
                      <KeyRound className="h-5 w-5 shrink-0 text-blue-600 dark:text-blue-400" />
                      <div>
                        <p className="text-xs font-semibold text-zinc-950 dark:text-white">
                          Orders &amp; Code Vault
                        </p>
                        <p className="text-[11px] text-zinc-500">
                          {overview.stats.deliveredOrders} delivered{' '}
                          {overview.stats.deliveredOrders === 1 ? 'order' : 'orders'}
                        </p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setTab('wallet')}
                      className="flex items-center gap-3 rounded-xl border border-zinc-200 p-4 text-left transition-colors hover:border-blue-500/50 dark:border-zinc-800 dark:bg-[#090B10]/50"
                    >
                      <Wallet className="h-5 w-5 shrink-0 text-blue-600 dark:text-blue-400" />
                      <div>
                        <p className="text-xs font-semibold text-zinc-950 dark:text-white">
                          Top Up Wallet
                        </p>
                        <p className="text-[11px] text-zinc-500">Double-entry ledger</p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenAuth();
                      }}
                      className="flex items-center gap-3 rounded-xl border border-zinc-200 p-4 text-left transition-colors hover:border-blue-500/50 dark:border-zinc-800 dark:bg-[#090B10]/50"
                    >
                      <Shield className="h-5 w-5 shrink-0 text-blue-600 dark:text-blue-400" />
                      <div>
                        <p className="text-xs font-semibold text-zinc-950 dark:text-white">
                          Security &amp; 2FA
                        </p>
                        <p className="text-[11px] text-zinc-500">TOTP, OAuth &amp; sessions</p>
                      </div>
                    </button>
                  </div>
                </div>
              )}

              {/* WALLET */}
              {tab === 'wallet' && walletData && (
                <div className="space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-zinc-200 bg-zinc-50/70 p-5 dark:border-zinc-800 dark:bg-[#090B10]/80">
                    <div>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">Available Balance</p>
                      <p className="mt-1 font-mono text-3xl font-semibold tabular-nums text-zinc-950 dark:text-white">
                        {formatMoney(walletData.wallet.balanceCents, currency)}
                      </p>
                      <p className="mt-1 text-[11px] text-zinc-500">
                        Protected by atomic balance checks and idempotent ledger keys
                      </p>
                    </div>
                    {walletData.sandboxTopupEnabled && (
                      <div className="space-y-2">
                        <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                          Sandbox Quick Top-up
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {[2500, 5000, 10000].map((amt) => (
                            <button
                              key={amt}
                              type="button"
                              disabled={busy}
                              onClick={() => handleSandboxTopup(amt)}
                              className="h-9 rounded-lg border border-zinc-300 bg-white px-3 font-mono text-xs font-semibold text-zinc-900 hover:border-blue-500 hover:text-blue-600 disabled:opacity-50 dark:border-zinc-700 dark:bg-[#11141C] dark:text-zinc-100"
                            >
                              +{formatMoney(amt, currency)}
                            </button>
                          ))}
                        </div>
                        <form
                          className="flex gap-2"
                          onSubmit={(e) => {
                            e.preventDefault();
                            const cents = Math.round(Number.parseFloat(topupCustom) * 100);
                            if (Number.isFinite(cents) && cents > 0) handleSandboxTopup(cents);
                          }}
                        >
                          <input
                            type="number"
                            min="1"
                            max="1000"
                            step="1"
                            value={topupCustom}
                            onChange={(e) => setTopupCustom(e.target.value)}
                            aria-label="Custom top-up USD amount"
                            className="h-8 w-24 rounded-lg border border-zinc-300 bg-white px-2.5 font-mono text-xs text-zinc-900 dark:border-zinc-700 dark:bg-[#11141C] dark:text-white"
                          />
                          <button
                            type="submit"
                            disabled={busy}
                            className="h-8 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                          >
                            Add Funds
                          </button>
                        </form>
                      </div>
                    )}
                  </div>

                  <div>
                    <h3 className="text-xs font-semibold text-zinc-900 dark:text-white">
                      Transaction Ledger
                    </h3>
                    {walletData.entries.length === 0 ? (
                      <p className="mt-3 rounded-xl border border-dashed border-zinc-300 p-6 text-center text-xs text-zinc-500 dark:border-zinc-800">
                        No wallet transactions yet.
                      </p>
                    ) : (
                      <div className="mt-3 overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-zinc-200 bg-zinc-50 text-[11px] text-zinc-500 dark:border-zinc-800 dark:bg-[#090B10]">
                            <tr>
                              <th className="px-4 py-2.5 font-medium">Type</th>
                              <th className="px-4 py-2.5 font-medium">Note</th>
                              <th className="px-4 py-2.5 text-right font-medium">Amount</th>
                              <th className="px-4 py-2.5 text-right font-medium">Balance After</th>
                              <th className="px-4 py-2.5 text-right font-medium">Date</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                            {walletData.entries.map((entry) => (
                              <tr key={entry.id}>
                                <td className="px-4 py-2.5 font-mono text-[11px] font-semibold text-zinc-900 dark:text-zinc-200">
                                  {entry.entryType}
                                </td>
                                <td className="px-4 py-2.5 text-zinc-600 dark:text-zinc-400">
                                  {entry.note ?? entry.referenceType}
                                </td>
                                <td
                                  className={`px-4 py-2.5 text-right font-mono font-semibold tabular-nums ${
                                    entry.amountCents >= 0
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-rose-600 dark:text-rose-400'
                                  }`}
                                >
                                  {entry.amountCents >= 0 ? '+' : ''}
                                  {formatMoney(entry.amountCents, currency)}
                                </td>
                                <td className="px-4 py-2.5 text-right font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                                  {formatMoney(entry.balanceAfterCents, currency)}
                                </td>
                                <td className="px-4 py-2.5 text-right text-[11px] text-zinc-500">
                                  {new Date(entry.createdAt).toLocaleString()}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* WISHLIST */}
              {tab === 'wishlist' && (
                <div>
                  {wishlist.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-zinc-300 p-10 text-center dark:border-zinc-800">
                      <Heart className="mx-auto mb-2 h-6 w-6 text-zinc-400" />
                      <p className="text-sm font-medium text-zinc-900 dark:text-white">
                        Your wishlist is empty
                      </p>
                      <p className="mt-1 text-xs text-zinc-500">
                        Open any product listing and save it to your wishlist for later.
                      </p>
                    </div>
                  ) : (
                    <ul className="space-y-3">
                      {wishlist.map(({ product }) => {
                        const finalCents = Math.max(0, product.priceCents - product.discountCents);
                        return (
                          <li
                            key={product.id}
                            className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-zinc-200 bg-zinc-50/60 p-4 dark:border-zinc-800 dark:bg-[#090B10]/70"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-zinc-950 dark:text-white">
                                {product.title}
                              </p>
                              <p className="mt-0.5 text-xs text-zinc-500">
                                {product.region} ·{' '}
                                <span className="font-mono tabular-nums">
                                  {formatMoney(finalCents, currency)}
                                </span>{' '}
                                · {product.stockAvailable} in stock
                              </p>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={product.stockAvailable <= 0}
                                onClick={() => onAddToCart(product)}
                                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-40"
                              >
                                <ShoppingBag className="h-3.5 w-3.5" /> Add
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleRemoveWishlist(product.id)}
                                aria-label={`Remove ${product.title} from wishlist`}
                                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-300 text-zinc-500 hover:bg-rose-500/10 hover:text-rose-500 dark:border-zinc-700"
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
              )}

              {/* REVIEWS */}
              {tab === 'reviews' && (
                <div className="space-y-6">
                  <form
                    onSubmit={handleSubmitReview}
                    className="space-y-3 rounded-xl border border-zinc-200 bg-zinc-50/70 p-5 dark:border-zinc-800 dark:bg-[#090B10]/70"
                  >
                    <h3 className="text-xs font-semibold text-zinc-950 dark:text-white">
                      Write or Update a Product Review
                    </h3>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor="review-product"
                          className="block text-[11px] font-medium text-zinc-500"
                        >
                          Product
                        </label>
                        <select
                          id="review-product"
                          value={reviewProductId}
                          onChange={(e) => setReviewProductId(e.target.value)}
                          className="mt-1 h-9 w-full rounded-lg border border-zinc-300 bg-white px-3 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-[#11141C] dark:text-white"
                        >
                          {products.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.title}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label
                          htmlFor="review-rating"
                          className="block text-[11px] font-medium text-zinc-500"
                        >
                          Rating
                        </label>
                        <select
                          id="review-rating"
                          value={reviewRating}
                          onChange={(e) => setReviewRating(Number(e.target.value))}
                          className="mt-1 h-9 w-full rounded-lg border border-zinc-300 bg-white px-3 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-[#11141C] dark:text-white"
                        >
                          {[5, 4, 3, 2, 1].map((n) => (
                            <option key={n} value={n}>
                              {n} Star{n === 1 ? '' : 's'}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <textarea
                      required
                      rows={2}
                      value={reviewComment}
                      onChange={(e) => setReviewComment(e.target.value)}
                      placeholder="Share your experience with delivery speed and code activation..."
                      className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-[#11141C] dark:text-white"
                    />
                    <button
                      type="submit"
                      disabled={busy || reviewComment.trim().length < 3}
                      className="h-9 rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                    >
                      Submit Review
                    </button>
                  </form>

                  <div className="space-y-3">
                    {reviews.length === 0 ? (
                      <p className="text-center text-xs text-zinc-500">
                        You have not submitted any reviews yet.
                      </p>
                    ) : (
                      reviews.map((rev) => {
                        const prod = products.find((p) => p.id === rev.productId);
                        return (
                          <div
                            key={rev.id}
                            className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-xs font-semibold text-zinc-950 dark:text-white">
                                {prod?.title ?? rev.productId}
                              </p>
                              <span className="font-mono text-xs text-amber-500">
                                {'★'.repeat(rev.rating)}
                                {'☆'.repeat(5 - rev.rating)}
                              </span>
                            </div>
                            <p className="mt-1.5 text-xs text-zinc-600 dark:text-zinc-300">
                              {rev.comment}
                            </p>
                            <p className="mt-2 text-[11px] text-zinc-500">
                              {rev.verifiedPurchase ? 'Verified purchase · ' : ''}
                              {new Date(rev.createdAt).toLocaleDateString()}
                            </p>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              {/* REFERRALS */}
              {tab === 'referrals' && referral && (
                <div className="space-y-6">
                  <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-5 dark:border-zinc-800 dark:bg-[#090B10]/80">
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">Your Referral Code</p>
                    <div className="mt-2 flex flex-wrap items-center gap-3">
                      <code className="rounded-lg border border-zinc-300 bg-white px-4 py-2 font-mono text-base font-semibold text-blue-600 dark:border-zinc-700 dark:bg-[#11141C] dark:text-blue-400">
                        {referral.code}
                      </code>
                      <button
                        type="button"
                        onClick={handleCopyReferral}
                        className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3.5 text-xs font-medium text-zinc-800 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-[#11141C] dark:text-zinc-200"
                      >
                        {copiedRef ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-500" /> Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" /> Copy Code
                          </>
                        )}
                      </button>
                    </div>
                    <p className="mt-3 text-xs text-zinc-600 dark:text-zinc-400">
                      Share your code with friends. When redeemed, both accounts receive{' '}
                      <span className="font-mono font-semibold tabular-nums">
                        {formatMoney(200, currency)}
                      </span>{' '}
                      in NovaKey Wallet credit.
                    </p>
                    <div className="mt-4 flex gap-6 border-t border-zinc-200 pt-4 text-xs dark:border-zinc-800">
                      <div>
                        <p className="text-zinc-500">Total Referrals</p>
                        <p className="font-mono text-lg font-semibold tabular-nums text-zinc-950 dark:text-white">
                          {referral.totalReferrals}
                        </p>
                      </div>
                      <div>
                        <p className="text-zinc-500">Credits Earned</p>
                        <p className="font-mono text-lg font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                          {formatMoney(referral.totalEarnedCents, currency)}
                        </p>
                      </div>
                    </div>
                  </div>

                  {referral.hasClaimedReferral ? (
                    <p className="text-xs text-emerald-600 dark:text-emerald-400">
                      Your account redeemed referral code{' '}
                      <span className="font-mono font-semibold">{referral.claimedCode}</span>.
                    </p>
                  ) : (
                    <form
                      onSubmit={handleApplyReferral}
                      className="rounded-xl border border-zinc-200 p-5 dark:border-zinc-800"
                    >
                      <h3 className="text-xs font-semibold text-zinc-950 dark:text-white">
                        Have a friend&apos;s referral code?
                      </h3>
                      <div className="mt-3 flex gap-2">
                        <input
                          type="text"
                          value={claimCode}
                          onChange={(e) => setClaimCode(e.target.value)}
                          placeholder="NKREF-XXXXXXXX"
                          aria-label="Referral code to redeem"
                          className="h-9 flex-1 rounded-lg border border-zinc-300 bg-white px-3 font-mono text-xs uppercase text-zinc-900 placeholder:normal-case dark:border-zinc-700 dark:bg-[#090B10] dark:text-white"
                        />
                        <button
                          type="submit"
                          disabled={busy || !claimCode.trim()}
                          className="h-9 rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                        >
                          Redeem
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}

              {/* SUPPORT */}
              {tab === 'support' && (
                <div className="space-y-6">
                  <form
                    onSubmit={handleCreateTicket}
                    className="space-y-3 rounded-xl border border-zinc-200 bg-zinc-50/70 p-5 dark:border-zinc-800 dark:bg-[#090B10]/70"
                  >
                    <h3 className="text-xs font-semibold text-zinc-950 dark:text-white">
                      Open a Support Ticket
                    </h3>
                    <div className="grid gap-3 sm:grid-cols-3">
                      <input
                        type="text"
                        required
                        value={ticketSubject}
                        onChange={(e) => setTicketSubject(e.target.value)}
                        placeholder="Subject (e.g. Question about order)"
                        aria-label="Ticket subject"
                        className="h-9 rounded-lg border border-zinc-300 bg-white px-3 text-xs text-zinc-900 sm:col-span-2 dark:border-zinc-700 dark:bg-[#11141C] dark:text-white"
                      />
                      <select
                        value={ticketPriority}
                        onChange={(e) =>
                          setTicketPriority(e.target.value as 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT')
                        }
                        aria-label="Ticket priority"
                        className="h-9 rounded-lg border border-zinc-300 bg-white px-3 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-[#11141C] dark:text-white"
                      >
                        <option value="LOW">Low Priority</option>
                        <option value="NORMAL">Normal Priority</option>
                        <option value="HIGH">High Priority</option>
                        <option value="URGENT">Urgent Priority</option>
                      </select>
                    </div>
                    <textarea
                      required
                      rows={2}
                      value={ticketMessage}
                      onChange={(e) => setTicketMessage(e.target.value)}
                      placeholder="Describe how our team can help you..."
                      className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-[#11141C] dark:text-white"
                    />
                    <button
                      type="submit"
                      disabled={busy}
                      className="h-9 rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                    >
                      Create Ticket
                    </button>
                  </form>

                  <div className="space-y-3">
                    {tickets.length === 0 ? (
                      <p className="text-center text-xs text-zinc-500">No support tickets yet.</p>
                    ) : (
                      tickets.map((tkt) => {
                        const expanded = expandedTicketId === tkt.id;
                        return (
                          <div
                            key={tkt.id}
                            className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800"
                          >
                            <button
                              type="button"
                              onClick={() => setExpandedTicketId(expanded ? null : tkt.id)}
                              className="flex w-full items-start justify-between gap-3 text-left"
                            >
                              <div>
                                <p className="text-xs font-semibold text-zinc-950 dark:text-white">
                                  {tkt.subject}
                                </p>
                                <p className="mt-0.5 text-[11px] text-zinc-500">
                                  {tkt.status} · {tkt.priority} · {tkt.messages.length} message
                                  {tkt.messages.length === 1 ? '' : 's'}
                                </p>
                              </div>
                              <span className="text-[11px] text-blue-600 dark:text-blue-400">
                                {expanded ? 'Hide' : 'View'}
                              </span>
                            </button>

                            {expanded && (
                              <div className="mt-3 space-y-2 border-t border-zinc-200 pt-3 dark:border-zinc-800">
                                {tkt.messages.map((msg) => (
                                  <div
                                    key={msg.id}
                                    className="rounded-lg bg-zinc-50 p-3 text-xs dark:bg-[#090B10]"
                                  >
                                    <p className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
                                      {msg.senderRole} · {new Date(msg.createdAt).toLocaleString()}
                                    </p>
                                    <p className="mt-1 text-zinc-800 dark:text-zinc-200">
                                      {msg.body}
                                    </p>
                                  </div>
                                ))}
                                <div className="flex gap-2 pt-1">
                                  <input
                                    type="text"
                                    value={replyText}
                                    onChange={(e) => setReplyText(e.target.value)}
                                    placeholder="Write a follow-up reply..."
                                    aria-label="Reply to ticket"
                                    className="h-9 flex-1 rounded-lg border border-zinc-300 bg-white px-3 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-[#090B10] dark:text-white"
                                  />
                                  <button
                                    type="button"
                                    disabled={busy || replyText.trim().length < 2}
                                    onClick={() => handleReplyTicket(tkt.id)}
                                    className="h-9 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                                  >
                                    Send
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
