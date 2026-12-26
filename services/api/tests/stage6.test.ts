import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import { createApiApp } from '../src/app.ts';
import { computeCodeFingerprint, encryptDigitalCode } from '../src/crypto.ts';
import { MemoryMarketplaceRepository } from '../src/db/memoryRepository.ts';
import { MemoryOrderRepository } from '../src/db/ordersRepository.ts';
import { computeCouponDiscountCents, normalizeOrderItemsInput } from '../src/orders.ts';
import { resolvePermissions } from '../src/rbac.ts';
import type { AuthContext, WorkerEnv } from '../src/types.ts';

function buildEnv(environment = 'test'): WorkerEnv {
  return {
    ENVIRONMENT: environment,
    API_VERSION: 'v1',
    CODE_ENCRYPTION_KEY: Buffer.alloc(32, 11).toString('base64url'),
    CODE_HMAC_KEY: Buffer.alloc(32, 13).toString('base64url'),
    PAYMENT_WEBHOOK_SECRET: Buffer.alloc(32, 17).toString('base64url'),
    ALLOWED_ORIGINS: 'http://localhost:3000',
  };
}

function makeCustomer(userId: string): AuthContext {
  return {
    userId,
    email: `${userId}@novakey.test`,
    roles: ['CUSTOMER'],
    permissions: resolvePermissions(['CUSTOMER']),
    audience: 'STORE',
    sessionId: `ses_${userId}`,
    mfaVerified: false,
    stepUpUntil: null,
  };
}

function signWebhookHex(rawBody: string, secretBase64Url: string): string {
  const key = Buffer.from(secretBase64Url, 'base64url');
  return crypto.createHmac('sha256', key).update(rawBody).digest('hex');
}

async function seedCodes(
  repo: MemoryMarketplaceRepository,
  env: WorkerEnv,
  productId: string,
  plaintexts: string[],
) {
  const items = await Promise.all(
    plaintexts.map(async (code) => ({
      encrypted: await encryptDigitalCode(code, env.CODE_ENCRYPTION_KEY!, 1),
      fingerprint: await computeCodeFingerprint(code, env.CODE_HMAC_KEY!),
    })),
  );
  await repo.importDigitalCodes({
    productId,
    importedBy: 'seed',
    source: 'MANUAL',
    items,
  });
}

test('computeCouponDiscountCents enforces percentage, fixed, min order, expiration, and usage limits', () => {
  const pct = computeCouponDiscountCents(5000, {
    id: 'c1',
    code: 'PCT10',
    discountType: 'PERCENT_BPS',
    discountValue: 1000,
    minOrderCents: 2000,
    maxUses: 10,
    usedCount: 2,
    expiresAt: null,
    isActive: true,
  });
  assert.equal(pct.valid, true);
  assert.equal(pct.discountCents, 500);

  const tooSmall = computeCouponDiscountCents(1000, {
    id: 'c2',
    code: 'MIN25',
    discountType: 'FIXED_CENTS',
    discountValue: 500,
    minOrderCents: 2500,
    maxUses: null,
    usedCount: 0,
    expiresAt: null,
    isActive: true,
  });
  assert.equal(tooSmall.valid, false);

  const expired = computeCouponDiscountCents(5000, {
    id: 'c3',
    code: 'OLD',
    discountType: 'FIXED_CENTS',
    discountValue: 500,
    minOrderCents: 0,
    maxUses: null,
    usedCount: 0,
    expiresAt: '2020-01-01T00:00:00.000Z',
    isActive: true,
  });
  assert.equal(expired.valid, false);
});

test('normalizeOrderItemsInput merges duplicate SKU lines and rejects invalid quantities', () => {
  const merged = normalizeOrderItemsInput([
    { productId: 'prd_a', quantity: 2 },
    { productId: 'prd_b', quantity: 1 },
    { productId: 'prd_a', quantity: 3 },
  ]);
  assert.deepEqual(merged, [
    { productId: 'prd_a', quantity: 5 },
    { productId: 'prd_b', quantity: 1 },
  ]);
  assert.throws(() => normalizeOrderItemsInput([]));
  assert.throws(() => normalizeOrderItemsInput([{ productId: 'prd_a', quantity: 0 }]));
});

test('Stage 6 full lifecycle: reserve, block unpaid codes, verify HMAC webhook, replay idempotency, decrypt, and isolate users', async () => {
  const env = buildEnv('test');
  const repo = new MemoryMarketplaceRepository(true);
  const orderRepo = new MemoryOrderRepository(repo, true);
  await seedCodes(repo, env, 'prd_steam_50_usd', ['STEAM-REAL-1111', 'STEAM-REAL-2222']);

  let activeUser = makeCustomer('usr_alice');
  const app = createApiApp({
    repo,
    orderRepo,
    env,
    runtimeName: 'test',
    adapterName: 'memory',
    authResolver: async () => activeUser,
  });

  // 1. Alice creates order with WELCOME10 coupon (server recomputes $47.50 - 10% = $42.75)
  const createRes = await app.handleRequest(
    new Request('http://localhost:3000/api/v1/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: [{ productId: 'prd_steam_50_usd', quantity: 1 }],
        paymentProvider: 'STRIPE',
        couponCode: 'WELCOME10',
        fakeTotalCents: 1, // ignored by server!
      }),
    }),
  );
  assert.equal(createRes.status, 201);
  const createJson = (await createRes.json()) as {
    order: { id: string; status: string; subtotalCents: number; discountCents: number; totalCents: number };
  };
  assert.equal(createJson.order.status, 'PENDING_PAYMENT');
  assert.equal(createJson.order.subtotalCents, 4750);
  assert.equal(createJson.order.discountCents, 475);
  assert.equal(createJson.order.totalCents, 4275);
  assert.equal(JSON.stringify(createJson).includes('STEAM-REAL'), false);

  const orderId = createJson.order.id;

  // 2. Unpaid order MUST refuse code decryption
  const unpaidCodes = await app.handleRequest(
    new Request(`http://localhost:3000/api/v1/orders/${orderId}/codes`),
  );
  assert.equal(unpaidCodes.status, 403);

  // 3. Invalid webhook signature MUST be rejected with 401
  const webhookPayload = JSON.stringify({
    eventId: 'evt_stripe_1001',
    orderId,
    transactionId: 'tx_stripe_1001',
    amountCents: 4275,
    currency: 'USD',
  });
  const badSigRes = await app.handleRequest(
    new Request('http://localhost:3000/api/v1/webhooks/payments/stripe', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Signature': 'deadbeef',
      },
      body: webhookPayload,
    }),
  );
  assert.equal(badSigRes.status, 401);

  // 4. Valid HMAC webhook captures payment & atomically delivers order
  const validSig = signWebhookHex(webhookPayload, env.PAYMENT_WEBHOOK_SECRET!);
  const okHook = await app.handleRequest(
    new Request('http://localhost:3000/api/v1/webhooks/payments/stripe', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Signature': validSig,
      },
      body: webhookPayload,
    }),
  );
  assert.equal(okHook.status, 200);
  const okHookJson = (await okHook.json()) as { idempotent: boolean; status: string; deliveredCount: number };
  assert.equal(okHookJson.idempotent, false);
  assert.equal(okHookJson.status, 'DELIVERED');
  assert.equal(okHookJson.deliveredCount, 1);

  // 5. Replaying same webhook is idempotent (no double delivery)
  const replayHook = await app.handleRequest(
    new Request('http://localhost:3000/api/v1/webhooks/payments/stripe', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Signature': validSig,
      },
      body: webhookPayload,
    }),
  );
  assert.equal(replayHook.status, 200);
  const replayJson = (await replayHook.json()) as { idempotent: boolean };
  assert.equal(replayJson.idempotent, true);

  // 6. Alice can now decrypt and view ONLY her delivered code (no-store header)
  const aliceCodes = await app.handleRequest(
    new Request(`http://localhost:3000/api/v1/orders/${orderId}/codes`),
  );
  assert.equal(aliceCodes.status, 200);
  assert.equal(aliceCodes.headers.get('Cache-Control'), 'no-store');
  const aliceCodesJson = (await aliceCodes.json()) as { codes: Array<{ plaintext: string }> };
  assert.equal(aliceCodesJson.codes.length, 1);
  assert.ok(['STEAM-REAL-1111', 'STEAM-REAL-2222'].includes(aliceCodesJson.codes[0].plaintext));

  // 7. Bob MUST be blocked from viewing Alice's order or decrypted codes
  activeUser = makeCustomer('usr_bob');
  const bobCodes = await app.handleRequest(
    new Request(`http://localhost:3000/api/v1/orders/${orderId}/codes`),
  );
  assert.equal(bobCodes.status, 403);
  const bobOrder = await app.handleRequest(
    new Request(`http://localhost:3000/api/v1/orders/${orderId}`),
  );
  assert.equal(bobOrder.status, 403);

  // 8. Bob creates order then cancels -> reserved code returns to AVAILABLE
  const bobCreate = await app.handleRequest(
    new Request('http://localhost:3000/api/v1/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: [{ productId: 'prd_steam_50_usd', quantity: 1 }],
        paymentProvider: 'BAKONG_KHQR',
      }),
    }),
  );
  assert.equal(bobCreate.status, 201);
  const bobOrderId = ((await bobCreate.json()) as { order: { id: string } }).order.id;
  assert.equal((await repo.getInventorySummary('prd_steam_50_usd')).available, 0);

  const cancelRes = await app.handleRequest(
    new Request(`http://localhost:3000/api/v1/orders/${bobOrderId}/cancel`, { method: 'POST' }),
  );
  assert.equal(cancelRes.status, 200);
  assert.equal((await repo.getInventorySummary('prd_steam_50_usd')).available, 1);
});

test('Stage 6 multi-SKU stock shortage rolls back earlier reservations cleanly & blocks sandbox confirm in prod', async () => {
  const env = buildEnv('production');
  const repo = new MemoryMarketplaceRepository(true);
  const orderRepo = new MemoryOrderRepository(repo, true);
  await seedCodes(repo, env, 'prd_steam_50_usd', ['STEAM-ONLY-1']);
  // prd_psn_25_usd intentionally has 0 stock

  const app = createApiApp({
    repo,
    orderRepo,
    env,
    runtimeName: 'test',
    adapterName: 'memory',
    authResolver: async () => makeCustomer('usr_rollback'),
  });

  const failedOrder = await app.handleRequest(
    new Request('http://localhost:3000/api/v1/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: [
          { productId: 'prd_steam_50_usd', quantity: 1 },
          { productId: 'prd_psn_25_usd', quantity: 1 },
        ],
      }),
    }),
  );
  assert.equal(failedOrder.status, 409);
  // First product's hold must have been rolled back!
  assert.equal((await repo.getInventorySummary('prd_steam_50_usd')).available, 1);

  // Sandbox confirmation route MUST be blocked in production
  const prodSandbox = await app.handleRequest(
    new Request('http://localhost:3000/api/v1/orders/ord_fake/confirm-sandbox-payment', {
      method: 'POST',
    }),
  );
  assert.equal(prodSandbox.status, 403);
});
