import assert from 'node:assert/strict';
import test from 'node:test';
import { createApiApp } from '../src/app.ts';
import { MemoryAuthRepository } from '../src/auth/store.ts';
import {
  computeAverageRating,
  validateCreateTicketInput,
  validateReviewInput,
  validateSandboxTopupCents,
} from '../src/customer.ts';
import {
  computeCodeFingerprint,
  encryptDigitalCode,
  generateRandomKeyBase64Url,
} from '../src/crypto.ts';
import { MemoryCustomerRepository } from '../src/db/customerRepository.ts';
import { MemoryMarketplaceRepository } from '../src/db/memoryRepository.ts';
import { MemoryOrderRepository } from '../src/db/ordersRepository.ts';
import type { WorkerEnv } from '../src/types.ts';

function buildEnv(environment: 'development' | 'production' = 'development'): WorkerEnv {
  return {
    ENVIRONMENT: environment,
    API_VERSION: 'v1',
    ALLOWED_ORIGINS: 'http://localhost:3000',
    CODE_ENCRYPTION_KEY: generateRandomKeyBase64Url(32),
    CODE_HMAC_KEY: generateRandomKeyBase64Url(32),
    SESSION_SIGNING_SECRET: generateRandomKeyBase64Url(32),
    PAYMENT_WEBHOOK_SECRET: generateRandomKeyBase64Url(32),
    ACCESS_COOKIE_NAME: 'nk_session',
  };
}

async function seedSteamCodes(repo: MemoryMarketplaceRepository, env: WorkerEnv, count: number) {
  const items = await Promise.all(
    Array.from({ length: count }, async (_, i) => {
      const code = `STM50-WALLET-${String(i + 1).padStart(4, '0')}`;
      return {
        encrypted: await encryptDigitalCode(code, env.CODE_ENCRYPTION_KEY!, 1),
        fingerprint: await computeCodeFingerprint(code, env.CODE_HMAC_KEY!),
      };
    }),
  );
  await repo.importDigitalCodes({
    productId: 'prd_steam_50_usd',
    importedBy: 'test_seed',
    source: 'MANUAL',
    items,
  });
}

async function registerUser(
  app: ReturnType<typeof createApiApp>,
  username: string,
  email: string,
  password: string,
): Promise<string> {
  const res = await app.handleRequest(
    new Request('http://localhost:3000/api/v1/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:3000' },
      body: JSON.stringify({ username, email, password }),
    }),
  );
  assert.equal(res.status, 201);
  const setCookie = res.headers.get('Set-Cookie') ?? '';
  const tokenPair = setCookie.split(';')[0];
  assert.ok(tokenPair.includes('='));
  return tokenPair;
}

test('Stage 7 pure validators enforce top-up range, review rules, ticket fields, and rating average', () => {
  assert.equal(validateSandboxTopupCents(2500), 2500);
  assert.throws(() => validateSandboxTopupCents(50));
  assert.throws(() => validateSandboxTopupCents(200_000));
  assert.throws(() => validateSandboxTopupCents(12.5));

  const rev = validateReviewInput({
    productId: 'prd_steam_50_usd',
    rating: 5,
    comment: 'Instant encrypted delivery!',
  });
  assert.equal(rev.rating, 5);
  assert.throws(() => validateReviewInput({ productId: 'prd_1', rating: 6, comment: 'Too high' }));
  assert.throws(() => validateReviewInput({ productId: 'prd_1', rating: 4, comment: 'ok' }));

  const tkt = validateCreateTicketInput({
    subject: 'Order help',
    priority: 'high',
    message: 'Need assistance checking my key delivery.',
  });
  assert.equal(tkt.priority, 'HIGH');
  assert.throws(() =>
    validateCreateTicketInput({ subject: 'Hi', priority: 'INVALID', message: 'bad' }),
  );

  assert.deepEqual(computeAverageRating([]), { average: 0, count: 0 });
  assert.deepEqual(computeAverageRating([{ rating: 5 }, { rating: 4 }, { rating: 4 }]), {
    average: 4.3,
    count: 3,
  });
});

test('Stage 7 concurrent wallet debits never overdraft and idempotency prevents double credits', async () => {
  const customerRepo = new MemoryCustomerRepository();
  const top1 = await customerRepo.applyWalletEntry({
    userId: 'usr_race',
    entryType: 'DEPOSIT',
    amountCents: 5000,
    referenceType: 'test',
    referenceId: 'dep_1',
    idempotencyKey: 'idem_dep_1',
    actorId: 'usr_race',
  });
  assert.equal(top1.wallet.balanceCents, 5000);
  assert.equal(top1.replayed, false);

  // Replaying same idempotencyKey must NOT double credit
  const topReplay = await customerRepo.applyWalletEntry({
    userId: 'usr_race',
    entryType: 'DEPOSIT',
    amountCents: 5000,
    referenceType: 'test',
    referenceId: 'dep_1',
    idempotencyKey: 'idem_dep_1',
    actorId: 'usr_race',
  });
  assert.equal(topReplay.wallet.balanceCents, 5000);
  assert.equal(topReplay.replayed, true);

  // Fire 5 simultaneous $20 debits against a $50 balance -> at most 2 can succeed!
  const results = await Promise.allSettled(
    Array.from({ length: 5 }, (_, i) =>
      customerRepo.applyWalletEntry({
        userId: 'usr_race',
        entryType: 'PURCHASE',
        amountCents: -2000,
        referenceType: 'order',
        referenceId: `ord_${i}`,
        idempotencyKey: `idem_spend_${i}`,
        actorId: 'usr_race',
      }),
    ),
  );
  const succeeded = results.filter((r) => r.status === 'fulfilled').length;
  const failed = results.filter((r) => r.status === 'rejected').length;
  assert.equal(succeeded, 2);
  assert.equal(failed, 3);

  const finalWallet = await customerRepo.getOrCreateWallet('usr_race');
  assert.equal(finalWallet.balanceCents, 1000);
});

test('Stage 7 end-to-end: referrals, atomic wallet checkout, verified reviews, wishlist & ticket isolation', async () => {
  const env = buildEnv('development');
  const repo = new MemoryMarketplaceRepository(true);
  const authRepo = new MemoryAuthRepository();
  const orderRepo = new MemoryOrderRepository(repo, true);
  const customerRepo = new MemoryCustomerRepository();
  await seedSteamCodes(repo, env, 3);

  const app = createApiApp({
    repo,
    authRepo,
    orderRepo,
    customerRepo,
    env,
    runtimeName: 'test',
    adapterName: 'memory',
  });

  const aliceCookie = await registerUser(app, 'alice_s7', 'alice_s7@novakey.test', 'AlicePass123!');
  const bobCookie = await registerUser(app, 'bob_s7', 'bob_s7@novakey.test', 'BobPass123!');

  // 1. Alice gets referral code
  const aliceRefRes = await app.handleRequest(
    new Request('http://localhost:3000/api/v1/customer/referrals', {
      headers: { Cookie: aliceCookie },
    }),
  );
  assert.equal(aliceRefRes.status, 200);
  const aliceRefJson = (await aliceRefRes.json()) as { referral: { code: string } };
  const aliceCode = aliceRefJson.referral.code;

  // Alice cannot redeem her own code
  const selfRefRes = await app.handleRequest(
    new Request('http://localhost:3000/api/v1/customer/referrals/apply', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:3000',
        Cookie: aliceCookie,
      },
      body: JSON.stringify({ code: aliceCode }),
    }),
  );
  assert.equal(selfRefRes.status, 400);

  // Bob redeems Alice's code -> both get $2.00 (200 cents)
  const bobRefRes = await app.handleRequest(
    new Request('http://localhost:3000/api/v1/customer/referrals/apply', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:3000',
        Cookie: bobCookie,
      },
      body: JSON.stringify({ code: aliceCode }),
    }),
  );
  assert.equal(bobRefRes.status, 200);
  const bobRefJson = (await bobRefRes.json()) as {
    bonusCreditedCents: number;
    wallet: { balanceCents: number };
  };
  assert.equal(bobRefJson.bonusCreditedCents, 200);
  assert.equal(bobRefJson.wallet.balanceCents, 200);

  // Bob cannot redeem twice
  const bobRefAgain = await app.handleRequest(
    new Request('http://localhost:3000/api/v1/customer/referrals/apply', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:3000',
        Cookie: bobCookie,
      },
      body: JSON.stringify({ code: aliceCode }),
    }),
  );
  assert.equal(bobRefAgain.status, 409);

  // 2. Bob reserves a $47.50 Steam card
  const orderRes = await app.handleRequest(
    new Request('http://localhost:3000/api/v1/orders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:3000',
        Cookie: bobCookie,
      },
      body: JSON.stringify({
        items: [{ productId: 'prd_steam_50_usd', quantity: 1 }],
        paymentProvider: 'WALLET',
      }),
    }),
  );
  assert.equal(orderRes.status, 201);
  const orderJson = (await orderRes.json()) as { order: { id: string; totalCents: number } };
  assert.equal(orderJson.order.totalCents, 4750);

  // Wallet payment fails with 409 while Bob only has $2.00
  const lowPayRes = await app.handleRequest(
    new Request(`http://localhost:3000/api/v1/orders/${orderJson.order.id}/pay-with-wallet`, {
      method: 'POST',
      headers: { Origin: 'http://localhost:3000', Cookie: bobCookie },
    }),
  );
  assert.equal(lowPayRes.status, 409);

  // Bob tops up $50.00 -> balance becomes $52.00
  const topupRes = await app.handleRequest(
    new Request('http://localhost:3000/api/v1/customer/wallet/sandbox-topup', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:3000',
        Cookie: bobCookie,
      },
      body: JSON.stringify({ amountCents: 5000, idempotencyKey: 'bob_top_1' }),
    }),
  );
  assert.equal(topupRes.status, 200);

  // Atomic wallet payment succeeds -> DELIVERED, remaining balance $4.50 (450 cents)
  const payRes = await app.handleRequest(
    new Request(`http://localhost:3000/api/v1/orders/${orderJson.order.id}/pay-with-wallet`, {
      method: 'POST',
      headers: { Origin: 'http://localhost:3000', Cookie: bobCookie },
    }),
  );
  assert.equal(payRes.status, 200);
  const payJson = (await payRes.json()) as { status: string; walletBalanceCents: number };
  assert.equal(payJson.status, 'DELIVERED');
  assert.equal(payJson.walletBalanceCents, 450);

  // Decrypting Bob's delivered code works
  const codeRes = await app.handleRequest(
    new Request(`http://localhost:3000/api/v1/orders/${orderJson.order.id}/codes`, {
      headers: { Cookie: bobCookie },
    }),
  );
  assert.equal(codeRes.status, 200);
  const codeJson = (await codeRes.json()) as { codes: Array<{ plaintext: string }> };
  assert.match(codeJson.codes[0].plaintext, /^STM50-WALLET-/);

  // 3. Verified reviews: Alice did NOT buy (false), Bob DID buy (true)
  const aliceRevRes = await app.handleRequest(
    new Request('http://localhost:3000/api/v1/customer/reviews', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:3000',
        Cookie: aliceCookie,
      },
      body: JSON.stringify({ productId: 'prd_steam_50_usd', rating: 4, comment: 'Great storefront.' }),
    }),
  );
  assert.equal(aliceRevRes.status, 201);
  assert.equal(((await aliceRevRes.json()) as { review: { verifiedPurchase: boolean } }).review.verifiedPurchase, false);

  const bobRevRes = await app.handleRequest(
    new Request('http://localhost:3000/api/v1/customer/reviews', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:3000',
        Cookie: bobCookie,
      },
      body: JSON.stringify({ productId: 'prd_steam_50_usd', rating: 5, comment: 'Key worked immediately!' }),
    }),
  );
  assert.equal(bobRevRes.status, 201);
  assert.equal(((await bobRevRes.json()) as { review: { verifiedPurchase: boolean } }).review.verifiedPurchase, true);

  // Public product reviews hide userId and return accurate average (4.5)
  const pubRevRes = await app.handleRequest(
    new Request('http://localhost:3000/api/v1/store/products/prd_steam_50_usd/reviews'),
  );
  const pubRevJson = (await pubRevRes.json()) as {
    averageRating: number;
    total: number;
    items: Array<Record<string, unknown>>;
  };
  assert.equal(pubRevJson.total, 2);
  assert.equal(pubRevJson.averageRating, 4.5);
  assert.equal(pubRevJson.items[0].userId, undefined);

  // 4. Wishlist isolation
  await app.handleRequest(
    new Request('http://localhost:3000/api/v1/customer/wishlist/prd_workstation_pro', {
      method: 'POST',
      headers: { Origin: 'http://localhost:3000', Cookie: bobCookie },
    }),
  );
  const aliceWl = await app.handleRequest(
    new Request('http://localhost:3000/api/v1/customer/wishlist', {
      headers: { Cookie: aliceCookie },
    }),
  );
  assert.equal(((await aliceWl.json()) as { items: unknown[] }).items.length, 0);

  // 5. Support ticket isolation
  const tktRes = await app.handleRequest(
    new Request('http://localhost:3000/api/v1/customer/tickets', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:3000',
        Cookie: bobCookie,
      },
      body: JSON.stringify({
        subject: 'Question on region',
        priority: 'NORMAL',
        message: 'Does this Steam wallet card work in US?',
      }),
    }),
  );
  assert.equal(tktRes.status, 201);
  const ticketId = ((await tktRes.json()) as { ticket: { id: string } }).ticket.id;

  const aliceHijack = await app.handleRequest(
    new Request(`http://localhost:3000/api/v1/customer/tickets/${ticketId}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:3000',
        Cookie: aliceCookie,
      },
      body: JSON.stringify({ body: 'Attempting cross-user ticket reply' }),
    }),
  );
  assert.equal(aliceHijack.status, 403);
});

test('Stage 7 blocks sandbox wallet top-up in production', async () => {
  const env = buildEnv('production');
  const app = createApiApp({
    repo: new MemoryMarketplaceRepository(true),
    authRepo: new MemoryAuthRepository(),
    orderRepo: new MemoryOrderRepository(new MemoryMarketplaceRepository(true), true),
    customerRepo: new MemoryCustomerRepository(),
    env,
    runtimeName: 'test',
    adapterName: 'memory',
  });

  const res = await app.handleRequest(
    new Request('http://localhost:3000/api/v1/customer/wallet/sandbox-topup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:3000' },
      body: JSON.stringify({ amountCents: 5000 }),
    }),
  );
  assert.equal(res.status, 403);
});
