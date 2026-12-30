import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { isDate, todayDate } from '../../src/core/contract.js';

const files = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? files(join(d, f)) : [join(d, f)]));
const others = files('src').filter((f) => f.endsWith('.js') && f !== join('src', 'core', 'contract.js'));

test('the date rule is one helper', () => {
  assert.equal(isDate('2026-11-02'), true);
  assert.equal(isDate('2026-1-2'), false);
  assert.equal(isDate(20261102), false);
  assert.match(todayDate(), /^\d{4}-\d{2}-\d{2}$/);
});

test('no other source file repeats the date, metric or fresh rules', () => {
  for (const f of others) {
    const s = readFileSync(f, 'utf8');
    assert.ok(!s.includes('\\d{4}-\\d{2}-\\d{2}$'), `${f} repeats the date pattern`);
    assert.ok(!s.includes('toISOString().slice(0, 10)'), `${f} repeats today's date`);
    assert.ok(!s.includes('\\w[\\w-]*\\.'), `${f} repeats the metric pattern`);
    if (!f.endsWith('flip.js')) assert.ok(!/isFresh\(/.test(s), `${f} calls isFresh instead of isShown`);
  }
});
