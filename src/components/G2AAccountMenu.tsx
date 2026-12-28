import { useEffect, useRef, useState } from 'react';
import {
  CalendarDays,
  ChevronRight,
  KeyRound,
  LayoutDashboard,
  ListOrdered,
  LogOut,
  ShieldCheck,
} from 'lucide-react';

import { OAuthBrandLogo, type OAuthProviderKey } from './BrandVisuals';

interface ProviderStatus {
  provider: OAuthProviderKey;
  label: string;
  configured: boolean;
  redirectUri: string;
}

interface G2AAccountMenuProps {
  open: boolean;
  signedInUser: { username: string; email: string } | null;
  isStaff: boolean;
  onClose: () => void;
  onOpenAuthModal: (mode: 'login' | 'register') => void;
  onOpenDashboard: () => void;
  onOpenOrders: () => void;
  onOpenVault: () => void;
  onOpenAdminEvents: () => void;
  onSignedOut: () => void;
  onOAuthSuccess: () => void;
}

function ProviderBadgeIcon({ provider }: { provider: ProviderStatus['provider'] }) {
  return <OAuthBrandLogo provider={provider} className="h-5 w-5" />;
}

const DEFAULT_PROVIDERS: ProviderStatus[] = [
  { provider: 'google', label: 'Google', configured: false, redirectUri: '' },
  { provider: 'discord', label: 'Discord', configured: false, redirectUri: '' },
  { provider: 'tiktok', label: 'TikTok', configured: false, redirectUri: '' },
  { provider: 'microsoft', label: 'Microsoft', configured: false, redirectUri: '' },
];

export function G2AAccountMenu({
  open,
  signedInUser,
  isStaff,
  onClose,
  onOpenAuthModal,
  onOpenDashboard,
  onOpenOrders,
  onOpenVault,
  onOpenAdminEvents,
  onSignedOut,
  onOAuthSuccess,
}: G2AAccountMenuProps) {
  const [providers, setProviders] = useState<ProviderStatus[]>(DEFAULT_PROVIDERS);
  const [oauthError, setOauthError] = useState<string | null>(null);
  const [busyProvider, setBusyProvider] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const popupRef = useRef<Window | null>(null);
  const pollRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (pollRef.current !== null) {
        window.clearInterval(pollRef.current);
        pollRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    setOauthError(null);
    fetch('/api/v1/auth/providers', { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { providers?: ProviderStatus[] } | null) => {
        if (data?.providers && data.providers.length > 0) {
          setProviders(data.providers);
        }
      })
      .catch(() => undefined);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function handleOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        const trigger = (e.target as HTMLElement | null)?.closest('[data-account-trigger="true"]');
        if (!trigger) onClose();
      }
    }
    function handleEsc(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    function handleMessage(event: MessageEvent) {
      if (event.origin !== window.location.origin) return;
      if (popupRef.current && event.source !== popupRef.current) return;
      const data = event.data as { type?: string } | null;
      if (data?.type === 'OAUTH_AUTH_SUCCESS') {
        if (pollRef.current !== null) {
          window.clearInterval(pollRef.current);
          pollRef.current = null;
        }
        popupRef.current = null;
        onOAuthSuccess();
        onClose();
      } else if (data?.type === 'OAUTH_AUTH_ERROR') {
        setOauthError('OAuth sign-in was cancelled or failed. Please try again.');
      }
    }
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [open, onClose, onOAuthSuccess]);

  async function startOAuth(provider: ProviderStatus['provider']) {
    setOauthError(null);
    setBusyProvider(provider);
    try {
      const res = await fetch(`/api/v1/auth/oauth/${provider}/url?mode=login`, {
        credentials: 'include',
      });
      const json = (await res.json().catch(() => ({}))) as {
        url?: string;
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(json.error?.message || `Unable to start sign-in (HTTP ${res.status}).`);
      }
      if (!json.url) {
        throw new Error('Sign-in service did not return a valid redirect URL. Please redeploy the API.');
      }
      const popup = window.open(
        json.url,
        `novakey_oauth_${provider}`,
        'width=520,height=640,resizable=yes,scrollbars=yes',
      );
      if (!popup) {
        window.location.href = json.url;
        return;
      }
      popupRef.current = popup;
      if (pollRef.current !== null) {
        window.clearInterval(pollRef.current);
      }
      pollRef.current = window.setInterval(() => {
        if (popup.closed) {
          if (pollRef.current !== null) {
            window.clearInterval(pollRef.current);
            pollRef.current = null;
          }
          popupRef.current = null;
          fetch('/api/v1/auth/status', { credentials: 'include' })
            .then((r) => (r.ok ? r.json() : null))
            .then((status: { authenticated?: boolean } | null) => {
              if (status?.authenticated) {
                onOAuthSuccess();
                onClose();
              }
            })
            .catch(() => undefined);
        }
      }, 600);
    } catch (err) {
      setOauthError(err instanceof Error ? err.message : 'Unable to start sign-in.');
    } finally {
      setBusyProvider(null);
    }
  }

  async function handleSignOut() {
    try {
      await fetch('/api/v1/auth/logout', { method: 'POST', credentials: 'include' });
    } finally {
      onSignedOut();
      onClose();
    }
  }

  if (!open) return null;

  const displayProviders = providers.slice(0, 3);

  return (
    <div
      ref={menuRef}
      role="dialog"
      aria-label="Account menu"
      className="fixed inset-x-3 top-[calc(env(safe-area-inset-top,0px)+104px)] z-50 mx-auto max-h-[calc(100dvh-116px)] max-w-[360px] overflow-y-auto rounded-xl border border-zinc-700/80 bg-[#1B1E26] p-4 text-white shadow-2xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-[calc(100%+12px)] sm:mx-0 sm:max-h-none sm:w-[320px] sm:max-w-none sm:overflow-visible sm:p-5"
    >
      {/* Top caret triangle matching G2A popover (desktop/tablet only) */}
      <span
        aria-hidden="true"
        className="hidden sm:block sm:absolute sm:-top-2 sm:right-12 sm:h-4 sm:w-4 sm:rotate-45 sm:border-l sm:border-t sm:border-zinc-700/80 sm:bg-[#1B1E26]"
      />

      {!signedInUser ? (
        <>
          <h3 className="font-display text-center text-base font-bold text-white">Welcome!</h3>

          <div className="mt-4 space-y-2.5">
            {displayProviders.map((prov) => (
              <button
                key={prov.provider}
                type="button"
                disabled={busyProvider === prov.provider}
                onClick={() => startOAuth(prov.provider)}
                className="flex h-11 w-full items-center justify-center gap-2.5 rounded-md border border-zinc-500/70 bg-transparent px-4 text-sm font-medium text-white transition-colors hover:border-white hover:bg-white/5 disabled:opacity-60 sm:h-10"
              >
                <ProviderBadgeIcon provider={prov.provider} />
                <span>
                  {busyProvider === prov.provider
                    ? `Connecting ${prov.label}...`
                    : `Sign in with ${prov.label}`}
                </span>
              </button>
            ))}

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenAuthModal('login');
              }}
              className="mt-1 flex h-11 w-full items-center justify-center rounded-md bg-[#1472FF] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#0D5CE0] sm:h-10"
            >
              Sign in
            </button>
          </div>

          {oauthError && (
            <p
              role="alert"
              className="mt-3 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs leading-snug text-amber-200"
            >
              {oauthError}
            </p>
          )}

          <p className="mt-3 text-[11px] leading-relaxed text-zinc-400">
            By signing in with Google, Discord, or TikTok, you agree to NovaKey&apos;s Terms &amp;
            Conditions and Privacy Policy.
          </p>

          <div className="mt-4 border-t border-zinc-700/70 pt-3.5 text-center text-xs">
            <p className="font-semibold text-zinc-200">Don&apos;t have an account?</p>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenAuthModal('register');
              }}
              className="mt-1 font-semibold text-[#3898FF] transition-colors hover:text-[#66b0ff]"
            >
              Register
            </button>
          </div>
        </>
      ) : (
        <div className="pb-1">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-white">{signedInUser.username}</p>
              <p className="truncate text-xs text-zinc-400">{signedInUser.email}</p>
            </div>
            <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" />
          </div>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenAuthModal('login');
              }}
              className="flex h-9 flex-1 items-center justify-center rounded-md border border-zinc-600 text-xs font-semibold text-zinc-100 hover:bg-white/5"
            >
              Security &amp; 2FA
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-zinc-600 px-3 text-xs font-semibold text-zinc-200 hover:border-rose-400 hover:text-rose-300"
            >
              <LogOut className="h-3.5 w-3.5" />
              Out
            </button>
          </div>
        </div>
      )}

      {/* Quick links section matching G2A */}
      <div className="mt-4 space-y-1 border-t border-zinc-700/70 pt-3">
        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenDashboard();
          }}
          className="flex w-full items-center justify-between rounded-md px-2 py-2 text-sm text-zinc-200 transition-colors hover:bg-white/5 hover:text-white"
        >
          <span className="flex items-center gap-2.5">
            <LayoutDashboard className="h-4 w-4 text-zinc-400" />
            Dashboard
          </span>
          <ChevronRight className="h-3.5 w-3.5 text-zinc-500" />
        </button>

        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenOrders();
          }}
          className="flex w-full items-center justify-between rounded-md px-2 py-2 text-sm text-zinc-200 transition-colors hover:bg-white/5 hover:text-white"
        >
          <span className="flex items-center gap-2.5">
            <KeyRound className="h-4 w-4 text-zinc-400" />
            Your keys
          </span>
          <ChevronRight className="h-3.5 w-3.5 text-zinc-500" />
        </button>

        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenVault();
          }}
          className="flex w-full items-center justify-between rounded-md px-2 py-2 text-sm text-zinc-200 transition-colors hover:bg-white/5 hover:text-white"
        >
          <span className="flex items-center gap-2.5">
            <ListOrdered className="h-4 w-4 text-zinc-400" />
            Order History
          </span>
          <ChevronRight className="h-3.5 w-3.5 text-zinc-500" />
        </button>

        {isStaff && (
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenAdminEvents();
            }}
            className="flex w-full items-center justify-between rounded-md px-2 py-2 text-sm text-amber-300 transition-colors hover:bg-amber-500/10 hover:text-amber-200"
          >
            <span className="flex items-center gap-2.5">
              <CalendarDays className="h-4 w-4" />
              Admin &amp; Events
            </span>
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}
