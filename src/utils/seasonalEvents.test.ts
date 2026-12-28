import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SEASONAL_EVENTS,
  getSeasonalEventById,
  isSeasonalEventId,
} from './seasonalEvents';

test('includes Christmas, Halloween, Chinese New Year, Khmer New Year, and Black Friday events', () => {
  const ids = new Set(SEASONAL_EVENTS.map((e) => e.id));
  assert.ok(ids.has('christmas'));
  assert.ok(ids.has('halloween'));
  assert.ok(ids.has('chinese_new_year'));
  assert.ok(ids.has('khmer_new_year'));
  assert.ok(ids.has('black_friday'));
  assert.ok(ids.has('default'));
});

test('every seasonal event provides exactly 4 hero cards and a backdrop image', () => {
  for (const ev of SEASONAL_EVENTS) {
    assert.equal(ev.cards.length, 4, `${ev.id} should have 4 hero cards`);
    assert.ok(
      ev.backdropUrl.startsWith('/src/assets/images/') ||
        ev.backdropUrl.startsWith('/assets/real/'),
      `${ev.id} needs local backdrop`,
    );
    assert.ok(ev.promoStrip.highlight.length > 0);
  }
});

test('isSeasonalEventId and getSeasonalEventById handle valid and unknown ids safely', () => {
  assert.equal(isSeasonalEventId('khmer_new_year'), true);
  assert.equal(isSeasonalEventId('unknown_holiday'), false);
  assert.equal(getSeasonalEventById('black_friday').id, 'black_friday');
  assert.equal(getSeasonalEventById('does-not-exist').id, 'christmas');
});
