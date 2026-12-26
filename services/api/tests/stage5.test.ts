import assert from 'node:assert/strict';
import test from 'node:test';
import { createApiApp } from '../src/app.ts';
import { MemoryMarketplaceRepository } from '../src/db/memoryRepository.ts';
import {
  buildInventoryCsvSafeCell,
  parseCodeCsv,
  parseCodeLines,
} from '../src/inventory.ts';
import { resolvePermissions } from '../src/rbac.ts';
import type { AuthContext, RoleName, WorkerEnv } from '../src/types.ts';

function buildTestEnv(): WorkerEnv {
  return {
    ENVIRONMENT: 'test',
    API_VERSION: 'v1',
    CODE_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64url'),
    CODE_HMAC_KEY: Buffer.alloc(32, 9).toString('base64url'),
    ALLOWED_ORIGINS: 'http://localhost:3000',
  };
}

function makeAuth(role: RoleName, mfaVerified: boolean): AuthContext {
  return {
    userId: `usr_${role.toLowerCase()}`,
    email: `${role.toLowerCase()}@novakey.test`,
    roles: [role],
    permissions: resolvePermissions([role]),
    audience: role === 'CUSTOMER' ? 'STORE' : 'ADMIN',
    sessionId: `ses_${role.toLowerCase()}`,
    mfaVerified,
    stepUpUntil: mfaVerified ? new Date(Date.now() + 600_000).toISOString() : null,
  };
}

test('parseCodeLines trims, skips comments/blank lines, flags short codes, and counts duplicates', () => {
  const input = [
    '# batch header comment',
    '  STM-AAA-1111  ',
    '',
    'stm-aaa-1111',
    'AB',
    'STM-BBB-2222',
  ].join('\n');

  const parsed = parseCodeLines(input);
  assert.equal(parsed.codes.length, 3);
  assert.equal(parsed.inBatchDuplicates, 1);
  assert.equal(parsed.invalidRows.length, 1);
  assert.equal(parsed.invalidRows[0].line, 5);
});

test('parseCodeCsv detects header column, strips BOM, parses quoted values, and skips empty rows', () => {
  const csv = [
    '\uFEFFnote,license_key,region',
    '"Starter pack","KEY-1000-ALPHA",US',
    '"Duplicate entry","key-1000-alpha",US',
    '"Missing key","",US',
    '"Too short","XY",US',
    '"Second valid","KEY-2000-BETA",GLOBAL',
  ].join('\r\n');

  const parsed = parseCodeCsv(csv);
  assert.equal(parsed.headerSkipped, true);
  assert.equal(parsed.codes.length, 3);
  assert.deepEqual(parsed.codes, ['KEY-1000-ALPHA', 'key-1000-alpha', 'KEY-2000-BETA']);
  assert.equal(parsed.inBatchDuplicates, 1);
  assert.equal(parsed.invalidRows.length, 2);
});

test('buildInventoryCsvSafeCell neutralizes spreadsheet formula injection', () => {
  assert.equal(buildInventoryCsvSafeCell('=CMD|calc'), "'=CMD|calc");
  assert.equal(buildInventoryCsvSafeCell('+1+1'), "'+1+1");
  assert.equal(buildInventoryCsvSafeCell('-2+3'), "'-2+3");
  assert.equal(buildInventoryCsvSafeCell('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(buildInventoryCsvSafeCell('normal, value'), '"normal, value"');
});

test('Stage 5 inventory endpoints enforce RBAC and staff MFA', async () => {
  const repo = new MemoryMarketplaceRepository(true);
  let activeAuth: AuthContext | null = null;
  const app = createApiApp({
    repo,
    env: buildTestEnv(),
    runtimeName: 'test',
    adapterName: 'memory',
    authResolver: async () => activeAuth,
  });

  // Unauthenticated -> 401
  const res401 = await app.handleRequest(new Request('http://localhost:3000/api/v1/admin/inventory'));
  assert.equal(res401.status, 401);

  // Customer -> 403
  activeAuth = makeAuth('CUSTOMER', false);
  const resCustomer = await app.handleRequest(new Request('http://localhost:3000/api/v1/admin/inventory'));
  assert.equal(resCustomer.status, 403);

  // Product Admin without MFA -> 403 MFA_REQUIRED
  activeAuth = makeAuth('PRODUCT_ADMIN', false);
  const resNoMfa = await app.handleRequest(new Request('http://localhost:3000/api/v1/admin/inventory'));
  assert.equal(resNoMfa.status, 403);
  const bodyNoMfa = (await resNoMfa.json()) as { error: { code: string } };
  assert.equal(bodyNoMfa.error.code, 'MFA_REQUIRED');
});

test('Stage 5 bulk CSV import, metadata privacy, product update, release, and revoke lifecycle', async () => {
  const repo = new MemoryMarketplaceRepository(true);
  const app = createApiApp({
    repo,
    env: buildTestEnv(),
    runtimeName: 'test',
    adapterName: 'memory',
    authResolver: async () => makeAuth('PRODUCT_ADMIN', true),
  });

  // 1. Bulk CSV import with duplicate + invalid row
  const csvBody = [
    'code,notes',
    'NVK-CSV-0001,first',
    'nvk-csv-0001,duplicate case-insensitive',
    'NVK-CSV-0002,second',
    'x,invalid short',
  ].join('\n');

  const importRes = await app.handleRequest(
    new Request('http://localhost:3000/api/v1/admin/codes/import-bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        productId: 'prd_steam_50_usd',
        source: 'CSV',
        rawText: csvBody,
      }),
    }),
  );
  assert.equal(importRes.status, 201);
  const importData = (await importRes.json()) as {
    batch: { insertedCount: number; duplicateCount: number; stockAvailable: number };
    invalidRows: Array<{ line: number; reason: string }>;
    headerSkipped: boolean;
  };
  assert.equal(importData.headerSkipped, true);
  assert.equal(importData.batch.insertedCount, 2);
  assert.equal(importData.batch.duplicateCount, 1);
  assert.equal(importData.batch.stockAvailable, 2);
  assert.equal(importData.invalidRows.length, 1);

  // 2. Metadata listing NEVER leaks ciphertext, IV, authTag, or plaintext
  const metaRes = await app.handleRequest(
    new Request('http://localhost:3000/api/v1/admin/inventory/prd_steam_50_usd/codes'),
  );
  assert.equal(metaRes.status, 200);
  const metaData = (await metaRes.json()) as {
    items: Array<Record<string, unknown>>;
    total: number;
  };
  assert.equal(metaData.total, 2);
  for (const row of metaData.items) {
    assert.equal('codeCiphertext' in row, false);
    assert.equal('codeIv' in row, false);
    assert.equal('codeAuthTag' in row, false);
    assert.equal('codeFingerprint' in row, false);
    assert.equal(typeof row.fingerprintSuffix, 'string');
    assert.equal((row.fingerprintSuffix as string).length, 8);
  }
  const rawMetaText = JSON.stringify(metaData);
  assert.equal(rawMetaText.includes('NVK-CSV-0001'), false);
  assert.equal(rawMetaText.includes('NVK-CSV-0002'), false);

  // 3. Batch history recorded
  const batchRes = await app.handleRequest(
    new Request('http://localhost:3000/api/v1/admin/inventory/batches?productId=prd_steam_50_usd'),
  );
  assert.equal(batchRes.status, 200);
  const batchData = (await batchRes.json()) as { items: Array<{ source: string; insertedCount: number }> };
  assert.equal(batchData.items.length, 1);
  assert.equal(batchData.items[0].source, 'CSV');
  assert.equal(batchData.items[0].insertedCount, 2);

  // 4. Reserve 1 code, then release it back to AVAILABLE
  const reservation = await repo.reserveDigitalCodes('ord_stage5_1', 'prd_steam_50_usd', 1, 600);
  const reservedCodeId = reservation.reservedCodeIds[0];
  const releaseRes = await app.handleRequest(
    new Request(`http://localhost:3000/api/v1/admin/codes/${reservedCodeId}/release`, {
      method: 'POST',
    }),
  );
  assert.equal(releaseRes.status, 200);
  const releaseData = (await releaseRes.json()) as { code: { status: string } };
  assert.equal(releaseData.code.status, 'AVAILABLE');

  // 5. Revoke code and verify stock decrements from 2 -> 1
  const revokeRes = await app.handleRequest(
    new Request(`http://localhost:3000/api/v1/admin/codes/${reservedCodeId}/revoke`, {
      method: 'POST',
    }),
  );
  assert.equal(revokeRes.status, 200);
  const summaryAfterRevoke = await repo.getInventorySummary('prd_steam_50_usd');
  assert.equal(summaryAfterRevoke.available, 1);
  assert.equal(summaryAfterRevoke.revoked, 1);

  // 6. Product update works and rejects discount > price
  const badPatch = await app.handleRequest(
    new Request('http://localhost:3000/api/v1/admin/products/prd_steam_50_usd', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ priceCents: 1000, discountCents: 2000 }),
    }),
  );
  assert.equal(badPatch.status, 400);

  const okPatch = await app.handleRequest(
    new Request('http://localhost:3000/api/v1/admin/products/prd_steam_50_usd', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ priceCents: 5200, discountCents: 400, isFlashSale: true }),
    }),
  );
  assert.equal(okPatch.status, 200);
  const okPatchData = (await okPatch.json()) as { item: { priceCents: number; discountCents: number } };
  assert.equal(okPatchData.item.priceCents, 5200);
  assert.equal(okPatchData.item.discountCents, 400);

  // 7. Inventory overview aggregates across all seeded products
  const overviewRes = await app.handleRequest(
    new Request('http://localhost:3000/api/v1/admin/inventory'),
  );
  assert.equal(overviewRes.status, 200);
  const overviewData = (await overviewRes.json()) as {
    totals: { available: number; revoked: number; lowStockCount: number };
    items: Array<{ product: { id: string } }>;
  };
  assert.equal(overviewData.totals.available, 1);
  assert.equal(overviewData.totals.revoked, 1);
  assert.ok(overviewData.items.length >= 6);

  // 8. Verify audit logs recorded Stage 5 mutations
  const logs = await repo.listAuditLogs(20);
  const actions = logs.map((l) => l.action);
  assert.ok(actions.includes('DIGITAL_CODES_IMPORTED_BULK'));
  assert.ok(actions.includes('DIGITAL_CODE_RESERVATION_RELEASED'));
  assert.ok(actions.includes('DIGITAL_CODE_REVOKED'));
  assert.ok(actions.includes('PRODUCT_UPDATED'));
});
