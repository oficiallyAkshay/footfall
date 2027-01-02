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
  assert.deepEqual(barFiles(), ['core/contract.js', 'core/flip.js', 'widget/footer.js', 'widget/impact.js', 'widget/render.js', 'widget/shell.js', 'widget/themes.js']);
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

test('the page head has a share card, a canonical address and a tab icon', () => {
  const head = /<head>([\s\S]*?)<\/head>/.exec(read('site/index.html').toString())[1];
  for (const p of ['og:title', 'og:description', 'og:image', 'og:url']) assert.match(head, new RegExp(`<meta property="${p}" content="[^"]+">`), p);
  assert.match(head, /<meta name="twitter:card" content="summary_large_image">/);
  assert.match(head, /<link rel="canonical" href="https:\/\/[^"]+\/">/);
  assert.match(head, /<link rel="icon" href="favicon\.svg" type="image\/svg\+xml">/);
  const image = /<meta property="og:image" content="https:\/\/[^/]+\/footfall\/([^"]+)">/.exec(head);
  assert.ok(image && fs.existsSync(new URL(`site/${image[1]}`, root)), 'the share image is a file of site/');
});

test('site/ holds the tab icon and the sitemap as plain text files', () => {
  assert.match(read('site/favicon.svg').toString(), /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(read('site/sitemap.txt').toString(), /^https:\/\/\S+\/\n$/);
  assert.ok(!fs.existsSync(new URL('site/favicon.ico', root)) && !fs.existsSync(new URL('site/sitemap.xml', root)));
  assert.ok(!fs.existsSync(new URL('.github/spillproof.json', root)), 'no per-repository exception');
});

test('step 01 names the workflow and the token, and Get started opens the setup section', () => {
  const page = read('site/index.html').toString();
  assert.match(page, /<p class="n">01<\/p><h3>[^<]*<\/h3><p class="grey">[^<]*workflow[^<]*token[^<]*footfall\.config\.json[^<]*bar files[^<]*<\/p>/);
  assert.match(/<p class="n">01<\/p><h3>([^<]*)<\/h3>/.exec(page)[1], /workflow.*token.*config.*bar/i);
  assert.match(page, /<a class="pill solid" href="https:\/\/github\.com\/[^"]+#set-it-up">Set it up in your repository<\/a>/);
  assert.match(read('README.md').toString(), /^## Set it up$/m);
});
