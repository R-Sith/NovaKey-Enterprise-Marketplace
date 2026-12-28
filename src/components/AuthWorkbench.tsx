import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  KeyRound,
  LogOut,
  Shield,
  ShieldAlert,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { OAuthBrandLogo, type OAuthProviderKey } from './BrandVisuals';
import type { SignedInUser } from '../utils/roles';

interface SafeUser {
  id: string;
  username: string;
  email: string;
  emailVerified: boolean;
  mfaEnabled: boolean;
  hasPassword: boolean;
  roles: string[];
  linkedProviders: string[];
  lastLoginDevice: string | null;
}

interface ProviderStatus {
  provider: OAuthProviderKey;
  label: string;
  configured: boolean;
  redirectUri: string;
}

interface SessionItem {
  id: string;
  audience: string;
  deviceLabel: string | null;
  mfaVerified: boolean;
  isCurrent: boolean;
  createdAt: string;
}

interface AuthEventItem {
  id: string;
  eventType: string;
  ipMasked: string | null;
  createdAt: string;
}

interface AuthWorkbenchProps {
  initialMode?: 'login' | 'register' | 'forgot';
  onAuthChange?: (user: SignedInUser | null) => void;
}

export function AuthWorkbench({ initialMode = 'login', onAuthChange }: AuthWorkbenchProps) {
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>(initialMode);
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);
  const [user, setUser] = useState<SafeUser | null>(null);
  const [providers, setProviders] = useState<ProviderStatus[]>([]);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [events, setEvents] = useState<AuthEventItem[]>([]);
  const [totpSecret, setTotpSecret] = useState<string | null>(null);
  const [totpUri, setTotpUri] = useState<string | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const popupRef = useRef<Window | null>(null);
  const onAuthChangeRef = useRef(onAuthChange);

  useEffect(() => {
    onAuthChangeRef.current = onAuthChange;
  }, [onAuthChange]);

  const loadAccountState = useCallback(async () => {
    try {
      const statusRes = await fetch('/api/v1/auth/status', { credentials: 'include' });
      if (!statusRes.ok) {
        setUser(null);
        setSessions([]);
        setEvents([]);
        onAuthChangeRef.current?.(null);
        return;
      }
      const statusData = (await statusRes.json()) as {
        authenticated: boolean;
        user: SafeUser | null;
      };
      if (!statusData.authenticated || !statusData.user) {
        setUser(null);
        setSessions([]);
        setEvents([]);
        onAuthChangeRef.current?.(null);
        return;
      }
      setUser(statusData.user);
      onAuthChangeRef.current?.({
        username: statusData.user.username,
        email: statusData.user.email,
        roles: statusData.user.roles ?? [],
      });

      const [sesRes, evtRes] = await Promise.all([
        fetch('/api/v1/auth/sessions', { credentials: 'include' }),
        fetch('/api/v1/auth/events', { credentials: 'include' }),
      ]);
      if (sesRes.ok) {
        const sesData = (await sesRes.json()) as { items: SessionItem[] };
        setSessions(sesData.items);
      }
      if (evtRes.ok) {
        const evtData = (await evtRes.json()) as { items: AuthEventItem[] };
        setEvents(evtData.items);
      }
    } catch {
      setUser(null);
      onAuthChangeRef.current?.(null);
    }
  }, []);

  useEffect(() => {
    fetch('/api/v1/auth/providers', { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { providers?: ProviderStatus[] } | null) => {
        if (data?.providers) setProviders(data.providers);
      })
      .catch(() => undefined);

    loadAccountState();
  }, [loadAccountState]);

  useEffect(() => {
    function handleMessage(event: MessageEvent) {
      if (event.origin !== window.location.origin) return;
      if (popupRef.current && event.source !== popupRef.current) return;
      const data = event.data as { type?: string } | null;
      if (data?.type === 'OAUTH_AUTH_SUCCESS') {
        setFeedback({ kind: 'ok', text: 'External account authenticated successfully.' });
        loadAccountState();
      } else if (data?.type === 'OAUTH_AUTH_ERROR') {
        setFeedback({ kind: 'err', text: 'OAuth sign-in was cancelled or failed.' });
      }
    }
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [loadAccountState]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const endpoint =
        mode === 'register'
          ? '/api/v1/auth/register'
          : mode === 'login'
            ? '/api/v1/auth/login'
            : '/api/v1/auth/password/forgot';
      const payload =
        mode === 'register'
          ? { username, email, password }
          : mode === 'login'
            ? { email, password }
            : { email };

      const res = await fetch(endpoint, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as {
        message?: string;
        error?: { message?: string; details?: { fields?: Record<string, string> } };
      };
      if (!res.ok) {
        const fieldMsg = json.error?.details?.fields
          ? Object.values(json.error.details.fields).filter(Boolean).join(' · ')
          : '';
        throw new Error(fieldMsg || json.error?.message || 'Request failed');
      }

      if (mode === 'forgot') {
        setFeedback({ kind: 'ok', text: json.message ?? 'Reset request submitted.' });
      } else {
        setPassword('');
        setFeedback({
          kind: 'ok',
          text: mode === 'register' ? 'Account created and signed in.' : 'Signed in successfully.',
        });
        await loadAccountState();
      }
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Request failed' });
    } finally {
      setBusy(false);
    }
  }

  async function handleOAuthClick(provider: ProviderStatus, linkMode: 'login' | 'link') {
    setFeedback(null);
    try {
      const res = await fetch(`/api/v1/auth/oauth/${provider.provider}/url?mode=${linkMode}`, {
        credentials: 'include',
      });
      const json = (await res.json()) as { url?: string; error?: { message?: string } };
      if (!res.ok || !json.url) {
        throw new Error(json.error?.message || `${provider.label} OAuth is not configured yet.`);
      }
      const popup = window.open(json.url, 'oauth_popup', 'width=600,height=700');
      if (!popup) {
        setFeedback({ kind: 'err', text: 'Popup was blocked. Allow popups to connect your account.' });
        return;
      }
      popupRef.current = popup;
      const poll = window.setInterval(() => {
        if (popup.closed) {
          window.clearInterval(poll);
          popupRef.current = null;
          loadAccountState();
        }
      }, 600);
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Unable to start OAuth' });
    }
  }

  async function handleUnlink(provider: string) {
    setFeedback(null);
    const res = await fetch(`/api/v1/auth/oauth/${provider}`, {
      method: 'DELETE',
      credentials: 'include',
    });
    const json = (await res.json()) as { error?: { message?: string } };
    if (!res.ok) {
      setFeedback({ kind: 'err', text: json.error?.message || 'Unable to unlink provider' });
      return;
    }
    setFeedback({ kind: 'ok', text: `Unlinked ${provider}.` });
    await loadAccountState();
  }

  async function handleSetupTotp() {
    setFeedback(null);
    const res = await fetch('/api/v1/auth/mfa/totp/setup', {
      method: 'POST',
      credentials: 'include',
    });
    const json = (await res.json()) as { secret?: string; otpauthUri?: string; error?: { message?: string } };
    if (!res.ok || !json.secret) {
      setFeedback({ kind: 'err', text: json.error?.message || 'Unable to initialize 2FA' });
      return;
    }
    setTotpSecret(json.secret);
    setTotpUri(json.otpauthUri ?? null);
  }

  async function handleVerifyTotp(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const res = await fetch('/api/v1/auth/mfa/totp/verify', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: totpCode }),
    });
    const json = (await res.json()) as { error?: { message?: string } };
    if (!res.ok) {
      setFeedback({ kind: 'err', text: json.error?.message || 'Invalid verification code' });
      return;
    }
    setTotpCode('');
    setTotpSecret(null);
    setTotpUri(null);
    setFeedback({ kind: 'ok', text: 'TOTP 2FA verified and step-up active for 10 minutes.' });
    await loadAccountState();
  }

  async function handleRevokeSession(sessionId: string) {
    const res = await fetch(`/api/v1/auth/sessions/${sessionId}`, {
      method: 'DELETE',
      credentials: 'include',
    });
    if (res.ok) {
      setFeedback({ kind: 'ok', text: 'Session revoked.' });
      await loadAccountState();
    }
  }

  async function handleLogout() {
    await fetch('/api/v1/auth/logout', { method: 'POST', credentials: 'include' });
    setUser(null);
    setSessions([]);
    setEvents([]);
    onAuthChangeRef.current?.(null);
    setFeedback({ kind: 'ok', text: 'Signed out.' });
  }

  const displayCallbackUrl = `${window.location.origin}/auth/callback`;

  return (
    <div className="space-y-5">
      {feedback && (
        <div
          role={feedback.kind === 'err' ? 'alert' : 'status'}
          className={`flex items-center gap-2 rounded-lg border px-4 py-3 text-sm ${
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

      {!user ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-6 dark:border-zinc-800 dark:bg-[#090B10]/70">
            <div className="mb-5 flex gap-2 border-b border-zinc-200 pb-3 dark:border-zinc-800" role="tablist">
              {(['login', 'register', 'forgot'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={mode === tab}
                  onClick={() => {
                    setMode(tab);
                    setFeedback(null);
                  }}
                  className={`whitespace-nowrap shrink-0 rounded-md px-3.5 py-1.5 text-xs font-semibold capitalize transition-colors ${
                    mode === tab
                      ? 'bg-[#1472FF] text-white'
                      : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100'
                  }`}
                >
                  {tab === 'forgot' ? 'Reset Password' : tab}
                </button>
              ))}
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'register' && (
                <div>
                  <label htmlFor="auth-username" className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Username
                  </label>
                  <input
                    id="auth-username"
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="nova_player"
                    className="mt-1.5 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-950 placeholder:text-zinc-400 focus:border-blue-500 focus:outline-none dark:border-zinc-700 dark:bg-[#11141C] dark:text-white dark:placeholder:text-zinc-500"
                  />
                </div>
              )}

              <div>
                <label htmlFor="auth-email" className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Email address
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="mt-1.5 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-950 placeholder:text-zinc-400 focus:border-blue-500 focus:outline-none dark:border-zinc-700 dark:bg-[#11141C] dark:text-white dark:placeholder:text-zinc-500"
                />
              </div>

              {mode !== 'forgot' && (
                <div>
                  <label htmlFor="auth-password" className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Password
                  </label>
                  <input
                    id="auth-password"
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={mode === 'register' ? '10+ chars, upper/lower & digit' : 'Your password'}
                    className="mt-1.5 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-950 placeholder:text-zinc-400 focus:border-blue-500 focus:outline-none dark:border-zinc-700 dark:bg-[#11141C] dark:text-white dark:placeholder:text-zinc-500"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-md bg-[#1472FF] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0D5CE0] disabled:opacity-60"
              >
                {busy
                  ? 'Working...'
                  : mode === 'register'
                    ? 'Create Account'
                    : mode === 'login'
                      ? 'Sign In'
                      : 'Send Reset Request'}
              </button>
            </form>
          </div>

          <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-6 dark:border-zinc-800 dark:bg-[#090B10]/70">
            <h3 className="font-display text-sm font-semibold text-zinc-950 dark:text-white">
              Connected Identity Providers
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
              Sign in with OAuth 2.0 / OIDC PKCE S256 in a secure popup window. No passwords shared.
            </p>

            <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
              {providers.map((provider) => (
                <button
                  key={provider.provider}
                  type="button"
                  onClick={() => handleOAuthClick(provider, 'login')}
                  className="flex items-center justify-between gap-2 rounded-lg border border-zinc-300 bg-white px-3.5 py-2.5 text-left text-xs font-medium text-zinc-800 transition-colors hover:border-blue-500/60 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-[#11141C] dark:text-zinc-200 dark:hover:border-blue-500/60 dark:hover:bg-zinc-800/80"
                >
                  <span className="flex items-center gap-2.5">
                    <OAuthBrandLogo provider={provider.provider} className="h-4 w-4" />
                    <span>Continue with {provider.label}</span>
                  </span>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                </button>
              ))}
            </div>

            <div className="mt-5 rounded-lg border border-zinc-200 bg-white p-3 text-xs dark:border-zinc-800 dark:bg-[#11141C]">
              <p className="font-medium text-zinc-700 dark:text-zinc-300">OAuth Callback URI</p>
              <code className="mt-1 block break-all font-mono text-[11px] text-blue-600 dark:text-blue-400">
                {displayCallbackUrl}
              </code>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-zinc-200 bg-zinc-50/70 p-5 dark:border-zinc-800 dark:bg-[#090B10]/70">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-600/10 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400">
                <Shield className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-display text-sm font-semibold text-zinc-950 dark:text-white">
                  {user.username}
                </h3>
                <p className="text-xs text-zinc-600 dark:text-zinc-400">
                  {user.email} · {user.roles.join(', ')} · 2FA{' '}
                  <strong className={user.mfaEnabled ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
                    {user.mfaEnabled ? 'Enabled' : 'Off'}
                  </strong>
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-medium text-zinc-800 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:bg-[#11141C] dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-5 dark:border-zinc-800 dark:bg-[#090B10]/70">
              <div className="flex items-center justify-between gap-2">
                <h4 className="flex items-center gap-2 font-display text-sm font-semibold text-zinc-950 dark:text-white">
                  <Smartphone className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                  TOTP Two-Factor Auth
                </h4>
                {!totpSecret && (
                  <button
                    type="button"
                    onClick={handleSetupTotp}
                    className="whitespace-nowrap shrink-0 rounded-lg border border-blue-500/30 bg-blue-500/10 px-3 py-1.5 text-xs font-medium text-blue-700 transition-colors hover:bg-blue-500/20 dark:text-blue-300"
                  >
                    {user.mfaEnabled ? 'Rotate Key' : 'Enable 2FA'}
                  </button>
                )}
              </div>

              {totpSecret ? (
                <form onSubmit={handleVerifyTotp} className="mt-4 space-y-3">
                  <div className="rounded-lg border border-zinc-200 bg-white p-3 text-xs dark:border-zinc-800 dark:bg-[#11141C]">
                    <p className="text-zinc-600 dark:text-zinc-400">Secret Key (add to authenticator app):</p>
                    <code className="mt-1 block break-all font-mono text-blue-600 dark:text-blue-400">{totpSecret}</code>
                    {totpUri && (
                      <p className="mt-2 truncate text-[11px] text-zinc-500">{totpUri}</p>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <label htmlFor="totp-code" className="sr-only">
                      6-digit TOTP code
                    </label>
                    <input
                      id="totp-code"
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      value={totpCode}
                      onChange={(e) => setTotpCode(e.target.value)}
                      placeholder="123456"
                      className="w-36 rounded-lg border border-zinc-300 bg-white px-3 py-2 font-mono text-sm tracking-widest text-zinc-950 dark:border-zinc-700 dark:bg-[#11141C] dark:text-white"
                    />
                    <button
                      type="submit"
                      className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500"
                    >
                      Verify Code
                    </button>
                  </div>
                </form>
              ) : (
                <p className="mt-3 text-xs text-zinc-600 dark:text-zinc-400">
                  Authenticator secrets are encrypted at rest with AES-256-GCM before storage.
                </p>
              )}

              <div className="mt-5 border-t border-zinc-200 pt-4 dark:border-zinc-800">
                <h5 className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                  Linked OAuth Providers
                </h5>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {providers.map((p) => {
                    const linked = user.linkedProviders.includes(p.provider);
                    return linked ? (
                      <button
                        key={p.provider}
                        type="button"
                        onClick={() => handleUnlink(p.provider)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-xs text-emerald-700 hover:bg-rose-500/15 hover:text-rose-700 dark:text-emerald-300 dark:hover:text-rose-300"
                      >
                        <OAuthBrandLogo provider={p.provider} className="h-3.5 w-3.5" />
                        {p.label} (Unlink)
                      </button>
                    ) : (
                      <button
                        key={p.provider}
                        type="button"
                        onClick={() => handleOAuthClick(p, 'link')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs text-zinc-700 hover:border-blue-500/60 dark:border-zinc-700 dark:bg-[#11141C] dark:text-zinc-300"
                      >
                        <OAuthBrandLogo provider={p.provider} className="h-3.5 w-3.5" />+ Link{' '}
                        {p.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-5 dark:border-zinc-800 dark:bg-[#090B10]/70">
              <h4 className="flex items-center gap-2 font-display text-sm font-semibold text-zinc-950 dark:text-white">
                <KeyRound className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                Active Sessions ({sessions.length})
              </h4>
              <ul className="mt-3 space-y-2">
                {sessions.map((ses) => (
                  <li
                    key={ses.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-800 dark:bg-[#11141C]"
                  >
                    <div>
                      <p className="font-medium text-zinc-900 dark:text-zinc-200">
                        {ses.deviceLabel || 'Unknown device'}{' '}
                        {ses.isCurrent && (
                          <span className="text-emerald-600 dark:text-emerald-400">(Current)</span>
                        )}
                      </p>
                      <p className="text-[11px] text-zinc-500">
                        {ses.audience} · {new Date(ses.createdAt).toLocaleString()}
                      </p>
                    </div>
                    {!ses.isCurrent && (
                      <button
                        type="button"
                        aria-label={`Revoke session ${ses.id}`}
                        onClick={() => handleRevokeSession(ses.id)}
                        className="rounded p-1.5 text-zinc-400 hover:bg-rose-500/10 hover:text-rose-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>

              {events.length > 0 && (
                <div className="mt-4 border-t border-zinc-200 pt-3 dark:border-zinc-800">
                  <h5 className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                    Recent Account Events
                  </h5>
                  <ul className="mt-2 max-h-36 space-y-1 overflow-y-auto text-[11px] text-zinc-500 dark:text-zinc-400">
                    {events.slice(0, 8).map((ev) => (
                      <li key={ev.id} className="flex justify-between gap-2">
                        <span className="font-mono text-zinc-700 dark:text-zinc-300">{ev.eventType}</span>
                        <span>{new Date(ev.createdAt).toLocaleTimeString()}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
