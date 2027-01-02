// The release decision runs against real git repositories: a change users run is due, a change of words, tests or CI is not.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { decide, runsForUsers, newestTag, nextVersion } from '../scripts/release-due.mjs';

function repo() {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'footfall-release-due-'));
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...a], { cwd, encoding: 'utf8' });
  git('init', '-q', '-b', 'main');
  const commit = (file, text = String(Math.random())) => {
    fs.mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
    fs.writeFileSync(path.join(cwd, file), text);
    git('add', file);
    git('commit', '-q', '-m', `change ${file}`);
  };
  commit('README.md');
  git('tag', 'v1.0.0');
  return { cwd, git, commit };
}

test('a change to the action file or src is due, with the next patch version', () => {
  for (const file of ['src/run.js', 'src/core/flip.js', 'action.yml']) {
    const { cwd, commit } = repo();
    commit(file);
    assert.deepEqual(decide({ cwd }), { due: true, tag: 'v1.0.0', next: 'v1.0.1' }, file);
  }
});

test('a change to a script under scripts/ is not due', () => {
  const { cwd, commit } = repo();
  commit('scripts/release-due.mjs');
  assert.equal(decide({ cwd }).due, false);
});

test('a change of only words, tests or CI is not due', () => {
  const { cwd, commit } = repo();
  for (const file of ['README.md', 'docs/spec.md', 'test/x.test.mjs', '.github/workflows/ci.yml', 'package.json']) commit(file);
  assert.equal(decide({ cwd }).due, false);
});

test('a change to the totals or the contract text alone is not due', () => {
  const { cwd, commit } = repo();
  commit('src/totals.js');
  commit('src/contract/output.md');
  assert.equal(decide({ cwd }).due, false);
});

test('a change to the widget or the products file is due, as users load both', () => {
  assert.equal(runsForUsers('src/widget/shell.js'), true);
  assert.equal(runsForUsers('src/products.js'), true);
  for (const file of ['src/products.js', 'src/widget/shell.js']) {
    const { cwd, commit } = repo();
    commit(file);
    assert.equal(decide({ cwd }).due, true);
  }
});

test('two merges close together make one release, then nothing is due', () => {
  const { cwd, git, commit } = repo();
  commit('src/run.js');
  commit('src/action.js');
  const first = decide({ cwd });
  assert.deepEqual([first.due, first.next], [true, 'v1.0.1']);
  git('tag', first.next);
  assert.equal(decide({ cwd }).due, false);
  commit('src/core/c.js');
  assert.equal(decide({ cwd }).next, 'v1.0.2');
});

test('a repeated run at a released commit is not due', () => {
  const { cwd, git, commit } = repo();
  commit('src/run.js');
  git('tag', 'v1.0.1');
  assert.equal(decide({ cwd }).due, false);
});

test('a release missed earlier is covered by a later run on a change of words only', () => {
  const { cwd, commit } = repo();
  commit('src/run.js');
  commit('README.md');
  assert.deepEqual(decide({ cwd }), { due: true, tag: 'v1.0.0', next: 'v1.0.1' });
});

test('a run on a commit older than the newest tag is not due', () => {
  const { cwd, git, commit } = repo();
  commit('src/run.js');
  const old = git('rev-parse', 'HEAD').trim();
  commit('src/action.js');
  git('tag', 'v1.0.1');
  assert.equal(decide({ cwd, ref: old }).due, false);
});

test('the newest tag is the highest version, and a start by hand sets its own version', () => {
  assert.equal(newestTag(['v1.9.0', 'v1.10.0', 'v0.0.0', 'junk']), 'v1.10.0');
  assert.equal(nextVersion('v1.10.0'), 'v1.10.1');
  assert.equal(nextVersion(null), 'v1.0.0');
  const { cwd } = repo();
  assert.deepEqual(decide({ cwd, force: 'v2.0.0' }), { due: true, tag: 'v1.0.0', next: 'v2.0.0' });
});

test('with no release tag yet, a release is due at v1.0.0', () => {
  const { cwd, git } = repo();
  git('tag', '-d', 'v1.0.0');
  assert.deepEqual(decide({ cwd }), { due: true, tag: null, next: 'v1.0.0' });
});

test('the command prints the three output lines', () => {
  const { cwd, commit } = repo();
  commit('src/run.js');
  const r = spawnSync('node', [path.resolve('scripts/release-due.mjs')], { cwd, encoding: 'utf8' });
  assert.equal(r.stdout, 'due=true\ntag=v1.0.0\nnext=v1.0.1\n', r.stderr);
  const forced = spawnSync('node', [path.resolve('scripts/release-due.mjs'), 'HEAD'], { cwd, encoding: 'utf8', env: { ...process.env, FORCE_VERSION: 'v3.0.0' } });
  assert.equal(forced.stdout, 'due=true\ntag=v1.0.0\nnext=v3.0.0\n');
});
