/**
 * Cookie helpers and device fingerprinting for iframe-compatible sessions & OAuth state.
 * Uses HttpOnly; Secure; SameSite=None (WITHOUT Partitioned so popup OAuth callbacks
 * and embedded preview iframes share the same cookie jar).
 */

export const OAUTH_NONCE_COOKIE = 'oauth_state_nonce';
export const DEFAULT_SESSION_COOKIE = 'nk_session';

export function parseCookies(cookieHeader: string | null): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx <= 0) continue;
    const key = pair.slice(0, idx).trim();
    const rawValue = pair.slice(idx + 1).trim();
    try {
      result[key] = decodeURIComponent(rawValue);
    } catch {
      result[key] = rawValue;
    }
  }
  return result;
}

export function buildCookieHeader(
  name: string,
  value: string,
  options: {
    maxAgeSeconds: number;
    path?: string;
    httpOnly?: boolean;
    secure?: boolean;
    sameSite?: 'None' | 'Lax' | 'Strict';
  },
): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${options.path ?? '/'}`,
    `Max-Age=${Math.max(0, Math.floor(options.maxAgeSeconds))}`,
  ];
  if (options.httpOnly !== false) parts.push('HttpOnly');
  if (options.secure !== false) parts.push('Secure');
  parts.push(`SameSite=${options.sameSite ?? 'None'}`);
  return parts.join('; ');
}

export function buildSessionCookie(
  cookieName: string,
  sessionToken: string,
  maxAgeSeconds = 7 * 24 * 3600,
): string {
  return buildCookieHeader(cookieName, sessionToken, {
    maxAgeSeconds,
    path: '/',
    httpOnly: true,
    secure: true,
    sameSite: 'None',
  });
}

export function clearSessionCookie(cookieName: string): string {
  return buildCookieHeader(cookieName, '', {
    maxAgeSeconds: 0,
    path: '/',
    httpOnly: true,
    secure: true,
    sameSite: 'None',
  });
}

export function buildOAuthNonceCookie(nonce: string, maxAgeSeconds = 600): string {
  return buildCookieHeader(OAUTH_NONCE_COOKIE, nonce, {
    maxAgeSeconds,
    path: '/auth/callback',
    httpOnly: true,
    secure: true,
    sameSite: 'None',
  });
}

export function clearOAuthNonceCookie(): string {
  return buildCookieHeader(OAUTH_NONCE_COOKIE, '', {
    maxAgeSeconds: 0,
    path: '/auth/callback',
    httpOnly: true,
    secure: true,
    sameSite: 'None',
  });
}

export function extractBearerOrCookieToken(
  request: Request,
  cookieName: string,
): { token: string | null; viaCookie: boolean } {
  const authHeader = request.headers.get('Authorization');
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token.length > 0) {
      return { token, viaCookie: false };
    }
  }
  const cookies = parseCookies(request.headers.get('Cookie'));
  const cookieToken = cookies[cookieName];
  if (cookieToken) {
    return { token: cookieToken, viaCookie: true };
  }
  return { token: null, viaCookie: false };
}

export interface DeviceInfo {
  deviceLabel: string;
  browser: string;
  os: string;
}

export function parseUserAgent(userAgent: string | null): DeviceInfo {
  const ua = userAgent ?? '';
  let os = 'Unknown OS';
  if (/Windows NT/i.test(ua)) os = 'Windows';
  else if (/Mac OS X/i.test(ua)) os = 'macOS';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iOS/i.test(ua)) os = 'iOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = 'Unknown Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';

  const deviceKind = /Mobile|iPhone|Android/i.test(ua) ? 'Mobile' : 'Desktop';
  return {
    deviceLabel: `${browser} on ${os} (${deviceKind})`,
    browser,
    os,
  };
}
