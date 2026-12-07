import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateFlip, isFresh } from '../../src/core/flip.js';

const count = (value) => ({ kind: 'count', value });

test('under threshold shows the floor', () => {
  const r = evaluateFlip(count(49), 50, undefined, '2026-11-02');
  assert.deepEqual(r, { shown: false, display: '< 50' });
});

test('at threshold shows the real number', () => {
  const r = evaluateFlip(count(50), 50, undefined, '2026-11-02');
  assert.equal(r.display, '50');
  assert.equal(r.flipped_at, '2026-11-02');
});

test('zero shows the floor', () => {
  assert.equal(evaluateFlip(count(0), 1, undefined, '2026-11-02').display, '< 1');
});

test('flip is sticky: a count that falls under the threshold keeps its real number and its flip date', () => {
  const r = evaluateFlip(count(3), 50, '2026-10-01', '2026-11-02');
  assert.equal(r.display, '3');
  assert.equal(r.flipped_at, '2026-10-01');
});

test('floor shows no value', () => {
  const r = evaluateFlip(count(7), 50, undefined, '2026-11-02');
  assert.equal('value' in r, false);
  assert.doesNotMatch(JSON.stringify(r), /7/);
});

test('a label has no threshold', () => {
  assert.deepEqual(evaluateFlip({ kind: 'label', value: 'MIT' }, 50, undefined, '2026-11-02'), { shown: true, display: 'MIT', value: 'MIT' });
});

test('freshness follows stale_after_days', () => {
  assert.equal(isFresh('2026-10-26', 7, '2026-11-02'), true);
  assert.equal(isFresh('2026-10-25', 7, '2026-11-02'), false);
});
