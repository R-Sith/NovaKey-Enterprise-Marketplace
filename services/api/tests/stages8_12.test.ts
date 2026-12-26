import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createApiApp } from '../src/app';
import { MemoryAuthRepository } from '../src/auth/store';
import { computeCodeFingerprint, encryptDigitalCode, generateRandomKeyBase64Url } from '../src/crypto';
import { MemoryCustomerRepository } from '../src/db/customerRepository';
import { MemoryEnterpriseRepository } from '../src/db/enterpriseRepository';
import { MemoryMarketplaceRepository } from '../src/db/memoryRepository';
import { MemoryOrderRepository } from '../src/db/ordersRepository';
import { buildCsvDocument, buildSandboxedPreviewHtml, escapeCsvCell } from '../src/enterprise';
import { resolvePermissions } from '../src/rbac';
import type { AuthContext, RoleName, WorkerEnv } from '../src/types';

function makeAuthContext(
  userId: string,
  roles: RoleName[],
  mfaVerified = true,
): AuthContext {
  return {
    userId,
    email: `${userId}@example.com`,
    roles,
    permissions: resolvePermissions(roles),
    audience: roles.includes('SUPER_ADMIN') || roles.includes('SECURITY_ADMIN') ? 'ADMIN' : 'STORE',
    sessionId: `ses_${userId}`,
    mfaVerified,
    stepUpUntil: mfaVerified ? new Date(Date.now() + 600_000).toISOString() : null,
  };
}

async function setupHarness(envOverrides: Partial<WorkerEnv> = {}) {
  const encKey = generateRandomKeyBase64Url(32);
  const hmacKey = generateRandomKeyBase64Url(32);
  const repo = new MemoryMarketplaceRepository(true);
  const authRepo = new MemoryAuthRepository();
  const orderRepo = new MemoryOrderRepository(repo, true);
  const customerRepo = new MemoryCustomerRepository();
  const enterpriseRepo = new MemoryEnterpriseRepository(true);

  const items = await Promise.all(
    Array.from({ length: 5 }, async (_, i) => {
      const code = `TESTKEY-S812-${i + 1}`;
      return {
        encrypted: await encryptDigitalCode(code, encKey, 1),
        fingerprint: await computeCodeFingerprint(code, hmacKey),
      };
    }),
  );
  await repo.importDigitalCodes({
    productId: 'prd_steam_50_usd',
    importedBy: 'system',
    source: 'MANUAL',
    items,
  });

  const actorMap = new Map<string, AuthContext>();
  const env: WorkerEnv = {
    ENVIRONMENT: 'test',
    API_VERSION: 'v1',
    ALLOWED_ORIGINS: 'http://localhost:3000',
    CODE_ENCRYPTION_KEY: encKey,
    CODE_HMAC_KEY: hmacKey,
    ...envOverrides,
  };

  const app = createApiApp({
    repo,
    authRepo,
    orderRepo,
    customerRepo,
    enterpriseRepo,
    env,
    runtimeName: 'test',
    adapterName: 'memory',
    authResolver: async (req) => {
      const token = req.headers.get('X-Test-User');
      return token ? actorMap.get(token) ?? null : null;
    },
  });

  return { app, repo, authRepo, orderRepo, customerRepo, enterpriseRepo, actorMap };
}

describe('Stages 8–12 Enterprise, Security, Builder & Reseller', () => {
  it('neutralizes CSV formula injection payloads', () => {
    assert.equal(escapeCsvCell('=CMD("calc")'), `"'=CMD(""calc"")"`);
    assert.equal(escapeCsvCell('+1+1'), `"'+1+1"`);
    assert.equal(escapeCsvCell('-2*3'), `"'-2*3"`);
    assert.equal(escapeCsvCell('@SUM(A1)'), `"'@SUM(A1)"`);
    const doc = buildCsvDocument(['Name', 'Note'], [['Alice', '=HYPERLINK("http://evil")']]);
    assert.ok(doc.includes(`"'=HYPERLINK(""http://evil"")"`));
  });

  it('builds isolated sandbox preview HTML with strict CSP and strips CSS @import', () => {
    const html = buildSandboxedPreviewHtml({
      config: {
        brandName: '<script>alert(1)</script>Store',
        tagline: 'Safe Tagline',
        defaultMode: 'dark',
        accentColor: '#2563EB',
        fontFamily: 'Inter',
        buttonRadius: 'lg',
        announcementText: 'Safe Bar',
        sections: [{ id: 'hero', type: 'hero', title: 'Hero', enabled: true }],
      },
      customCss: '@import url("https://evil.example/a.css"); body { color: red; }',
    });
    assert.ok(html.includes("default-src 'none'"));
    assert.ok(!html.includes('@import'));
    assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;Store'));
  });

  it('enforces one-time bootstrap-claim lock and production passcode requirement', async () => {
    const h = await setupHarness({ ENVIRONMENT: 'development' });
    const u1 = await h.authRepo.createUser({
      username: 'owner1',
      email: 'owner1@example.com',
      passwordHash: 'scrypt$secret_hash_should_never_leak',
      role: 'CUSTOMER',
    });
    const u2 = await h.authRepo.createUser({
      username: 'owner2',
      email: 'owner2@example.com',
      passwordHash: 'scrypt$other_hash',
      role: 'CUSTOMER',
    });
    h.actorMap.set('u1', makeAuthContext(u1.id, ['CUSTOMER'], true));
    h.actorMap.set('u2', makeAuthContext(u2.id, ['CUSTOMER'], true));

    const claim1 = await h.app.handleRequest(
      new Request('http://localhost:3000/api/v1/admin/bootstrap-claim', {
        method: 'POST',
        headers: { 'X-Test-User': 'u1' },
      }),
    );
    assert.equal(claim1.status, 200);
    assert.deepEqual(await h.authRepo.getUserRoles(u1.id), ['CUSTOMER', 'SUPER_ADMIN']);

    // Second claim must fail with 409 Conflict
    const claim2 = await h.app.handleRequest(
      new Request('http://localhost:3000/api/v1/admin/bootstrap-claim', {
        method: 'POST',
        headers: { 'X-Test-User': 'u2' },
      }),
    );
    assert.equal(claim2.status, 409);

    // Production without ADMIN_BOOTSTRAP_PASSCODE must refuse claim
    const prodH = await setupHarness({ ENVIRONMENT: 'production' });
    const pu = await prodH.authRepo.createUser({
      username: 'produser',
      email: 'prod@example.com',
      passwordHash: 'hash',
      role: 'CUSTOMER',
    });
    prodH.actorMap.set('pu', makeAuthContext(pu.id, ['CUSTOMER'], true));
    const prodClaim = await prodH.app.handleRequest(
      new Request('http://localhost:3000/api/v1/admin/bootstrap-claim', {
        method: 'POST',
        headers: { 'X-Test-User': 'pu' },
      }),
    );
    assert.equal(prodClaim.status, 403);
  });

  it('strips passwordHash in security directory and auto-revokes sessions on suspend', async () => {
    const h = await setupHarness();
    const admin = await h.authRepo.createUser({
      username: 'secadmin',
      email: 'sec@example.com',
      passwordHash: 'secret_admin_hash',
      role: 'SUPER_ADMIN',
    });
    const victim = await h.authRepo.createUser({
      username: 'buyer',
      email: 'buyer@example.com',
      passwordHash: 'super_secret_buyer_hash',
      role: 'CUSTOMER',
    });
    await h.authRepo.createSession({
      userId: victim.id,
      tokenHash: 'tok_hash_1',
      audience: 'STORE',
      deviceLabel: 'Chrome',
      ipHash: null,
      approxLocation: null,
      mfaVerified: false,
      stepUpUntil: null,
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    });
    h.actorMap.set('admin', makeAuthContext(admin.id, ['SUPER_ADMIN'], true));
    h.actorMap.set('admin_nomfa', makeAuthContext(admin.id, ['SUPER_ADMIN'], false));

    // RBAC MFA gate rejects non-MFA staff mutation
    const noMfa = await h.app.handleRequest(
      new Request(`http://localhost:3000/api/v1/security/users/${victim.id}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Test-User': 'admin_nomfa' },
        body: JSON.stringify({ status: 'SUSPENDED' }),
      }),
    );
    assert.equal(noMfa.status, 403);

    // Directory never exposes passwordHash
    const listRes = await h.app.handleRequest(
      new Request('http://localhost:3000/api/v1/security/users', {
        headers: { 'X-Test-User': 'admin' },
      }),
    );
    assert.equal(listRes.status, 200);
    const listText = await listRes.text();
    assert.ok(!listText.includes('passwordHash'));
    assert.ok(!listText.includes('super_secret_buyer_hash'));

    // Suspend revokes active sessions
    const suspendRes = await h.app.handleRequest(
      new Request(`http://localhost:3000/api/v1/security/users/${victim.id}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Test-User': 'admin' },
        body: JSON.stringify({ status: 'SUSPENDED' }),
      }),
    );
    assert.equal(suspendRes.status, 200);
    const suspendJson = (await suspendRes.json()) as { revokedSessions: number };
    assert.equal(suspendJson.revokedSessions, 1);
    assert.equal((await h.authRepo.listActiveSessions(victim.id)).length, 0);
  });

  it('restricts custom JS draft creation to SUPER_ADMIN', async () => {
    const h = await setupHarness();
    h.actorMap.set('prod_admin', makeAuthContext('pa1', ['PRODUCT_ADMIN'], true));
    h.actorMap.set('super_admin', makeAuthContext('sa1', ['SUPER_ADMIN'], true));

    const payload = {
      name: 'JS Widget Theme',
      customJs: 'console.log("sandbox widget");',
    };
    const denied = await h.app.handleRequest(
      new Request('http://localhost:3000/api/v1/builder/drafts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Test-User': 'prod_admin' },
        body: JSON.stringify(payload),
      }),
    );
    assert.equal(denied.status, 403);

    const allowed = await h.app.handleRequest(
      new Request('http://localhost:3000/api/v1/builder/drafts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Test-User': 'super_admin' },
        body: JSON.stringify(payload),
      }),
    );
    assert.equal(allowed.status, 201);
  });

  it('supports reseller approval, hashed API key lifecycle, discounted order delivery, and revocation', async () => {
    const h = await setupHarness();
    const admin = await h.authRepo.createUser({
      username: 'boss',
      email: 'boss@example.com',
      passwordHash: 'hash',
      role: 'SUPER_ADMIN',
    });
    const partner = await h.authRepo.createUser({
      username: 'partner',
      email: 'partner@example.com',
      passwordHash: 'hash',
      role: 'CUSTOMER',
    });
    h.actorMap.set('admin', makeAuthContext(admin.id, ['SUPER_ADMIN'], true));
    h.actorMap.set('partner', makeAuthContext(partner.id, ['CUSTOMER'], true));

    // Fund partner wallet ($100)
    await h.customerRepo.applyWalletEntry({
      userId: partner.id,
      entryType: 'DEPOSIT',
      amountCents: 10_000,
      referenceType: 'seed',
      referenceId: 'seed_1',
      idempotencyKey: 'seed_rsl_wallet',
      actorId: admin.id,
    });

    // Apply
    const applyRes = await h.app.handleRequest(
      new Request('http://localhost:3000/api/v1/reseller/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Test-User': 'partner' },
        body: JSON.stringify({ businessName: 'Arcade Wholesale LLC' }),
      }),
    );
    assert.equal(applyRes.status, 201);
    const { account } = (await applyRes.json()) as { account: { id: string } };

    // Approve as GOLD (12% discount)
    const approveRes = await h.app.handleRequest(
      new Request(`http://localhost:3000/api/v1/admin/resellers/${account.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'X-Test-User': 'admin' },
        body: JSON.stringify({ status: 'APPROVED', tier: 'GOLD' }),
      }),
    );
    assert.equal(approveRes.status, 200);

    // Create scoped API key
    const keyRes = await h.app.handleRequest(
      new Request('http://localhost:3000/api/v1/reseller/api-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Test-User': 'partner' },
        body: JSON.stringify({ label: 'CI Bot', scopes: ['catalog:read', 'orders:create'] }),
      }),
    );
    assert.equal(keyRes.status, 201);
    const { apiKey, secretKey } = (await keyRes.json()) as {
      apiKey: { id: string };
      secretKey: string;
    };
    assert.ok(secretKey.startsWith('nkr_'));

    // Place discounted API-key order (no session cookie/header)
    const ordRes = await h.app.handleRequest(
      new Request('http://localhost:3000/api/v1/reseller/orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${secretKey}`,
        },
        body: JSON.stringify({ items: [{ productId: 'prd_steam_50_usd', quantity: 1 }] }),
      }),
    );
    assert.equal(ordRes.status, 201);
    const ordJson = (await ordRes.json()) as {
      order: { id: string; totalCents: number; status: string };
      deliveredCodes: Array<{ code: string }>;
    };
    assert.equal(ordJson.order.status, 'DELIVERED');
    assert.equal(ordJson.deliveredCodes.length, 1);
    assert.ok(ordJson.deliveredCodes[0].code.startsWith('TESTKEY-S812-'));
    assert.equal(ordJson.order.totalCents, Math.round((4750 * 8800) / 10000));

    // Admin refund credits reseller wallet idempotently
    const refundRes = await h.app.handleRequest(
      new Request(`http://localhost:3000/api/v1/admin/orders/${ordJson.order.id}/refund`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Test-User': 'admin' },
        body: JSON.stringify({ reason: 'Test refund' }),
      }),
    );
    assert.equal(refundRes.status, 200);
    const walletAfter = await h.customerRepo.getOrCreateWallet(partner.id);
    assert.equal(walletAfter.balanceCents, 10_000);

    // Revoke key -> subsequent API call fails with 401
    const revRes = await h.app.handleRequest(
      new Request(`http://localhost:3000/api/v1/reseller/api-keys/${apiKey.id}`, {
        method: 'DELETE',
        headers: { 'X-Test-User': 'partner' },
      }),
    );
    assert.equal(revRes.status, 200);

    const afterRevoke = await h.app.handleRequest(
      new Request('http://localhost:3000/api/v1/reseller/catalog', {
        headers: { Authorization: `Bearer ${secretKey}` },
      }),
    );
    assert.equal(afterRevoke.status, 401);
  });

  it('allows admin coupon creation and validates it on public coupon check', async () => {
    const h = await setupHarness();
    h.actorMap.set('admin', makeAuthContext('sa_cpn', ['SUPER_ADMIN'], true));

    const createRes = await h.app.handleRequest(
      new Request('http://localhost:3000/api/v1/admin/coupons', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Test-User': 'admin' },
        body: JSON.stringify({
          code: 'NOVA20',
          discountType: 'PERCENT',
          discountValue: 20,
          minOrderCents: 1000,
        }),
      }),
    );
    assert.equal(createRes.status, 201);

    const checkRes = await h.app.handleRequest(
      new Request('http://localhost:3000/api/v1/store/coupons/check?code=NOVA20&subtotalCents=5000'),
    );
    assert.equal(checkRes.status, 200);
    const checkJson = (await checkRes.json()) as { valid: boolean; discountCents: number };
    assert.equal(checkJson.valid, true);
    assert.equal(checkJson.discountCents, 1000);
  });
});
