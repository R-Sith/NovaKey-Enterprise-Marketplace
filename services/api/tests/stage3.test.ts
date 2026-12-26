import assert from 'node:assert/strict';
import test from 'node:test';
import { createApiApp } from '../src/app';
import { defaultPasswordHasher } from '../src/auth/password';
import type { AuthTokenDispatch } from '../src/auth/routes';
import { MemoryAuthRepository } from '../src/auth/store';
import { generateTotpCode } from '../src/auth/totp';
import { generateRandomKeyBase64Url } from '../src/crypto';
import { MemoryMarketplaceRepository } from '../src/db/memoryRepository';
import { RateLimiter } from '../src/rateLimit';
import type { WorkerEnv } from '../src/types';

function extractCookieValue(res: Response, name: string): string | null {
  const setCookies = res.headers.getSetCookie?.() ?? [res.headers.get('Set-Cookie') ?? ''];
  for (const header of setCookies) {
    const match = header.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
    if (match) return decodeURIComponent(match[1]);
  }
  return null;
}

function createAuthHarness(overrides?: Partial<WorkerEnv>) {
  const repo = new MemoryMarketplaceRepository(true);
  const authRepo = new MemoryAuthRepository();
  const dispatched: AuthTokenDispatch[] = [];
  const env: WorkerEnv = {
    ENVIRONMENT: 'test',
    API_VERSION: 'v1',
    APP_URL: 'https://store.example.com',
    ALLOWED_ORIGINS: 'https://store.example.com',
    ACCESS_COOKIE_NAME: 'nk_session',
    CODE_ENCRYPTION_KEY: generateRandomKeyBase64Url(32),
    CODE_HMAC_KEY: generateRandomKeyBase64Url(32),
    OAUTH_DISCORD_CLIENT_ID: 'discord_test_id',
    OAUTH_DISCORD_CLIENT_SECRET: 'discord_test_secret',
    ...overrides,
  };

  const app = createApiApp({
    repo,
    authRepo,
    env,
    rateLimiter: new RateLimiter(),
    runtimeName: 'test',
    adapterName: 'memory',
    onTokenDispatch: (d) => {
      dispatched.push(d);
    },
    oauthExchangeOverride: async ({ config }) => ({
      provider: config.provider,
      subject: 'discord_user_999',
      email: 'gamer@example.com',
      emailVerified: true,
      displayName: 'NovaGamer',
    }),
  });

  return { app, authRepo, dispatched, env };
}

test('Password hasher generates salted PBKDF2 hash and rejects wrong passwords', async () => {
  const hash1 = await defaultPasswordHasher.hash('Str0ngPass!2026');
  const hash2 = await defaultPasswordHasher.hash('Str0ngPass!2026');
  assert.notEqual(hash1, hash2);
  assert.equal(await defaultPasswordHasher.verify('Str0ngPass!2026', hash1), true);
  assert.equal(await defaultPasswordHasher.verify('WrongPass!2026', hash1), false);
});

test('Register, email verification, safe DTO, and logout flow work end-to-end', async () => {
  const { app, dispatched } = createAuthHarness();

  const regRes = await app.handleRequest(
    new Request('https://store.example.com/api/v1/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'alex_dev',
        email: 'alex@example.com',
        password: 'ValidPassword123',
      }),
    }),
  );
  assert.equal(regRes.status, 201);
  const regJson = (await regRes.json()) as { user: Record<string, unknown> };
  assert.equal('passwordHash' in regJson.user, false);
  assert.equal(regJson.user.emailVerified, false);

  const sessionToken = extractCookieValue(regRes, 'nk_session');
  assert.ok(sessionToken, 'Session cookie must be set on registration');

  const verifyDispatch = dispatched.find((d) => d.type === 'email_verify');
  assert.ok(verifyDispatch, 'Email verification token must be dispatched');

  const verifyRes = await app.handleRequest(
    new Request('https://store.example.com/api/v1/auth/verify-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: verifyDispatch.rawToken }),
    }),
  );
  assert.equal(verifyRes.status, 200);

  const meRes = await app.handleRequest(
    new Request('https://store.example.com/api/v1/auth/me', {
      headers: { Cookie: `nk_session=${encodeURIComponent(sessionToken)}` },
    }),
  );
  assert.equal(meRes.status, 200);
  const meJson = (await meRes.json()) as { user: { emailVerified: boolean } };
  assert.equal(meJson.user.emailVerified, true);

  const logoutRes = await app.handleRequest(
    new Request('https://store.example.com/api/v1/auth/logout', {
      method: 'POST',
      headers: {
        Origin: 'https://store.example.com',
        Cookie: `nk_session=${encodeURIComponent(sessionToken)}`,
      },
    }),
  );
  assert.equal(logoutRes.status, 200);

  const afterLogout = await app.handleRequest(
    new Request('https://store.example.com/api/v1/auth/me', {
      headers: { Cookie: `nk_session=${encodeURIComponent(sessionToken)}` },
    }),
  );
  assert.equal(afterLogout.status, 401);
});

test('Brute-force protection locks account after 5 consecutive failed logins', async () => {
  const { app } = createAuthHarness();
  await app.handleRequest(
    new Request('https://store.example.com/api/v1/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'lock_test',
        email: 'lock@example.com',
        password: 'CorrectPassword99',
      }),
    }),
  );

  for (let i = 0; i < 5; i += 1) {
    const failRes = await app.handleRequest(
      new Request('https://store.example.com/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'lock@example.com', password: 'BadPassword99' }),
      }),
    );
    assert.equal(failRes.status, 401);
  }

  const lockedRes = await app.handleRequest(
    new Request('https://store.example.com/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'lock@example.com', password: 'CorrectPassword99' }),
    }),
  );
  assert.equal(lockedRes.status, 429);
});

test('Forgot/reset password prevents enumeration and revokes all active sessions', async () => {
  const { app, dispatched } = createAuthHarness();

  const regRes = await app.handleRequest(
    new Request('https://store.example.com/api/v1/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'reset_user',
        email: 'reset@example.com',
        password: 'OldPassword123',
      }),
    }),
  );
  const oldCookie = extractCookieValue(regRes, 'nk_session')!;

  const unknownForgot = await app.handleRequest(
    new Request('https://store.example.com/api/v1/auth/password/forgot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'nobody@example.com' }),
    }),
  );
  assert.equal(unknownForgot.status, 200);

  const realForgot = await app.handleRequest(
    new Request('https://store.example.com/api/v1/auth/password/forgot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'reset@example.com' }),
    }),
  );
  assert.equal(realForgot.status, 200);
  const resetDispatch = dispatched.find((d) => d.type === 'password_reset');
  assert.ok(resetDispatch);

  const resetRes = await app.handleRequest(
    new Request('https://store.example.com/api/v1/auth/password/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: resetDispatch.rawToken, newPassword: 'NewPassword456' }),
    }),
  );
  assert.equal(resetRes.status, 200);

  const oldSessionCheck = await app.handleRequest(
    new Request('https://store.example.com/api/v1/auth/me', {
      headers: { Cookie: `nk_session=${encodeURIComponent(oldCookie)}` },
    }),
  );
  assert.equal(oldSessionCheck.status, 401);
});

test('TOTP 2FA setup encrypts secret, rejects bad code, and grants step-up on valid code', async () => {
  const { app } = createAuthHarness();
  const regRes = await app.handleRequest(
    new Request('https://store.example.com/api/v1/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'mfa_user',
        email: 'mfa@example.com',
        password: 'MfaPassword123',
      }),
    }),
  );
  const cookie = extractCookieValue(regRes, 'nk_session')!;

  const setupRes = await app.handleRequest(
    new Request('https://store.example.com/api/v1/auth/mfa/totp/setup', {
      method: 'POST',
      headers: {
        Origin: 'https://store.example.com',
        Cookie: `nk_session=${encodeURIComponent(cookie)}`,
      },
    }),
  );
  assert.equal(setupRes.status, 201);
  const { secret, otpauthUri } = (await setupRes.json()) as { secret: string; otpauthUri: string };
  assert.ok(otpauthUri.startsWith('otpauth://totp/'));

  const badVerify = await app.handleRequest(
    new Request('https://store.example.com/api/v1/auth/mfa/totp/verify', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://store.example.com',
        Cookie: `nk_session=${encodeURIComponent(cookie)}`,
      },
      body: JSON.stringify({ code: '000000' }),
    }),
  );
  assert.equal(badVerify.status, 401);

  const validCode = await generateTotpCode(secret);
  const goodVerify = await app.handleRequest(
    new Request('https://store.example.com/api/v1/auth/mfa/totp/verify', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://store.example.com',
        Cookie: `nk_session=${encodeURIComponent(cookie)}`,
      },
      body: JSON.stringify({ code: validCode }),
    }),
  );
  assert.equal(goodVerify.status, 200);
  const verifyData = (await goodVerify.json()) as { mfaEnabled: boolean; stepUpUntil: string };
  assert.equal(verifyData.mfaEnabled, true);
  assert.ok(verifyData.stepUpUntil);
});

test('OAuth PKCE flow validates CSRF nonce, logs in user, and blocks unlinking last method', async () => {
  const { app } = createAuthHarness();

  const urlRes = await app.handleRequest(
    new Request('https://store.example.com/api/v1/auth/oauth/discord/url'),
  );
  assert.equal(urlRes.status, 200);
  const { url: authUrl, redirectUri } = (await urlRes.json()) as { url: string; redirectUri: string };
  assert.equal(redirectUri, 'https://store.example.com/auth/callback');

  const parsed = new URL(authUrl);
  const state = parsed.searchParams.get('state')!;
  assert.equal(parsed.searchParams.get('code_challenge_method'), 'S256');
  const nonceCookie = extractCookieValue(urlRes, 'oauth_state_nonce')!;
  assert.ok(nonceCookie);

  // Tampered nonce must be rejected (CSRF defense)
  const badCb = await app.handleRequest(
    new Request(`https://store.example.com/auth/callback?code=abc&state=${state}`, {
      headers: { Cookie: 'oauth_state_nonce=wrong_nonce' },
    }),
  );
  assert.equal(badCb.status, 400);

  // Mint fresh OAuth state and verify full login + trailing slash callback support
  const urlRes2 = await app.handleRequest(
    new Request('https://store.example.com/api/v1/auth/oauth/discord/url'),
  );
  const state2 = new URL(((await urlRes2.json()) as { url: string }).url).searchParams.get('state')!;
  const nonceCookie2 = extractCookieValue(urlRes2, 'oauth_state_nonce')!;

  const goodCb = await app.handleRequest(
    new Request(`https://store.example.com/auth/callback/?code=good_code&state=${state2}`, {
      headers: { Cookie: `oauth_state_nonce=${encodeURIComponent(nonceCookie2)}` },
    }),
  );
  assert.equal(goodCb.status, 200);
  const html = await goodCb.text();
  assert.ok(html.includes('OAUTH_AUTH_SUCCESS'));
  assert.equal(html.includes('discord_test_secret'), false);

  const sessionToken = extractCookieValue(goodCb, 'nk_session')!;
  assert.ok(sessionToken);

  // Cannot unlink sole login method when user has no password
  const unlinkRes = await app.handleRequest(
    new Request('https://store.example.com/api/v1/auth/oauth/discord', {
      method: 'DELETE',
      headers: {
        Origin: 'https://store.example.com',
        Cookie: `nk_session=${encodeURIComponent(sessionToken)}`,
      },
    }),
  );
  assert.equal(unlinkRes.status, 409);
});
