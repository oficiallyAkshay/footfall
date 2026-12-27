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
