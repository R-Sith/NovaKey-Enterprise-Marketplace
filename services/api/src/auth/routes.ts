/**
 * Centralized Stage 3 Auth, OAuth 2.0/OIDC (PKCE S256), Email Verification,
 * Password Recovery, TOTP 2FA, WebAuthn Passkeys, and Session Management routes.
 */

import {
  constantTimeEqual,
  decryptDigitalCode,
  encryptDigitalCode,
  generateId,
  generateRandomKeyBase64Url,
  maskIpAddress,
  sha256Hex,
} from '../crypto';
import type { MarketplaceRepository } from '../db/repository';
import {
  AppError,
  badRequest,
  conflict,
  forbidden,
  notFound,
  unauthorized,
  validationError,
} from '../errors';
import { getClientIp, jsonResponse, readJsonBody } from '../middleware';
import type { RateLimiter } from '../rateLimit';
import { requireAuth, resolvePermissions } from '../rbac';
import type { AuthContext, WorkerEnv } from '../types';
import { isPlainObject } from '../validation';
import {
  buildOAuthNonceCookie,
  buildSessionCookie,
  clearOAuthNonceCookie,
  clearSessionCookie,
  DEFAULT_SESSION_COOKIE,
  extractBearerOrCookieToken,
  OAUTH_NONCE_COOKIE,
  parseCookies,
  parseUserAgent,
} from './cookies';
import {
  buildOAuthAuthorizeUrl,
  buildOAuthCallbackHtml,
  exchangeOAuthCodeForProfile,
  generatePkcePair,
  getAppOrigin,
  getOAuthProviderConfig,
  getOAuthRedirectUri,
  isOAuthProvider,
  listProviderStatuses,
} from './oauth';
import { defaultPasswordHasher, validatePasswordStrength } from './password';
import type { AuthRepository } from './store';
import { buildOtpAuthUri, generateTotpSecret, verifyTotpCode } from './totp';
import { toSafeUserDTO } from './types';

export interface AuthTokenDispatch {
  type: 'email_verify' | 'password_reset';
  email: string;
  rawToken: string;
}

export interface AuthServiceOptions {
  authRepo: AuthRepository;
  auditRepo: MarketplaceRepository;
  env: WorkerEnv;
  rateLimiter: RateLimiter;
  getVaultKey: () => string;
  onTokenDispatch?: (dispatch: AuthTokenDispatch) => void | Promise<void>;
  oauthExchangeOverride?: typeof exchangeOAuthCodeForProfile;
}

const SESSION_TTL_SECONDS = 7 * 24 * 3600;
const MAX_FAILED_LOGINS = 5;
const LOCKOUT_MINUTES = 15;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_PATTERN = /^[a-zA-Z0-9_.-]{3,32}$/;

export function createAuthService(options: AuthServiceOptions) {
  const { authRepo, auditRepo, env, rateLimiter, getVaultKey } = options;
  const cookieName = env.ACCESS_COOKIE_NAME?.trim() || DEFAULT_SESSION_COOKIE;
  const exchangeFn = options.oauthExchangeOverride ?? exchangeOAuthCodeForProfile;

  async function resolveSessionAuth(request: Request): Promise<AuthContext | null> {
    const { token } = extractBearerOrCookieToken(request, cookieName);
    if (!token) return null;

    const tokenHash = await sha256Hex(token);
    const session = await authRepo.getSessionByTokenHash(tokenHash);
    if (!session || session.revokedAt !== null) return null;
    if (Date.parse(session.expiresAt) <= Date.now()) return null;

    const user = await authRepo.getUserById(session.userId);
    if (!user || user.status !== 'ACTIVE') return null;

    const roles = await authRepo.getUserRoles(user.id);
    return {
      userId: user.id,
      email: user.email,
      roles,
      permissions: resolvePermissions(roles),
      audience: session.audience,
      sessionId: session.id,
      mfaVerified: session.mfaVerified,
      stepUpUntil: session.stepUpUntil,
    };
  }

  async function createNewSession(params: {
    userId: string;
    request: Request;
    audience: 'STORE' | 'ADMIN' | 'SECURITY';
    mfaVerified: boolean;
  }) {
    const rawToken = generateRandomKeyBase64Url(32);
    const tokenHash = await sha256Hex(rawToken);
    const clientIp = getClientIp(params.request);
    const ipMasked = maskIpAddress(clientIp);
    const ipHash = await sha256Hex(clientIp);
    const userAgent = params.request.headers.get('User-Agent');
    const device = parseUserAgent(userAgent);
    const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString();

    const session = await authRepo.createSession({
      userId: params.userId,
      tokenHash,
      audience: params.audience,
      deviceLabel: device.deviceLabel,
      ipHash,
      approxLocation: params.request.headers.get('CF-IPCountry') ?? null,
      mfaVerified: params.mfaVerified,
      stepUpUntil: null,
      expiresAt,
    });

    await authRepo.appendAuthEvent({
      userId: params.userId,
      eventType: 'SESSION_CREATE',
      ipMasked,
      approxLocation: session.approxLocation,
      userAgent,
      metadata: { sessionId: session.id, audience: params.audience },
    });

    return { rawToken, session, device, ipMasked, userAgent };
  }

  function verifyCookieOriginStrict(request: Request): void {
    const { viaCookie } = extractBearerOrCookieToken(request, cookieName);
    if (!viaCookie) return;
    const origin = request.headers.get('Origin');
    if (!origin) return;
    const appOrigin = getAppOrigin(env);
    const requestOrigin = new URL(request.url).origin;
    const allowed = (env.ALLOWED_ORIGINS ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (origin !== appOrigin && origin !== requestOrigin && !allowed.includes(origin)) {
      throw forbidden('Cross-origin session mutation blocked');
    }
  }

  function htmlResponse(html: string, status: number, extraHeaders?: Headers): Response {
    const headers = new Headers(extraHeaders);
    headers.set('Content-Type', 'text/html; charset=utf-8');
    headers.set('Cache-Control', 'no-store');
    headers.set('X-Content-Type-Options', 'nosniff');
    return new Response(html, { status, headers });
  }

  /**
   * Handles `/api/v1/auth/*`, `/auth/callback`, and `/auth/callback/`.
   * Returns `null` if the path does not belong to auth routes.
   */
  async function handleAuthRoute(
    request: Request,
    pathname: string,
    headers: Headers,
    requestId: string,
  ): Promise<Response | null> {
    const method = request.method.toUpperCase();
    const url = new URL(request.url);
    const clientIp = getClientIp(request);

    // ─── OAuth Callback (Registered for BOTH /auth/callback and /auth/callback/) ──
    if (method === 'GET' && (pathname === '/auth/callback' || pathname === '/auth/callback/')) {
      const clearNonce = clearOAuthNonceCookie();
      const cbHeaders = new Headers();
      cbHeaders.append('Set-Cookie', clearNonce);

      const errorParam = url.searchParams.get('error');
      if (errorParam) {
        return htmlResponse(
          buildOAuthCallbackHtml(false, 'Authorization was cancelled or denied by the provider.'),
          400,
          cbHeaders,
        );
      }

      const code = url.searchParams.get('code')?.trim() ?? '';
      const state = url.searchParams.get('state')?.trim() ?? '';
      if (!code || !state) {
        return htmlResponse(
          buildOAuthCallbackHtml(false, 'Missing OAuth authorization code or state parameter.'),
          400,
          cbHeaders,
        );
      }

      const storedState = await authRepo.consumeOAuthState(state);
      if (!storedState || Date.parse(storedState.expiresAt) <= Date.now()) {
        return htmlResponse(
          buildOAuthCallbackHtml(false, 'OAuth session expired or invalid. Please try again.'),
          400,
          cbHeaders,
        );
      }

      // Constant-time browser-bound CSRF nonce verification
      const cookies = parseCookies(request.headers.get('Cookie'));
      const nonceCookie = cookies[OAUTH_NONCE_COOKIE] ?? '';
      if (!nonceCookie) {
        return htmlResponse(
          buildOAuthCallbackHtml(false, 'Missing CSRF verification cookie. Allow cookies and retry.'),
          400,
          cbHeaders,
        );
      }
      const nonceHash = await sha256Hex(nonceCookie);
      if (!constantTimeEqual(nonceHash, storedState.nonceHash)) {
        return htmlResponse(
          buildOAuthCallbackHtml(false, 'CSRF verification failed. Please restart sign-in.'),
          400,
          cbHeaders,
        );
      }

      try {
        const providerConfig = getOAuthProviderConfig(storedState.provider, env);
        const redirectUri = getOAuthRedirectUri(env);
        const profile = await exchangeFn({
          config: providerConfig,
          code,
          codeVerifier: storedState.codeVerifier,
          redirectUri,
        });

        const ipMasked = maskIpAddress(clientIp);
        const userAgent = request.headers.get('User-Agent');

        if (storedState.mode === 'link' && storedState.linkUserId) {
          const existingOwner = await authRepo.getOAuthIdentity(
            profile.provider,
            profile.subject,
          );
          if (existingOwner && existingOwner.userId !== storedState.linkUserId) {
            return htmlResponse(
              buildOAuthCallbackHtml(false, 'This external account is already linked to another user.'),
              409,
              cbHeaders,
            );
          }
          if (!existingOwner) {
            await authRepo.createOAuthIdentity({
              userId: storedState.linkUserId,
              provider: profile.provider,
              providerSubject: profile.subject,
              providerEmail: profile.email,
            });
            await authRepo.appendAuthEvent({
              userId: storedState.linkUserId,
              eventType: 'OAUTH_LINK',
              ipMasked,
              userAgent,
              metadata: { provider: profile.provider },
            });
          }
          return htmlResponse(
            buildOAuthCallbackHtml(true, `${providerConfig.label} account linked successfully.`),
            200,
            cbHeaders,
          );
        }

        // Login mode: locate by identity, else match verified email, else create user
        const existingIdentity = await authRepo.getOAuthIdentity(
          profile.provider,
          profile.subject,
        );
        let user = existingIdentity
          ? await authRepo.getUserById(existingIdentity.userId)
          : null;

        if (!user && profile.email && profile.emailVerified) {
          user = await authRepo.getUserByEmail(profile.email);
          if (user) {
            await authRepo.createOAuthIdentity({
              userId: user.id,
              provider: profile.provider,
              providerSubject: profile.subject,
              providerEmail: profile.email,
            });
            await authRepo.appendAuthEvent({
              userId: user.id,
              eventType: 'OAUTH_LINK',
              ipMasked,
              userAgent,
              metadata: { provider: profile.provider, via: 'verified_email_match' },
            });
          }
        }

        if (!user) {
          const baseUsername = profile.displayName
            .toLowerCase()
            .replace(/[^a-z0-9_.-]+/g, '_')
            .slice(0, 20) || 'user';
          const username = `${baseUsername}_${generateId().slice(0, 6)}`;
          const fallbackEmail =
            profile.email ?? `${profile.provider}_${profile.subject.slice(0, 12)}@users.novakey.local`;

          user = await authRepo.createUser({
            username,
            email: fallbackEmail,
            passwordHash: null,
            emailVerifiedAt: profile.emailVerified ? new Date().toISOString() : null,
            role: 'CUSTOMER',
          });
          await authRepo.createOAuthIdentity({
            userId: user.id,
            provider: profile.provider,
            providerSubject: profile.subject,
            providerEmail: profile.email,
          });
        }

        if (user.status !== 'ACTIVE') {
          return htmlResponse(
            buildOAuthCallbackHtml(false, 'This account is currently restricted. Contact support.'),
            403,
            cbHeaders,
          );
        }

        const { rawToken, device } = await createNewSession({
          userId: user.id,
          request,
          audience: 'STORE',
          mfaVerified: !user.mfaEnabled,
        });

        await authRepo.updateUserLoginSuccess(user.id, {
          ipMasked,
          deviceLabel: device.deviceLabel,
          browser: device.browser,
          os: device.os,
        });
        await authRepo.appendAuthEvent({
          userId: user.id,
          eventType: 'LOGIN_OK',
          ipMasked,
          userAgent,
          metadata: { provider: profile.provider },
        });

        cbHeaders.append('Set-Cookie', buildSessionCookie(cookieName, rawToken, SESSION_TTL_SECONDS));
        return htmlResponse(
          buildOAuthCallbackHtml(true, `Signed in with ${providerConfig.label}.`),
          200,
          cbHeaders,
        );
      } catch (err) {
        console.error(`[Auth][${requestId}] OAuth callback failed:`, err);
        return htmlResponse(
          buildOAuthCallbackHtml(false, 'Unable to complete authentication with provider.'),
          500,
          cbHeaders,
        );
      }
    }

    if (!pathname.startsWith('/api/v1/auth')) {
      return null;
    }

    // ─── GET /api/v1/auth/providers ────────────────────────────────────────
    if (method === 'GET' && pathname === '/api/v1/auth/providers') {
      return jsonResponse({ providers: listProviderStatuses(env) }, 200, headers);
    }

    // ─── GET /api/v1/auth/oauth/:provider/url ──────────────────────────────
    const oauthUrlMatch = pathname.match(/^\/api\/v1\/auth\/oauth\/([a-z]+)\/url$/);
    if (method === 'GET' && oauthUrlMatch) {
      const rawProvider = oauthUrlMatch[1];
      if (!isOAuthProvider(rawProvider)) {
        throw badRequest(`Unsupported OAuth provider: ${rawProvider}`);
      }
      const config = getOAuthProviderConfig(rawProvider, env);
      if (!config.clientId || !config.clientSecret) {
        throw new AppError(
          400,
          'BAD_REQUEST',
          `${config.label} OAuth is not configured yet. Add its client ID and secret in Settings > Secrets.`,
        );
      }

      const mode = url.searchParams.get('mode') === 'link' ? 'link' : 'login';
      let linkUserId: string | null = null;
      if (mode === 'link') {
        const auth = requireAuth(await resolveSessionAuth(request));
        linkUserId = auth.userId;
      }

      const state = generateRandomKeyBase64Url(24);
      const nonce = generateRandomKeyBase64Url(24);
      const nonceHash = await sha256Hex(nonce);
      const pkce = await generatePkcePair();
      const now = new Date();
      const expiresAt = new Date(now.getTime() + 600_000).toISOString();

      await authRepo.saveOAuthState({
        state,
        provider: rawProvider,
        mode,
        nonceHash,
        codeVerifier: pkce.verifier,
        linkUserId,
        expiresAt,
        createdAt: now.toISOString(),
      });

      const redirectUri = getOAuthRedirectUri(env);
      const authorizeUrl = buildOAuthAuthorizeUrl({
        config,
        redirectUri,
        state,
        codeChallenge: pkce.challenge,
      });

      const resHeaders = new Headers(headers);
      resHeaders.append('Set-Cookie', buildOAuthNonceCookie(nonce, 600));
      return jsonResponse({ url: authorizeUrl, redirectUri, provider: rawProvider }, 200, resHeaders);
    }

    // ─── POST /api/v1/auth/register ────────────────────────────────────────
    if (method === 'POST' && pathname === '/api/v1/auth/register') {
      await rateLimiter.enforce(`auth:register:${clientIp}`, 15, 60, env.RATE_LIMIT_KV);
      const body = await readJsonBody(request);
      if (!isPlainObject(body)) {
        throw validationError('Invalid registration payload', { body: 'Expected JSON object' });
      }

      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      const username = typeof body.username === 'string' ? body.username.trim() : '';
      const password = typeof body.password === 'string' ? body.password : '';

      const fields: Record<string, string> = {};
      if (!EMAIL_PATTERN.test(email) || email.length > 160) {
        fields.email = 'Valid email address is required';
      }
      if (!USERNAME_PATTERN.test(username)) {
        fields.username = 'Username must be 3-32 chars (letters, numbers, _, ., -)';
      }
      const pwError = validatePasswordStrength(password);
      if (pwError) fields.password = pwError;

      if (Object.keys(fields).length > 0) {
        throw validationError('Registration validation failed', fields);
      }

      const passwordHash = await defaultPasswordHasher.hash(password);
      const user = await authRepo.createUser({
        username,
        email,
        passwordHash,
        role: 'CUSTOMER',
      });

      const rawVerifyToken = generateRandomKeyBase64Url(32);
      await authRepo.createEmailVerificationToken(
        user.id,
        await sha256Hex(rawVerifyToken),
        new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
      );
      if (options.onTokenDispatch) {
        await options.onTokenDispatch({ type: 'email_verify', email: user.email, rawToken: rawVerifyToken });
      }

      const { rawToken, device, ipMasked, userAgent } = await createNewSession({
        userId: user.id,
        request,
        audience: 'STORE',
        mfaVerified: false,
      });

      await authRepo.updateUserLoginSuccess(user.id, {
        ipMasked,
        deviceLabel: device.deviceLabel,
        browser: device.browser,
        os: device.os,
      });
      await authRepo.appendAuthEvent({
        userId: user.id,
        eventType: 'LOGIN_OK',
        ipMasked,
        userAgent,
        metadata: { via: 'register' },
      });

      const roles = await authRepo.getUserRoles(user.id);
      const resHeaders = new Headers(headers);
      resHeaders.append('Set-Cookie', buildSessionCookie(cookieName, rawToken, SESSION_TTL_SECONDS));

      return jsonResponse(
        {
          user: toSafeUserDTO(user, roles, []),
          emailVerificationSent: true,
        },
        201,
        resHeaders,
      );
    }

    // ─── POST /api/v1/auth/login ───────────────────────────────────────────
    if (method === 'POST' && pathname === '/api/v1/auth/login') {
      await rateLimiter.enforce(`auth:login:${clientIp}`, 20, 60, env.RATE_LIMIT_KV);
      const body = await readJsonBody(request);
      if (!isPlainObject(body)) {
        throw validationError('Invalid login payload', { body: 'Expected JSON object' });
      }

      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      const password = typeof body.password === 'string' ? body.password : '';
      if (!email || !password) {
        throw validationError('Email and password are required', {
          email: !email ? 'Email is required' : '',
          password: !password ? 'Password is required' : '',
        });
      }

      const ipMasked = maskIpAddress(clientIp);
      const userAgent = request.headers.get('User-Agent');
      const user = await authRepo.getUserByEmail(email);

      if (!user || !user.passwordHash) {
        await authRepo.appendAuthEvent({
          userId: user?.id ?? null,
          eventType: 'LOGIN_FAIL',
          ipMasked,
          userAgent,
          metadata: { reason: 'invalid_credentials' },
        });
        throw unauthorized('Invalid email or password');
      }

      if (user.status !== 'ACTIVE') {
        throw forbidden('Account is suspended or banned');
      }

      if (user.lockedUntil && Date.parse(user.lockedUntil) > Date.now()) {
        await authRepo.appendAuthEvent({
          userId: user.id,
          eventType: 'LOGIN_FAIL',
          ipMasked,
          userAgent,
          metadata: { reason: 'account_locked' },
        });
        throw new AppError(
          429,
          'RATE_LIMITED',
          'Account temporarily locked due to repeated failed login attempts. Try again later.',
          { retryAfterSeconds: Math.ceil((Date.parse(user.lockedUntil) - Date.now()) / 1000) },
        );
      }

      const valid = await defaultPasswordHasher.verify(password, user.passwordHash);
      if (!valid) {
        const nextAttempts = user.failedLoginAttempts + 1;
        const lockedUntil =
          nextAttempts >= MAX_FAILED_LOGINS
            ? new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000).toISOString()
            : null;
        await authRepo.updateUserLoginFailure(user.id, nextAttempts, lockedUntil);
        await authRepo.appendAuthEvent({
          userId: user.id,
          eventType: 'LOGIN_FAIL',
          ipMasked,
          userAgent,
          metadata: { reason: 'wrong_password', attempts: nextAttempts },
        });
        throw unauthorized('Invalid email or password');
      }

      const device = parseUserAgent(userAgent);
      if (user.lastLoginDevice && user.lastLoginDevice !== device.deviceLabel) {
        await authRepo.appendAuthEvent({
          userId: user.id,
          eventType: 'NEW_DEVICE',
          ipMasked,
          userAgent,
          metadata: { previousDevice: user.lastLoginDevice, newDevice: device.deviceLabel },
        });
      }

      const { rawToken } = await createNewSession({
        userId: user.id,
        request,
        audience: 'STORE',
        mfaVerified: !user.mfaEnabled,
      });

      await authRepo.updateUserLoginSuccess(user.id, {
        ipMasked,
        deviceLabel: device.deviceLabel,
        browser: device.browser,
        os: device.os,
      });
      await authRepo.appendAuthEvent({
        userId: user.id,
        eventType: 'LOGIN_OK',
        ipMasked,
        userAgent,
        metadata: { via: 'password' },
      });

      const roles = await authRepo.getUserRoles(user.id);
      const identities = await authRepo.listOAuthIdentities(user.id);
      const resHeaders = new Headers(headers);
      resHeaders.append('Set-Cookie', buildSessionCookie(cookieName, rawToken, SESSION_TTL_SECONDS));

      return jsonResponse(
        {
          user: toSafeUserDTO({ ...user, lastLoginDevice: device.deviceLabel }, roles, identities),
          mfaRequired: user.mfaEnabled,
        },
        200,
        resHeaders,
      );
    }

    // ─── POST /api/v1/auth/logout ──────────────────────────────────────────
    if (method === 'POST' && pathname === '/api/v1/auth/logout') {
      verifyCookieOriginStrict(request);
      const auth = await resolveSessionAuth(request);
      if (auth) {
        await authRepo.revokeSession(auth.sessionId, auth.userId);
        await authRepo.appendAuthEvent({
          userId: auth.userId,
          eventType: 'SESSION_REVOKE',
          ipMasked: maskIpAddress(clientIp),
          userAgent: request.headers.get('User-Agent'),
          metadata: { sessionId: auth.sessionId, reason: 'logout' },
        });
      }
      const resHeaders = new Headers(headers);
      resHeaders.append('Set-Cookie', clearSessionCookie(cookieName));
      return jsonResponse({ loggedOut: true }, 200, resHeaders);
    }

    // ─── GET /api/v1/auth/status (Clean Session Probe) ──────────────────────
    if (method === 'GET' && pathname === '/api/v1/auth/status') {
      const auth = await resolveSessionAuth(request);
      if (!auth) {
        return jsonResponse({ authenticated: false, user: null, session: null }, 200, headers);
      }
      const user = await authRepo.getUserById(auth.userId);
      if (!user) {
        return jsonResponse({ authenticated: false, user: null, session: null }, 200, headers);
      }
      const identities = await authRepo.listOAuthIdentities(user.id);
      return jsonResponse(
        {
          authenticated: true,
          user: toSafeUserDTO(user, auth.roles, identities),
          session: {
            id: auth.sessionId,
            mfaVerified: auth.mfaVerified,
            stepUpActive: Boolean(auth.stepUpUntil && Date.parse(auth.stepUpUntil) > Date.now()),
          },
        },
        200,
        headers,
      );
    }

    // ─── GET /api/v1/auth/me ───────────────────────────────────────────────
    if (method === 'GET' && pathname === '/api/v1/auth/me') {
      const auth = requireAuth(await resolveSessionAuth(request));
      const user = await authRepo.getUserById(auth.userId);
      if (!user) throw unauthorized();
      const identities = await authRepo.listOAuthIdentities(user.id);
      return jsonResponse(
        {
          user: toSafeUserDTO(user, auth.roles, identities),
          session: {
            id: auth.sessionId,
            mfaVerified: auth.mfaVerified,
            stepUpActive: Boolean(auth.stepUpUntil && Date.parse(auth.stepUpUntil) > Date.now()),
          },
        },
        200,
        headers,
      );
    }

    // ─── POST /api/v1/auth/verify-email ────────────────────────────────────
    if (method === 'POST' && pathname === '/api/v1/auth/verify-email') {
      const body = await readJsonBody(request);
      if (!isPlainObject(body) || typeof body.token !== 'string' || body.token.length < 16) {
        throw validationError('Verification token is required', { token: 'Invalid token' });
      }
      const consumed = await authRepo.consumeEmailVerificationToken(await sha256Hex(body.token.trim()));
      if (!consumed) {
        throw badRequest('Verification token is invalid or expired');
      }
      await authRepo.setUserEmailVerified(consumed.userId, new Date().toISOString());
      return jsonResponse({ verified: true }, 200, headers);
    }

    // ─── POST /api/v1/auth/password/forgot ─────────────────────────────────
    if (method === 'POST' && pathname === '/api/v1/auth/password/forgot') {
      await rateLimiter.enforce(`auth:forgot:${clientIp}`, 10, 60, env.RATE_LIMIT_KV);
      const body = await readJsonBody(request);
      if (!isPlainObject(body) || typeof body.email !== 'string') {
        throw validationError('Email address is required', { email: 'Valid email is required' });
      }
      const email = body.email.trim().toLowerCase();
      const user = await authRepo.getUserByEmail(email);
      if (user && user.status === 'ACTIVE') {
        const rawResetToken = generateRandomKeyBase64Url(32);
        await authRepo.createPasswordResetToken(
          user.id,
          await sha256Hex(rawResetToken),
          new Date(Date.now() + 3600 * 1000).toISOString(),
        );
        if (options.onTokenDispatch) {
          await options.onTokenDispatch({ type: 'password_reset', email: user.email, rawToken: rawResetToken });
        }
        await authRepo.appendAuthEvent({
          userId: user.id,
          eventType: 'PASSWORD_RESET',
          ipMasked: maskIpAddress(clientIp),
          userAgent: request.headers.get('User-Agent'),
          metadata: { stage: 'requested' },
        });
      }
      // Generic response prevents email enumeration
      return jsonResponse(
        { message: 'If an account exists for that email, a password reset link has been queued.' },
        200,
        headers,
      );
    }

    // ─── POST /api/v1/auth/password/reset ──────────────────────────────────
    if (method === 'POST' && pathname === '/api/v1/auth/password/reset') {
      const body = await readJsonBody(request);
      if (!isPlainObject(body) || typeof body.token !== 'string' || typeof body.newPassword !== 'string') {
        throw validationError('Token and newPassword are required', {
          token: 'Reset token required',
          newPassword: 'New password required',
        });
      }
      const pwError = validatePasswordStrength(body.newPassword);
      if (pwError) throw validationError(pwError, { newPassword: pwError });

      const consumed = await authRepo.consumePasswordResetToken(await sha256Hex(body.token.trim()));
      if (!consumed) {
        throw badRequest('Password reset token is invalid or expired');
      }

      const newHash = await defaultPasswordHasher.hash(body.newPassword);
      await authRepo.setUserPasswordHash(consumed.userId, newHash);
      const revokedCount = await authRepo.revokeAllUserSessions(consumed.userId, 'password_reset');

      await authRepo.appendAuthEvent({
        userId: consumed.userId,
        eventType: 'PASSWORD_RESET',
        ipMasked: maskIpAddress(clientIp),
        userAgent: request.headers.get('User-Agent'),
        metadata: { stage: 'completed', revokedSessions: revokedCount },
      });

      return jsonResponse({ reset: true, revokedSessions: revokedCount }, 200, headers);
    }

    // ─── POST /api/v1/auth/password/change ─────────────────────────────────
    if (method === 'POST' && pathname === '/api/v1/auth/password/change') {
      verifyCookieOriginStrict(request);
      const auth = requireAuth(await resolveSessionAuth(request));
      const body = await readJsonBody(request);
      if (!isPlainObject(body) || typeof body.currentPassword !== 'string' || typeof body.newPassword !== 'string') {
        throw validationError('Current and new passwords are required', {
          currentPassword: 'Required',
          newPassword: 'Required',
        });
      }
      const pwError = validatePasswordStrength(body.newPassword);
      if (pwError) throw validationError(pwError, { newPassword: pwError });

      const user = await authRepo.getUserById(auth.userId);
      if (!user || !user.passwordHash) {
        throw badRequest('No password is set on this account');
      }
      const matches = await defaultPasswordHasher.verify(body.currentPassword, user.passwordHash);
      if (!matches) {
        throw unauthorized('Current password is incorrect');
      }

      await authRepo.setUserPasswordHash(user.id, await defaultPasswordHasher.hash(body.newPassword));
      const revokedOthers = await authRepo.revokeAllUserSessions(user.id, user.id, auth.sessionId);

      await authRepo.appendAuthEvent({
        userId: user.id,
        eventType: 'PASSWORD_CHANGE',
        ipMasked: maskIpAddress(clientIp),
        userAgent: request.headers.get('User-Agent'),
        metadata: { revokedOtherSessions: revokedOthers },
      });
      return jsonResponse({ changed: true, revokedOtherSessions: revokedOthers }, 200, headers);
    }

    // ─── Sessions List & Revocation ────────────────────────────────────────
    if (method === 'GET' && pathname === '/api/v1/auth/sessions') {
      const auth = requireAuth(await resolveSessionAuth(request));
      const sessions = await authRepo.listActiveSessions(auth.userId);
      return jsonResponse(
        {
          items: sessions.map((s) => ({
            id: s.id,
            audience: s.audience,
            deviceLabel: s.deviceLabel,
            approxLocation: s.approxLocation,
            mfaVerified: s.mfaVerified,
            isCurrent: s.id === auth.sessionId,
            expiresAt: s.expiresAt,
            createdAt: s.createdAt,
          })),
        },
        200,
        headers,
      );
    }

    const sessionDeleteMatch = pathname.match(/^\/api\/v1\/auth\/sessions\/([a-zA-Z0-9_-]+)$/);
    if (method === 'DELETE' && sessionDeleteMatch) {
      verifyCookieOriginStrict(request);
      const auth = requireAuth(await resolveSessionAuth(request));
      const targetId = sessionDeleteMatch[1];
      const active = await authRepo.listActiveSessions(auth.userId);
      if (!active.some((s) => s.id === targetId)) {
        throw notFound('Active session not found');
      }
      await authRepo.revokeSession(targetId, auth.userId);
      await authRepo.appendAuthEvent({
        userId: auth.userId,
        eventType: 'SESSION_REVOKE',
        ipMasked: maskIpAddress(clientIp),
        userAgent: request.headers.get('User-Agent'),
        metadata: { sessionId: targetId },
      });
      return jsonResponse({ revoked: true, sessionId: targetId }, 200, headers);
    }

    // ─── DELETE /api/v1/auth/oauth/:provider (Unlink Guard) ────────────────
    const unlinkMatch = pathname.match(/^\/api\/v1\/auth\/oauth\/([a-z]+)$/);
    if (method === 'DELETE' && unlinkMatch) {
      verifyCookieOriginStrict(request);
      const auth = requireAuth(await resolveSessionAuth(request));
      const provider = unlinkMatch[1];
      if (!isOAuthProvider(provider)) {
        throw badRequest(`Unsupported OAuth provider: ${provider}`);
      }
      const user = await authRepo.getUserById(auth.userId);
      const identities = await authRepo.listOAuthIdentities(auth.userId);
      if (!identities.some((i) => i.provider === provider)) {
        throw notFound(`${provider} is not linked to this account`);
      }
      if (!user?.passwordHash && identities.length <= 1) {
        throw conflict('Cannot unlink your only sign-in method. Set a password or link another provider first.');
      }

      await authRepo.deleteOAuthIdentity(auth.userId, provider);
      await authRepo.appendAuthEvent({
        userId: auth.userId,
        eventType: 'OAUTH_UNLINK',
        ipMasked: maskIpAddress(clientIp),
        userAgent: request.headers.get('User-Agent'),
        metadata: { provider },
      });
      return jsonResponse({ unlinked: true, provider }, 200, headers);
    }

    // ─── TOTP 2FA Setup, Verify & Step-Up ──────────────────────────────────
    if (method === 'POST' && pathname === '/api/v1/auth/mfa/totp/setup') {
      verifyCookieOriginStrict(request);
      const auth = requireAuth(await resolveSessionAuth(request));
      const secret = generateTotpSecret(20);
      const encrypted = await encryptDigitalCode(secret, getVaultKey(), 1);
      await authRepo.createMfaCredential({
        userId: auth.userId,
        type: 'TOTP',
        label: 'Authenticator App',
        encrypted,
      });

      const otpauthUri = buildOtpAuthUri({
        secret,
        accountEmail: auth.email,
        issuer: 'NovaKey Marketplace',
      });
      return jsonResponse({ secret, otpauthUri }, 201, headers);
    }

    if (
      method === 'POST' &&
      (pathname === '/api/v1/auth/mfa/totp/verify' || pathname === '/api/v1/auth/mfa/step-up')
    ) {
      verifyCookieOriginStrict(request);
      const auth = requireAuth(await resolveSessionAuth(request));
      const body = await readJsonBody(request);
      if (!isPlainObject(body) || typeof body.code !== 'string') {
        throw validationError('6-digit TOTP code is required', { code: 'Expected 6-digit string' });
      }
      const cred = await authRepo.getTotpCredential(auth.userId);
      if (!cred) {
        throw badRequest('TOTP authenticator is not configured for this account');
      }

      const secret = await decryptDigitalCode(
        {
          ciphertext: cred.secretCiphertext,
          iv: cred.secretIv,
          authTag: cred.secretTag,
          keyVersion: cred.keyVersion,
        },
        getVaultKey(),
      );

      const isValid = await verifyTotpCode(secret, body.code);
      if (!isValid) {
        throw unauthorized('Invalid 2FA verification code');
      }

      const stepUpUntil = new Date(Date.now() + 10 * 60 * 1000).toISOString();
      await authRepo.setUserMfaEnabled(auth.userId, true);
      await authRepo.touchMfaCredential(cred.id);
      await authRepo.updateSessionMfa(auth.sessionId, true, stepUpUntil);

      await auditRepo.appendAuditLog({
        actorId: auth.userId,
        actorRole: auth.roles[0] ?? null,
        surface: 'API',
        action: pathname.endsWith('/step-up') ? 'MFA_STEP_UP_VERIFIED' : 'MFA_TOTP_VERIFIED',
        targetType: 'session',
        targetId: auth.sessionId,
        stepUpVerified: true,
        requestId,
      });

      return jsonResponse({ verified: true, mfaEnabled: true, stepUpUntil }, 200, headers);
    }

    // ─── WebAuthn Passkeys Options & List ──────────────────────────────────
    if (method === 'POST' && pathname === '/api/v1/auth/passkeys/register/options') {
      verifyCookieOriginStrict(request);
      const auth = requireAuth(await resolveSessionAuth(request));
      const challenge = generateRandomKeyBase64Url(32);
      const expiresAt = new Date(Date.now() + 300_000).toISOString();
      await authRepo.createWebAuthnChallenge(auth.userId, challenge, 'REGISTER', expiresAt);

      const rpHost = new URL(getAppOrigin(env)).hostname;
      return jsonResponse(
        {
          challenge,
          rp: { name: 'NovaKey Marketplace', id: rpHost },
          user: { id: auth.userId, name: auth.email, displayName: auth.email },
          pubKeyCredParams: [
            { type: 'public-key', alg: -7 },
            { type: 'public-key', alg: -257 },
          ],
          timeout: 60000,
          authenticatorSelection: { residentKey: 'preferred', userVerification: 'preferred' },
        },
        200,
        headers,
      );
    }

    if (method === 'GET' && pathname === '/api/v1/auth/passkeys') {
      const auth = requireAuth(await resolveSessionAuth(request));
      const all = await authRepo.listMfaCredentials(auth.userId);
      return jsonResponse(
        {
          items: all
            .filter((c) => c.type === 'WEBAUTHN')
            .map((c) => ({
              id: c.id,
              label: c.label,
              createdAt: c.createdAt,
              lastUsedAt: c.lastUsedAt,
            })),
        },
        200,
        headers,
      );
    }

    // ─── GET /api/v1/auth/events (Self Security History) ───────────────────
    if (method === 'GET' && pathname === '/api/v1/auth/events') {
      const auth = requireAuth(await resolveSessionAuth(request));
      const events = await authRepo.listAuthEvents(auth.userId, 50);
      return jsonResponse({ items: events }, 200, headers);
    }

    return null;
  }

  return { resolveSessionAuth, handleAuthRoute };
}
