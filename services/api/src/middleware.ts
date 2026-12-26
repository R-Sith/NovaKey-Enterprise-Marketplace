/**
 * HTTP security middleware helpers: security headers, strict CORS allowlist,
 * Origin/CSRF verification for cookie-authenticated mutations, and JSON reading.
 */

import { badRequest, forbidden } from './errors';
import type { WorkerEnv } from './types';

const DEFAULT_ALLOWED_ORIGINS = [
  'http://localhost:3000',
  'https://store.example.com',
  'https://admin.example.com',
  'https://security.example.com',
];

export function getAllowedOrigins(env: WorkerEnv): string[] {
  if (!env.ALLOWED_ORIGINS) {
    return DEFAULT_ALLOWED_ORIGINS;
  }
  return env.ALLOWED_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0 && origin !== '*');
}

export function buildSecurityHeaders(request: Request, env: WorkerEnv, requestId: string): Headers {
  const headers = new Headers();
  headers.set('X-Request-Id', requestId);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  headers.set(
    'Content-Security-Policy',
    "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
  );
  headers.set('Cache-Control', 'no-store');

  const origin = request.headers.get('Origin');
  const allowedOrigins = getAllowedOrigins(env);
  if (origin && allowedOrigins.includes(origin)) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Allow-Credentials', 'true');
    headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    headers.set(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-Requested-With, X-CSRF-Token',
    );
    headers.set('Access-Control-Max-Age', '600');
    headers.set('Vary', 'Origin');
  }

  return headers;
}

/**
 * Blocks cross-site state-changing requests when cookies are present
 * without a matching Origin or explicit custom request header.
 */
export function verifyMutationOrigin(request: Request, env: WorkerEnv): void {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return;
  }

  const hasCookie = Boolean(request.headers.get('Cookie'));
  if (!hasCookie) {
    return;
  }

  const origin = request.headers.get('Origin');
  const requestedWith = request.headers.get('X-Requested-With');
  const allowedOrigins = getAllowedOrigins(env);

  if (origin) {
    const requestUrl = new URL(request.url);
    const sameOrigin = origin === requestUrl.origin;
    if (!sameOrigin && !allowedOrigins.includes(origin)) {
      throw forbidden('Cross-origin mutation rejected');
    }
    return;
  }

  if (!requestedWith) {
    throw forbidden('Missing CSRF protection header');
  }
}

export async function readJsonBody(request: Request, maxBytes = 256 * 1024): Promise<unknown> {
  const contentLength = request.headers.get('Content-Length');
  if (contentLength && Number.parseInt(contentLength, 10) > maxBytes) {
    throw badRequest(`Request payload exceeds ${maxBytes} bytes limit`);
  }

  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > maxBytes) {
    throw badRequest(`Request payload exceeds ${maxBytes} bytes limit`);
  }

  if (!text.trim()) {
    throw badRequest('Request body must not be empty');
  }

  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw badRequest('Malformed JSON payload');
  }
}

export function getClientIp(request: Request): string {
  const cfIp = request.headers.get('CF-Connecting-IP');
  if (cfIp) return cfIp.trim();
  const forwarded = request.headers.get('X-Forwarded-For');
  if (forwarded) return forwarded.split(',')[0].trim();
  return '0.0.0.0';
}

export function jsonResponse(
  payload: unknown,
  status: number,
  baseHeaders: Headers,
): Response {
  const headers = new Headers(baseHeaders);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  return new Response(JSON.stringify(payload), { status, headers });
}
