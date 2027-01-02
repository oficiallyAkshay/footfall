// The release workflow hands the release to Shipsheet and keeps the due rule and the Pages start.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const workflow = () => fs.readFileSync(new URL('../.github/workflows/release.yml', import.meta.url), 'utf8');
const SHIPSHEET = /uses: outcome-factory\/shipsheet@[0-9a-f]{40}\b/;

const code = (f) => fs.readFileSync(new URL(`../.github/workflows/${f}`, import.meta.url), 'utf8').split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');

test('the release is made by one Shipsheet step, in release mode, only when a release is due', () => {
  const w = code('release.yml');
  assert.equal(w.match(new RegExp(SHIPSHEET, 'g')).length, 1);
  assert.match(w, /- name: Release with Shipsheet\n {8}if: steps\.decide\.outputs\.due == 'true'\n {8}uses: outcome-factory\/shipsheet@[0-9a-f]{40}.*\n {8}with:\n {10}mode: release/);
});

test('no second release step is left', () => {
  assert.doesNotMatch(code('release.yml'), /release create|generate-notes/);
});

test('the Pages deploy starts on main after the release step, when a release is due', () => {
  const w = code('release.yml');
  assert.match(w, /if: steps\.decide\.outputs\.due == 'true'\n {8}env:\n {10}GH_TOKEN: .*\n {8}run: gh workflow run pages\.yml --repo "\$GITHUB_REPOSITORY" --ref main/);
  assert.ok(w.indexOf('shipsheet@') < w.indexOf('workflow run pages.yml'));
});

test('the release job may start a workflow', () => {
  const job = /^  release:\n((?: {4}.*\n|\n)+)/m.exec(workflow())[1];
  assert.match(job, /^ {4}permissions:\n(?: {6}.*\n)*? {6}actions: write$/m);
});

test('the release job runs only when the run is on main', () => {
  assert.match(workflow(), /^  release:\n(?:    #.*\n)*    if: github\.ref == 'refs\/heads\/main'\n/m);
});

test('the Shipsheet check runs on a pull request, makes no release and is pinned to a full commit', () => {
  const w = code('shipsheet.yml');
  assert.match(w, /^on:\n {2}pull_request:$/m);
  assert.match(w, /mode: check/);
  assert.doesNotMatch(w, /mode: release|contents: write/);
  assert.match(w, SHIPSHEET);
});

test('a push to main starts the release, a start by hand stays, and no schedule starts or holds it', () => {
  const on = /^on:\n((?: {2}.*\n|\n)+)/m.exec(code('release.yml'))[1];
  assert.match(on, /^ {2}push:\n {4}branches: \[main\]$/m);
  assert.match(on, /^ {2}workflow_dispatch:$/m);
  assert.doesNotMatch(code('release.yml'), /schedule|cron/);
});

test('two runs never overlap, and the release step runs only when the decision says one is due', () => {
  assert.match(code('release.yml'), /^concurrency:\n {2}group: release\n {2}cancel-in-progress: false$/m);
  assert.match(code('release.yml'), /run: node scripts\/release-due\.mjs/);
  assert.match(code('release.yml'), /if: steps\.decide\.outputs\.due == 'true'/);
});

test('the pull request check is one job named release due, runs on a pull request and takes no write access', () => {
  const w = code('release-due.yml');
  assert.match(w, /^on:\n {2}pull_request:$/m);
  assert.match(w, /^permissions:\n {2}contents: read$/m);
  assert.match(w, /^ {2}release-due:\n {4}name: release due\n/m);
  assert.equal(w.split(/^jobs:$/m)[1].match(/^ {2}[\w-]+:$/gm).length, 1);
  assert.match(w, /run: node scripts\/release-due\.mjs/);
  assert.doesNotMatch(w, /write|schedule/);
});
