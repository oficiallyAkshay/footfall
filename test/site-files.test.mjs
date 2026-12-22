// site/ keeps no copy of a src/ file: the Pages workflow copies the bar files from src/ at deploy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { barFiles, copyBar } from '../scripts/site.mjs';

const root = new URL('..', import.meta.url);
const read = (rel) => fs.readFileSync(new URL(rel, root));

test('site/ in the repository holds no copy of a file of src/', () => {
  const tracked = spawnSync('git', ['ls-files', 'site'], { cwd: root, encoding: 'utf8' }).stdout.split('\n').filter(Boolean);
  const copies = tracked.filter((f) => fs.existsSync(new URL(`src/${f.slice('site/'.length)}`, root)));
  assert.deepEqual(copies, []);
});

test('the bar files are shell.js and every file it imports', () => {
  assert.deepEqual(barFiles(), ['core/contract.js', 'core/flip.js', 'widget/footer.js', 'widget/render.js', 'widget/shell.js', 'widget/themes.js']);
});

test('the copy writes each bar file byte for byte from src/', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'footfall-site-'));
  for (const rel of copyBar(dir)) assert.deepEqual(fs.readFileSync(path.join(dir, rel)), read(`src/${rel}`), rel);
});

test('the page loads the bar from the path the copy writes', () => {
  assert.match(read('site/index.html').toString(), /<script type="module" src="widget\/shell\.js"><\/script>/);
});

test('the Pages workflow copies the bar files before it uploads site/', () => {
  const wf = read('.github/workflows/pages.yml').toString();
  const copy = wf.indexOf('run: node scripts/site.mjs');
  assert.ok(copy > 0, 'no copy step');
  assert.ok(copy < wf.indexOf('actions/upload-pages-artifact'), 'copy runs after the upload');
});

test('a merge to main that changes the site, the bar files, the totals or this workflow deploys the site', () => {
  const wf = read('.github/workflows/pages.yml').toString();
  assert.equal(/^on:\n((?: .*\n)+)/m.exec(wf)[1], [
    '  schedule: [{cron: "47 4 * * 1"}]',
    '  push:',
    '    branches: [main]',
    '    paths:',
    "      - 'site/**'",
    "      - 'src/widget/**'",
    "      - 'src/core/contract.js'",
    "      - 'src/core/flip.js'",
    "      - 'scripts/site.mjs'",
    "      - 'src/totals.js'",
    "      - 'scripts/totals.mjs'",
    "      - 'totals.config.json'",
    "      - '.github/workflows/pages.yml'",
    '  workflow_dispatch:',
    '',
  ].join('\n'));
});

test('a merge that changes only the Pages workflow deploys the site', () => {
  const wf = read('.github/workflows/pages.yml').toString();
  assert.ok(wf.includes("      - '.github/workflows/pages.yml'\n"), 'the push paths leave out the workflow file');
});

test('every bar file is under a path that starts the Pages deploy', () => {
  const wf = read('.github/workflows/pages.yml').toString();
  for (const rel of barFiles()) assert.ok(rel.startsWith('widget/') || wf.includes(`- 'src/${rel}'`), rel);
});
