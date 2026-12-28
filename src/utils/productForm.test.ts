import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseOptionalCodesLines,
  parseUsdToCents,
  slugifyTitle,
  suggestSkuFromTitle,
} from './productForm.ts';

test('slugifyTitle normalizes spaces, punctuation, and trims hyphens', () => {
  assert.equal(slugifyTitle('Steam Wallet $50 Gift Card!'), 'steam-wallet-50-gift-card');
  assert.equal(slugifyTitle('  GTA VI — Pre-Order  '), 'gta-vi-pre-order');
  assert.equal(slugifyTitle(''), '');
});

test('suggestSkuFromTitle produces API-compliant uppercase SKUs', () => {
  assert.equal(suggestSkuFromTitle('Steam Wallet 50', 'us'), 'STEA-WALL-50-US');
  assert.equal(suggestSkuFromTitle('Xbox Game Pass Ultimate', 'GLOBAL'), 'XBOX-GAME-PASS-GLOBAL');
  assert.match(suggestSkuFromTitle('Minecraft Java & Bedrock', 'eu'), /^[A-Z0-9][A-Z0-9_-]{2,39}$/);
});

test('parseUsdToCents converts valid USD strings safely and rejects invalid values', () => {
  assert.equal(parseUsdToCents('49.99'), 4999);
  assert.equal(parseUsdToCents('10'), 1000);
  assert.equal(parseUsdToCents('0'), 0);
  assert.equal(parseUsdToCents('12.5'), 1250);
  assert.equal(parseUsdToCents('-5'), null);
  assert.equal(parseUsdToCents('12.345'), null);
  assert.equal(parseUsdToCents('abc'), null);
  assert.equal(parseUsdToCents(''), null);
});

test('parseOptionalCodesLines trims whitespace and skips blanks and comments', () => {
  const input = '  KEY-1111-AAAA  \n\n# comment\nabc\n  KEY-2222-BBBB\r\n';
  assert.deepEqual(parseOptionalCodesLines(input), ['KEY-1111-AAAA', 'KEY-2222-BBBB']);
});
