import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkObservations, observe } from '../../src/core/observation.js';

const ctx = { today: '2026-01-02' };

test('a source with one bad observation leaves seen empty', () => {
  const seen = new Set();
  const good = observe('github.stars', 3, 'count', ctx);
  const bad = observe('github.forks', -1, 'count', ctx);
  assert.throws(() => checkObservations([good, bad], { 'github.stars': 'count', 'github.forks': 'count' }, seen), { code: 'BAD_OBSERVATION' });
  assert.equal(seen.size, 0);
});

test('a passing list reserves its names and a repeat fails', () => {
  const seen = new Set();
  const declared = { 'github.stars': 'count' };
  checkObservations([observe('github.stars', 3, 'count', ctx)], declared, seen);
  assert.deepEqual([...seen], ['github.stars']);
  assert.throws(() => checkObservations([observe('github.stars', 3, 'count', ctx)], declared, seen), /two sources/);
  assert.throws(() => checkObservations([observe('github.stars', 1, 'count', ctx), observe('github.stars', 2, 'count', ctx)], declared, new Set()), /two sources/);
});

test('an as_of that is not a real day, or is after today, is BAD_OBSERVATION', () => {
  for (const as_of of ['2026-13-45', '2026-02-30', '2026-01-03']) {
    const o = observe('github.stars', 3, 'count', { today: as_of });
    assert.throws(() => checkObservations([o], { 'github.stars': 'count' }, new Set(), '2026-01-02'), { code: 'BAD_OBSERVATION' }, as_of);
  }
});
