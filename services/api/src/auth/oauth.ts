/**
 * Unified OAuth 2.0 / OIDC + PKCE (S256) adapter for:
 *   • Google
 *   • Discord
 *   • TikTok
 *   • Microsoft / Xbox identity
 *
 * Strictly derives redirect_uri from APP_URL (never request Host headers)
 * and renders minimal popup HTML posting only status flags to window.location.origin.
 */

import { generateRandomKeyBase64Url, toBase64Url } from '../crypto';
import type { WorkerEnv } from '../types';
import type { OAuthProvider } from './types';

export interface OAuthProviderConfig {
  provider: OAuthProvider;
  label: string;
  authorizeUrl: string;
  tokenUrl: string;
  userInfoUrl: string;
  scopes: string[];
  clientId?: string;
  clientSecret?: string;
  usesClientKeyParam?: boolean;
}

export interface NormalizedOAuthProfile {
  provider: OAuthProvider;
  subject: string;
  email: string | null;
  emailVerified: boolean;
  displayName: string;
}

export const SUPPORTED_OAUTH_PROVIDERS: readonly OAuthProvider[] = [
  'google',
  'discord',
  'tiktok',
  'microsoft',
];

export function isOAuthProvider(value: string): value is OAuthProvider {
  return SUPPORTED_OAUTH_PROVIDERS.includes(value as OAuthProvider);
}

export function getAppOrigin(env: WorkerEnv): string {
  const raw = env.APP_URL?.trim();
  if (raw && raw !== 'MY_APP_URL') {
    return raw.replace(/\/+$/, '');
  }
  return 'http://localhost:3000';
}

export function getOAuthRedirectUri(env: WorkerEnv): string {
  return `${getAppOrigin(env)}/auth/callback`;
}

export function getOAuthProviderConfig(
  provider: OAuthProvider,
  env: WorkerEnv,
): OAuthProviderConfig {
  switch (provider) {
    case 'google':
      return {
        provider,
        label: 'Google',
        authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
        tokenUrl: 'https://oauth2.googleapis.com/token',
        userInfoUrl: 'https://openidconnect.googleapis.com/v1/userinfo',
        scopes: ['openid', 'email', 'profile'],
        clientId: env.OAUTH_GOOGLE_CLIENT_ID || undefined,
        clientSecret: env.OAUTH_GOOGLE_CLIENT_SECRET || undefined,
      };
    case 'discord':
      return {
        provider,
        label: 'Discord',
        authorizeUrl: 'https://discord.com/api/oauth2/authorize',
        tokenUrl: 'https://discord.com/api/oauth2/token',
        userInfoUrl: 'https://discord.com/api/users/@me',
        scopes: ['identify', 'email'],
        clientId: env.OAUTH_DISCORD_CLIENT_ID || undefined,
        clientSecret: env.OAUTH_DISCORD_CLIENT_SECRET || undefined,
      };
    case 'tiktok':
      return {
        provider,
        label: 'TikTok',
        authorizeUrl: 'https://www.tiktok.com/v2/auth/authorize/',
        tokenUrl: 'https://open.tiktokapis.com/v2/oauth/token/',
        userInfoUrl: 'https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name',
        scopes: ['user.info.basic'],
        clientId: env.OAUTH_TIKTOK_CLIENT_ID || undefined,
        clientSecret: env.OAUTH_TIKTOK_CLIENT_SECRET || undefined,
        usesClientKeyParam: true,
      };
    case 'microsoft':
      return {
        provider,
        label: 'Microsoft / Xbox',
        authorizeUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
        tokenUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
        userInfoUrl: 'https://graph.microsoft.com/v1.0/me',
        scopes: ['openid', 'email', 'profile', 'User.Read'],
        clientId: env.OAUTH_MICROSOFT_CLIENT_ID || undefined,
        clientSecret: env.OAUTH_MICROSOFT_CLIENT_SECRET || undefined,
      };
  }
}

export function listProviderStatuses(env: WorkerEnv) {
  const redirectUri = getOAuthRedirectUri(env);
  return SUPPORTED_OAUTH_PROVIDERS.map((provider) => {
    const config = getOAuthProviderConfig(provider, env);
    return {
      provider,
      label: config.label,
      configured: Boolean(config.clientId && config.clientSecret),
      redirectUri,
      scopes: config.scopes,
    };
  });
}

export async function generatePkcePair(): Promise<{ verifier: string; challenge: string }> {
  const verifier = generateRandomKeyBase64Url(48);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const challenge = toBase64Url(new Uint8Array(digest));
  return { verifier, challenge };
}

export function buildOAuthAuthorizeUrl(params: {
  config: OAuthProviderConfig;
  redirectUri: string;
  state: string;
  codeChallenge: string;
}): string {
  const { config, redirectUri, state, codeChallenge } = params;
  if (!config.clientId) {
    throw new Error(`${config.label} OAuth client ID is not configured`);
  }

  const url = new URL(config.authorizeUrl);
  if (config.usesClientKeyParam) {
    url.searchParams.set('client_key', config.clientId);
    url.searchParams.set('scope', config.scopes.join(','));
  } else {
    url.searchParams.set('client_id', config.clientId);
    url.searchParams.set('scope', config.scopes.join(' '));
  }
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('state', state);
  url.searchParams.set('code_challenge', codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  return url.toString();
}

export async function exchangeOAuthCodeForProfile(params: {
  config: OAuthProviderConfig;
  code: string;
  codeVerifier: string;
  redirectUri: string;
}): Promise<NormalizedOAuthProfile> {
  const { config, code, codeVerifier, redirectUri } = params;
  if (!config.clientId || !config.clientSecret) {
    throw new Error(`${config.label} OAuth credentials are not configured`);
  }

  const form = new URLSearchParams();
  form.set('grant_type', 'authorization_code');
  form.set('code', code);
  form.set('redirect_uri', redirectUri);
  form.set('code_verifier', codeVerifier);
  if (config.usesClientKeyParam) {
    form.set('client_key', config.clientId);
    form.set('client_secret', config.clientSecret);
  } else {
    form.set('client_id', config.clientId);
    form.set('client_secret', config.clientSecret);
  }

  const tokenRes = await fetch(config.tokenUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: form.toString(),
  });

  const tokenText = await tokenRes.text();
  if (!tokenRes.ok) {
    throw new Error(`OAuth token exchange failed (${tokenRes.status})`);
  }

  let tokenJson: Record<string, unknown>;
  try {
    tokenJson = JSON.parse(tokenText) as Record<string, unknown>;
  } catch {
    throw new Error('OAuth provider returned non-JSON token response');
  }

  const accessToken =
    typeof tokenJson.access_token === 'string' ? tokenJson.access_token : null;
  if (!accessToken) {
    throw new Error('OAuth provider did not return an access_token');
  }

  const userRes = await fetch(config.userInfoUrl, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    },
  });

  if (!userRes.ok) {
    throw new Error(`OAuth profile request failed (${userRes.status})`);
  }

  const userJson = (await userRes.json()) as Record<string, unknown>;
  return normalizeProviderProfile(config.provider, userJson);
}

function normalizeProviderProfile(
  provider: OAuthProvider,
  raw: Record<string, unknown>,
): NormalizedOAuthProfile {
  if (provider === 'google') {
    const sub = typeof raw.sub === 'string' ? raw.sub : '';
    const email = typeof raw.email === 'string' ? raw.email.toLowerCase() : null;
    if (!sub) throw new Error('Google profile missing subject');
    return {
      provider,
      subject: sub,
      email,
      emailVerified: raw.email_verified === true,
      displayName: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : (email ?? 'Google User'),
    };
  }

  if (provider === 'discord') {
    const id = typeof raw.id === 'string' ? raw.id : '';
    const email = typeof raw.email === 'string' ? raw.email.toLowerCase() : null;
    if (!id) throw new Error('Discord profile missing id');
    return {
      provider,
      subject: id,
      email,
      emailVerified: raw.verified === true,
      displayName: typeof raw.username === 'string' && raw.username.trim() ? raw.username.trim() : `discord_${id}`,
    };
  }

  if (provider === 'tiktok') {
    const data = (raw.data as Record<string, unknown> | undefined) ?? raw;
    const user = (data.user as Record<string, unknown> | undefined) ?? data;
    const openId = typeof user.open_id === 'string' ? user.open_id : '';
    if (!openId) throw new Error('TikTok profile missing open_id');
    return {
      provider,
      subject: openId,
      email: null,
      emailVerified: false,
      displayName:
        typeof user.display_name === 'string' && user.display_name.trim()
          ? user.display_name.trim()
          : `tiktok_${openId.slice(0, 8)}`,
    };
  }

  // Microsoft / Xbox identity
  const id = typeof raw.id === 'string' ? raw.id : '';
  const emailRaw =
    typeof raw.mail === 'string'
      ? raw.mail
      : typeof raw.userPrincipalName === 'string'
        ? raw.userPrincipalName
        : null;
  if (!id) throw new Error('Microsoft profile missing id');
  return {
    provider,
    subject: id,
    email: emailRaw ? emailRaw.toLowerCase() : null,
    emailVerified: Boolean(emailRaw),
    displayName:
      typeof raw.displayName === 'string' && raw.displayName.trim()
        ? raw.displayName.trim()
        : (emailRaw ?? `xbox_${id.slice(0, 8)}`),
  };
}

/**
 * Returns minimal popup HTML that sends ONLY a status flag (never tokens)
 * back to the exact same origin opener window and closes itself.
 */
export function buildOAuthCallbackHtml(success: boolean, message: string): string {
  const safeMessage = message
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
  const eventType = success ? 'OAUTH_AUTH_SUCCESS' : 'OAUTH_AUTH_ERROR';

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Authentication ${success ? 'Complete' : 'Failed'}</title>
  </head>
  <body style="font-family: system-ui, sans-serif; background:#020617; color:#e2e8f0; display:flex; align-items:center; justify-content:center; min-height:100vh; margin:0;">
    <div style="text-align:center; padding:24px; max-width:360px;">
      <p style="font-size:15px; font-weight:600;">${safeMessage}</p>
      <p style="font-size:12px; color:#94a3b8;">You can close this window.</p>
    </div>
    <script>
      if (window.opener) {
        window.opener.postMessage({ type: '${eventType}' }, window.location.origin);
        window.close();
      } else {
        window.location.href = '/';
      }
    </script>
  </body>
</html>`;
}
