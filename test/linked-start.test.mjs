import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const scripts = fileURLToPath(new URL('../scripts/', import.meta.url));

function linked() {
  const dir = mkdtempSync(join(tmpdir(), 'linked start '));
  const link = join(dir, 'linked folder');
  symlinkSync(scripts, link);
  return { dir, link };
}

test('osv-new runs its main code when started through a linked folder with a space', () => {
  const { dir, link } = linked();
  const head = join(dir, 'head.json');
  const base = join(dir, 'base.json');
  const report = (id) => ({ results: id ? [{ packages: [{ package: { name: 'p', version: '1.0.0' }, vulnerabilities: [{ id }] }] }] : [] });
  writeFileSync(head, JSON.stringify(report('A')));
  writeFileSync(base, JSON.stringify(report()));
  const r = spawnSync(process.execPath, [join(link, 'osv-new.mjs'), head, base], { encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /A p@1\.0\.0/);
});

test('jscpd-summary runs its main code when started through a linked folder with a space', () => {
  const { dir, link } = linked();
  const file = join(dir, 'report.json');
  const at = (name) => ({ name, start: 1, end: 5 });
  writeFileSync(file, JSON.stringify({ duplicates: [{ lines: 5, firstFile: at('a.js'), secondFile: at('b.js') }] }));
  const r = spawnSync(process.execPath, [join(link, 'jscpd-summary.mjs'), file], { encoding: 'utf8' });
  assert.match(r.stdout, /^jscpd: 1 copies/);
});
