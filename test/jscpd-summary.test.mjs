import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarize } from '../scripts/jscpd-summary.mjs';
import { mkdtempSync, writeFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const dup = (a, b) => ({ lines: 5, firstFile: { name: a, start: 1, end: 5 }, secondFile: { name: b, start: 9, end: 13 } });

test('a copy that touches a changed file is listed first and marked new', () => {
  const out = summarize({ duplicates: [dup('a.js', 'b.js'), dup('c.js', 'd.js')] }, ['d.js']).split('\n');
  assert.equal(out[0], 'jscpd: 2 copies (a warning only)');
  assert.match(out[1], /^- NEW 5 lines: `c\.js:1-5` and `d\.js:9-13`$/);
  assert.match(out[2], /^- 5 lines: `a\.js:1-5`/);
});

test('the script prints its summary when run from a folder with a space', () => {
  const dir = mkdtempSync(join(tmpdir(), 'jscpd sum '));
  const report = join(dir, 'report.json');
  writeFileSync(report, JSON.stringify({ duplicates: [dup('a.js', 'b.js')] }));
  const script = join(dir, 'jscpd-summary.mjs');
  copyFileSync(fileURLToPath(new URL('../scripts/jscpd-summary.mjs', import.meta.url)), script);
  copyFileSync(fileURLToPath(new URL('../scripts/is-main.mjs', import.meta.url)), join(dir, 'is-main.mjs'));
  const r = spawnSync(process.execPath, [script, report], { encoding: 'utf8' });
  assert.match(r.stdout, /^jscpd: 1 copies/);
});
