import { test } from 'node:test';
import assert from 'node:assert/strict';
import { holes, added } from '../scripts/osv-new.mjs';
import { mkdtempSync, writeFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const report = (...ids) => ({ results: [{ packages: [{ package: { name: 'p', version: '1.0.0' }, vulnerabilities: ids.map((id) => ({ id })) }] }] });

test('only a hole that the base does not hold counts as new', () => {
  assert.deepEqual(added(holes(report('A', 'B')), holes(report('A'))), ['B p@1.0.0']);
  assert.deepEqual(added(holes(report('A')), holes(report('A', 'B'))), []);
  assert.deepEqual([...holes({})], []);
});

test('the script reports a new hole when run from a folder with a space', () => {
  const dir = mkdtempSync(join(tmpdir(), 'osv new '));
  const head = join(dir, 'head.json');
  const base = join(dir, 'base.json');
  writeFileSync(head, JSON.stringify(report('A')));
  writeFileSync(base, JSON.stringify(report()));
  const script = join(dir, 'osv-new.mjs');
  copyFileSync(fileURLToPath(new URL('../scripts/osv-new.mjs', import.meta.url)), script);
  copyFileSync(fileURLToPath(new URL('../scripts/is-main.mjs', import.meta.url)), join(dir, 'is-main.mjs'));
  const r = spawnSync(process.execPath, [script, head, base], { encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /A p@1\.0\.0/);
});
