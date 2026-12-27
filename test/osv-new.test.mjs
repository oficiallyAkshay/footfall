import { test } from 'node:test';
import assert from 'node:assert/strict';
import { holes, added } from '../scripts/osv-new.mjs';

const report = (...ids) => ({ results: [{ packages: [{ package: { name: 'p', version: '1.0.0' }, vulnerabilities: ids.map((id) => ({ id })) }] }] });

test('only a hole that the base does not hold counts as new', () => {
  assert.deepEqual(added(holes(report('A', 'B')), holes(report('A'))), ['B p@1.0.0']);
  assert.deepEqual(added(holes(report('A')), holes(report('A', 'B'))), []);
  assert.deepEqual([...holes({})], []);
});
