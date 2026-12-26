import assert from 'node:assert/strict';
import test from 'node:test';
import { createApiApp } from '../src/app';
import {
  computeCodeFingerprint,
  decryptDigitalCode,
  encryptDigitalCode,
  generateRandomKeyBase64Url,
  maskIpAddress,
  verifyWebhookSignatureHex,
} from '../src/crypto';
import { MemoryMarketplaceRepository } from '../src/db/memoryRepository';
import { RateLimiter } from '../src/rateLimit';
import { resolvePermissions } from '../src/rbac';
import type { AuthContext, RoleName, WorkerEnv } from '../src/types';

function makeAuth(roles: RoleName[], overrides?: Partial<AuthContext>): AuthContext {
  return {
    userId: 'usr_test_1',
    email: 'operator@novakey.example',
    roles,
    permissions: resolvePermissions(roles),
    audience: 'ADMIN',
    sessionId: 'ses_test_1',
    mfaVerified: true,
    stepUpUntil: new Date(Date.now() + 600_000).toISOString(),
    ...overrides,
  };
}

function createTestHarness(auth: AuthContext | null = null) {
  const repo = new MemoryMarketplaceRepository(true);
  const env: WorkerEnv = {
    ENVIRONMENT: 'test',
    API_VERSION: 'v1',
    ALLOWED_ORIGINS: 'https://store.example.com,https://admin.example.com',
    CODE_ENCRYPTION_KEY: generateRandomKeyBase64Url(32),
    CODE_HMAC_KEY: generateRandomKeyBase64Url(32),
  };
  const app = createApiApp({
    repo,
    env,
    rateLimiter: new RateLimiter(),
    authResolver: async () => auth,
    runtimeName: 'test',
    adapterName: 'memory',
  });
  return { repo, env, app };
}

test('AES-256-GCM digital code encrypt/decrypt round-trip and tamper rejection', async () => {
  const key = generateRandomKeyBase64Url(32);
  const rawCode = 'STEAM-ABCD-1234-WXYZ';
  const encrypted = await encryptDigitalCode(rawCode, key, 1);

  assert.notEqual(encrypted.ciphertext, rawCode);
  const decrypted = await decryptDigitalCode(encrypted, key);
  assert.equal(decrypted, rawCode);

  const firstChar = encrypted.ciphertext[0];
  const flipped = firstChar === 'A' ? 'B' : 'A';
  const tampered = { ...encrypted, ciphertext: `${flipped}${encrypted.ciphertext.slice(1)}` };
  await assert.rejects(() => decryptDigitalCode(tampered, key));
});

test('HMAC-SHA256 fingerprint normalizes whitespace/casing for duplicate detection', async () => {
  const hmacKey = generateRandomKeyBase64Url(32);
  const fp1 = await computeCodeFingerprint('ab12-cd34-ef56', hmacKey);
  const fp2 = await computeCodeFingerprint('  AB12-CD34-EF56  ', hmacKey);
  assert.equal(fp1, fp2);
});

test('Webhook signature verification checks hex digest in constant time', async () => {
  const secret = generateRandomKeyBase64Url(32);
  const body = JSON.stringify({ event: 'payment.captured', orderId: 'ord_1' });
  const key = await crypto.subtle.importKey(
    'raw',
    Buffer.from(secret.replace(/-/g, '+').replace(/_/g, '/'), 'base64'),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sigBytes = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body)));
  const sigHex = Array.from(sigBytes, (b) => b.toString(16).padStart(2, '0')).join('');

  assert.equal(await verifyWebhookSignatureHex(body, sigHex, secret), true);
  assert.equal(await verifyWebhookSignatureHex(body, '00'.repeat(32), secret), false);
});

test('IP address masking hides host octet for privacy', () => {
  assert.equal(maskIpAddress('203.0.113.42'), '203.0.113.0');
  assert.equal(maskIpAddress('2001:db8:abcd:0012::1'), '2001:db8:abcd::');
});

test('Health endpoint, categories, and product listing work publicly', async () => {
  const { app } = createTestHarness(null);

  const healthRes = await app.handleRequest(new Request('https://api.example.com/api/v1/health'));
  assert.equal(healthRes.status, 200);
  const health = (await healthRes.json()) as { status: string; rolesConfigured: number; stage: number };
  assert.equal(health.status, 'ok');
  assert.equal(health.rolesConfigured, 8);
  assert.ok(health.stage >= 2);

  const catRes = await app.handleRequest(new Request('https://api.example.com/api/v1/store/categories'));
  assert.equal(catRes.status, 200);
  const cats = (await catRes.json()) as { total: number };
  assert.equal(cats.total, 11);

  const prodRes = await app.handleRequest(
    new Request('https://api.example.com/api/v1/store/products?category=steam-wallet&search=Steam'),
  );
  assert.equal(prodRes.status, 200);
  const prods = (await prodRes.json()) as { total: number; items: Array<{ slug: string }> };
  assert.equal(prods.total, 1);
  assert.equal(prods.items[0].slug, 'steam-wallet-50-usd-global');
});

test('Protected admin routes reject unauthenticated users, wrong roles, and missing MFA', async () => {
  const unauth = createTestHarness(null);
  const r1 = await unauth.app.handleRequest(
    new Request('https://api.example.com/api/v1/admin/products', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    }),
  );
  assert.equal(r1.status, 401);

  const customer = createTestHarness(makeAuth(['CUSTOMER'], { mfaVerified: true }));
  const r2 = await customer.app.handleRequest(
    new Request('https://api.example.com/api/v1/admin/audit-logs'),
  );
  assert.equal(r2.status, 403);

  const noMfaAdmin = createTestHarness(makeAuth(['PRODUCT_ADMIN'], { mfaVerified: false }));
  const r3 = await noMfaAdmin.app.handleRequest(
    new Request('https://api.example.com/api/v1/admin/inventory/prd_steam_50_usd'),
  );
  assert.equal(r3.status, 403);
  const body = (await r3.json()) as { error: { code: string } };
  assert.equal(body.error.code, 'MFA_REQUIRED');
});

test('Encrypted code import detects duplicates and never stores plaintext', async () => {
  const { app, repo } = createTestHarness(makeAuth(['PRODUCT_ADMIN']));

  const res = await app.handleRequest(
    new Request('https://api.example.com/api/v1/admin/codes/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        productId: 'prd_steam_50_usd',
        source: 'CSV',
        codes: ['KEY-0001-AAAA', ' key-0001-aaaa ', 'KEY-0002-BBBB', 'KEY-0003-CCCC'],
      }),
    }),
  );
  assert.equal(res.status, 201);
  const payload = (await res.json()) as {
    batch: { totalRows: number; insertedCount: number; duplicateCount: number; stockAvailable: number };
  };
  assert.equal(payload.batch.totalRows, 4);
  assert.equal(payload.batch.insertedCount, 3);
  assert.equal(payload.batch.duplicateCount, 1);
  assert.equal(payload.batch.stockAvailable, 3);

  const summary = await repo.getInventorySummary('prd_steam_50_usd');
  assert.equal(summary.available, 3);
  assert.equal(summary.sold, 0);

  const audits = await repo.listAuditLogs(10);
  assert.equal(audits[0].action, 'DIGITAL_CODES_IMPORTED');
  assert.equal(JSON.stringify(audits[0]).includes('KEY-0001-AAAA'), false);
});

test('Concurrent code reservations never double-sell the same digital code', async () => {
  const { repo, app } = createTestHarness(makeAuth(['PRODUCT_ADMIN', 'CUSTOMER']));

  await app.handleRequest(
    new Request('https://api.example.com/api/v1/admin/codes/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        productId: 'prd_psn_25_usd',
        source: 'MANUAL',
        codes: ['PSN-1111-AAA', 'PSN-2222-BBB', 'PSN-3333-CCC'],
      }),
    }),
  );

  // Fire 5 concurrent buyers competing for 3 codes
  const attempts = await Promise.all(
    [1, 2, 3, 4, 5].map((n) =>
      app.handleRequest(
        new Request('https://api.example.com/api/v1/internal/inventory/reserve', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            orderId: `ord_${n}`,
            productId: 'prd_psn_25_usd',
            quantity: 1,
            ttlSeconds: 300,
          }),
        }),
      ),
    ),
  );

  const successes = attempts.filter((r) => r.status === 200);
  const failures = attempts.filter((r) => r.status === 409);
  assert.equal(successes.length, 3);
  assert.equal(failures.length, 2);

  const assignedIds = new Set<string>();
  for (const res of successes) {
    const data = (await res.json()) as { reservation: { reservedCodeIds: string[] } };
    for (const id of data.reservation.reservedCodeIds) {
      assert.equal(assignedIds.has(id), false, 'Duplicate code assignment detected!');
      assignedIds.add(id);
    }
  }
  assert.equal(assignedIds.size, 3);

  const summary = await repo.getInventorySummary('prd_psn_25_usd');
  assert.equal(summary.available, 0);
  assert.equal(summary.reserved, 3);
});

test('Security Center retention policy enforces step-up authentication', async () => {
  const withoutStepUp = createTestHarness(
    makeAuth(['SECURITY_ADMIN'], { stepUpUntil: new Date(Date.now() - 1000).toISOString() }),
  );
  const denied = await withoutStepUp.app.handleRequest(
    new Request('https://api.example.com/api/v1/security/retention', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ retentionDays: 180 }),
    }),
  );
  assert.equal(denied.status, 403);
  assert.equal(((await denied.json()) as { error: { code: string } }).error.code, 'STEP_UP_REQUIRED');

  const withStepUp = createTestHarness(makeAuth(['SECURITY_ADMIN']));
  const allowed = await withStepUp.app.handleRequest(
    new Request('https://api.example.com/api/v1/security/retention', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ retentionDays: 180 }),
    }),
  );
  assert.equal(allowed.status, 200);
  assert.equal(((await allowed.json()) as { retentionDays: number }).retentionDays, 180);
});
