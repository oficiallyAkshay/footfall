import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

// the temporary repositories of this test run no commit hooks of the machine
process.env.GIT_CONFIG_COUNT = '1';
process.env.GIT_CONFIG_KEY_0 = 'core.hooksPath';
process.env.GIT_CONFIG_VALUE_0 = '/dev/null';

const script = new URL('../scripts/save-store.sh', import.meta.url).pathname;
const ID = ['-c', 'user.name=tester', '-c', 'user.email=tester@example.invalid'];
const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim();

// a bare remote with a footfall branch, and two shallow clones of it like the workflow makes
function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'save-store-'));
  const bare = path.join(root, 'remote.git');
  const seed = path.join(root, 'seed');
  git(root, 'init', '--quiet', '--bare', '-b', 'footfall', bare);
  git(root, 'init', '--quiet', '-b', 'footfall', seed);
  fs.mkdirSync(path.join(seed, 'products'));
  fs.writeFileSync(path.join(seed, 'products', 'shared.json'), '{"n":1}\n');
  fs.writeFileSync(path.join(seed, 'posthog-coverage.json'), '{}\n');
  git(seed, 'add', '.');
  git(seed, ...ID, 'commit', '--quiet', '-m', 'seed');
  git(seed, 'push', '--quiet', bare, 'footfall');
  const url = 'file://' + bare;
  const clone = (name) => {
    const dir = path.join(root, name);
    git(root, 'clone', '--quiet', '--depth', '1', '--branch', 'footfall', '--single-branch', url, dir);
    return dir;
  };
  return { root, bare, url, mine: clone('mine'), other: clone('other') };
}
const write = (dir, f, text) => fs.writeFileSync(path.join(dir, 'products', f), text);
const run = (store, url) => spawnSync('sh', [script, store, url], { encoding: 'utf8' });

test('the save script rebases onto a moved branch and keeps both commits and both files', () => {
  const { bare, url, mine, other } = setup();
  write(other, 'other.json', '{"n":2}\n');
  git(other, 'add', 'products');
  git(other, ...ID, 'commit', '--quiet', '-m', 'other writer');
  git(other, 'push', '--quiet', url, 'HEAD:refs/heads/footfall');
  write(mine, 'mine.json', '{"n":3}\n');
  const r = run(mine, url);
  assert.equal(r.status, 0, r.stderr);
  const log = git(bare, 'log', '--format=%s', 'footfall');
  assert.match(log, /Product numbers/);
  assert.match(log, /other writer/);
  assert.match(log, /seed/);
  const files = git(bare, 'ls-tree', '-r', '--name-only', 'footfall').split('\n');
  assert.ok(files.includes('products/mine.json') && files.includes('products/other.json') && files.includes('products/shared.json'));
});

test('the save script pushes once when the branch did not move, and nothing when no file changed', () => {
  const { bare, url, mine } = setup();
  assert.match(run(mine, url).stdout, /no change/);
  assert.equal(git(bare, 'rev-list', '--count', 'footfall'), '1');
  write(mine, 'shared.json', '{"n":9}\n');
  assert.equal(run(mine, url).status, 0);
  assert.equal(git(bare, 'rev-list', '--count', 'footfall'), '2');
});

test('the save script exits non-zero and pushes nothing when the other commit conflicts', () => {
  const { bare, url, mine, other } = setup();
  write(other, 'shared.json', '{"n":"theirs"}\n');
  git(other, 'add', 'products');
  git(other, ...ID, 'commit', '--quiet', '-m', 'other writer');
  git(other, 'push', '--quiet', url, 'HEAD:refs/heads/footfall');
  const tip = git(bare, 'rev-parse', 'footfall');
  write(mine, 'shared.json', '{"n":"mine"}\n');
  const r = run(mine, url);
  assert.notEqual(r.status, 0);
  assert.equal(git(bare, 'rev-parse', 'footfall'), tip);
  assert.equal(git(bare, 'show', 'footfall:products/shared.json'), '{"n":"theirs"}');
});

test('the save script goes through the store writer: it removes a product file the clone dropped and keeps the other writer file', () => {
  const { bare, url, mine, other } = setup();
  write(other, 'other.json', '{"n":2}\n');
  git(other, 'add', 'products');
  git(other, ...ID, 'commit', '--quiet', '-m', 'other writer');
  git(other, 'push', '--quiet', url, 'HEAD:refs/heads/footfall');
  fs.rmSync(path.join(mine, 'products', 'shared.json'));
  const r = run(mine, url);
  assert.equal(r.status, 0, r.stderr);
  const files = git(bare, 'ls-tree', '-r', '--name-only', 'footfall').split('\n');
  assert.deepEqual(files.sort(), ['posthog-coverage.json', 'products/other.json']);
  assert.match(fs.readFileSync(script, 'utf8'), /save-products\.mjs/);
});
