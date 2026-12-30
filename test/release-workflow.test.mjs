// The one script step of the release workflow runs here against a stand-in `gh` that records what it was asked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const workflow = () => fs.readFileSync(new URL('../.github/workflows/release.yml', import.meta.url), 'utf8');
const script = () => /^( +)run: \|\n((?:\1 .*\n|\n)+)/m.exec(workflow())[2];
const SHA = 'a'.repeat(40);

// `tag` is the commit the version tag already sits on; null while there is no such tag.
function release({ ref = 'refs/heads/main', version = 'v1.0.0', tag = null } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'footfall-release-wf-'));
  const calls = path.join(dir, 'calls');
  const gh = `#!/bin/sh
echo "$*" >> "${calls}"
case "$2" in
  */matching-refs/*) echo ${tag ? 1 : 0} ;;
  */commits/tags/*) echo ${tag ?? ''} ;;
esac
`;
  fs.writeFileSync(path.join(dir, 'gh'), gh, { mode: 0o755 });
  const r = spawnSync('bash', ['-c', script()], {
    env: { PATH: `${dir}:${process.env.PATH}`, GITHUB_REF: ref, GITHUB_SHA: SHA, GITHUB_REPOSITORY: 'o/r', VERSION: version },
    encoding: 'utf8',
  });
  const asked = fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8') : '';
  return {
    status: r.status,
    released: asked.includes('release create'),
    deployed: asked.includes('workflow run pages.yml'),
    asked,
    output: r.stdout + r.stderr,
  };
}

test('a release is cut from main, at the commit the run is on', () => {
  for (const tag of [null, SHA]) {
    const r = release({ tag });
    assert.deepEqual([r.status, r.released], [0, true], r.output);
  }
});

// A release made with the built-in token starts no workflow by its event, so the job starts the Pages deploy itself.
test('a release starts the Pages deploy on main, after the release exists', () => {
  const r = release();
  assert.equal(r.status, 0, r.output);
  assert.ok(r.deployed, r.asked);
  assert.match(r.asked, /^workflow run pages\.yml\b.*--ref main$/m);
  assert.ok(r.asked.indexOf('release create') < r.asked.indexOf('workflow run pages.yml'), r.asked);
});

test('the release job may start a workflow', () => {
  const job = /^  release:\n((?: {4}.*\n|\n)+)/m.exec(workflow())[1];
  assert.match(job, /^ {4}permissions:\n(?: {6}.*\n)*? {6}actions: write$/m);
});

test('a run that releases nothing deploys nothing', () => {
  for (const opts of [{ ref: 'refs/heads/unreviewed' }, { tag: 'b'.repeat(40) }, { version: '1.0.0' }]) {
    const r = release(opts);
    assert.deepEqual([r.status, r.deployed], [1, false], JSON.stringify(opts));
  }
});

test('a run from another branch or a tag releases nothing', () => {
  for (const ref of ['refs/heads/unreviewed', 'refs/tags/v1.0.0']) {
    const r = release({ ref });
    assert.deepEqual([r.status, r.released], [1, false], ref);
  }
});

test('a version tag that sits on another commit releases nothing', () => {
  const r = release({ tag: 'b'.repeat(40) });
  assert.deepEqual([r.status, r.released], [1, false], r.output);
});

test('a version that is not of the form v1.0.0 releases nothing', () => {
  for (const version of ['--draft', '1.0.0', 'v1', 'v1.0.0" or true']) {
    const r = release({ version });
    assert.deepEqual([r.status, r.released], [1, false], version);
  }
});

test('the release job runs only when the run is on main', () => {
  assert.match(workflow(), /^  release:\n(?:    #.*\n)*    if: github\.ref == 'refs\/heads\/main'\n/m);
});

const code = (f) => fs.readFileSync(new URL(`../.github/workflows/${f}`, import.meta.url), 'utf8').split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');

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
  assert.match(code('release.yml'), /VERSION: \$\{\{ steps\.decide\.outputs\.next \}\}/);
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
