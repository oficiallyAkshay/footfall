// One test per exit code, each against the real writer and a real (local) git remote.
import { suite, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { run } from '../../src/action.js';
import { createWriter } from '../../src/output/index.js';
import { git as realGit } from '../../src/output/git.js';
import { makeRoot } from '../stubs/adapters.js';
import { makeStore, sh } from '../stubs/store.js';

const root = makeRoot();
const NUMBERS = 'footfall.numbers.json';
const src = (id, adapter, extra = {}) => ({ id, adapter: `./${adapter}.js`, config: {}, ...extra });
const cfg = (...sources) => ({ version: '1.0', repository: 'o/r', sources });
const go = (store, config, over = {}) => run({ config, root, writer: store.writer, today: '2026-11-02', env: {}, ...over });
const absent = { id: 'c', adapter: 'json', config: { file: 'absent.json', path: 'x', metric: 'm.c', kind: 'count' } };

// Every test has its own temporary store, so they run side by side.
suite('exit codes', { concurrency: true }, () => {
  test('exit 0 against the real writer: published, the files are on the store branch', async () => {
    const store = makeStore();
    const r = await go(store, cfg(src('a', 'fine')));
    assert.equal(r.exit, 0);
    assert.equal(r.published, true);
    assert.ok(store.read('footfall', NUMBERS));
  });

  test('exit 1 against the real writer: nothing collected, nothing written', async () => {
    const store = makeStore();
    const r = await go(store, cfg(absent));
    assert.equal(r.exit, 1);
    assert.equal(r.published, false);
    assert.equal(store.read('footfall', NUMBERS), null);
  });

  test('exit 2 against the real writer: invalid config and the same branch stop before anything is written', async () => {
    const store = makeStore();
    assert.equal((await go(store, { version: '2.0', repository: 'o/r', sources: [src('a', 'fine')] })).exit, 2);
    assert.equal((await go(store, cfg(src('a', 'fine')), { branch: 'badges' })).exit, 2);
    assert.equal(store.read('footfall', NUMBERS), null);
    assert.equal(store.read('badges', NUMBERS), null);
  });

  test('exit 3 against the real writer: a remote that cannot be reached', async () => {
    const store = makeStore();
    sh(store.dir, ['remote', 'set-url', 'origin', path.join(store.base, 'missing.git')]);
    const r = await go(store, cfg(src('a', 'fine')));
    assert.equal(r.exit, 3);
    assert.equal(r.code, 'STORE_FAILED');
    assert.equal(r.published, false);
  });

  // A writer whose push is met by a competing commit on the remote, so the push is not a fast-forward.
  function racing(store, times) {
    const pushes = [];
    const git = (dir, args, opts) => {
      if (args[0] === 'push') {
        pushes.push(args);
        if (pushes.length <= times) store.put('footfall', { [`other-${pushes.length}.txt`]: 'x' });
      }
      return realGit(dir, args, opts);
    };
    return { writer: createWriter({ dir: store.dir, git }), pushes };
  }

  test('a push that is not a fast-forward is retried once and then succeeds', async () => {
    const store = makeStore();
    const { writer, pushes } = racing(store, 1);
    const r = await go(store, cfg(src('a', 'fine')), { writer });
    assert.equal(r.exit, 0);
    assert.equal(pushes.length, 2);
    assert.ok(store.read('footfall', NUMBERS));
    assert.equal(store.read('footfall', 'other-1.txt'), 'x', 'the competing commit is kept');
  });

  test('exit 3 against the real writer: a push that is not a fast-forward twice', async () => {
    const store = makeStore();
    const { writer, pushes } = racing(store, 2);
    const r = await go(store, cfg(src('a', 'fine')), { writer });
    assert.equal(r.exit, 3);
    assert.equal(pushes.length, 2, 'one retry, no more');
    assert.match(r.log.at(-1), /^STORE_FAILED: the push to the store branch footfall was refused twice: ! \[rejected\]/);
    assert.equal(r.published, false);
    assert.equal(store.read('footfall', NUMBERS), null);
  });

  test('exit 3 against the real writer: a push refused for another reason is not retried, and the git error is in the STORE_FAILED line', async () => {
    const store = makeStore();
    const hook = path.join(store.remote, 'hooks', 'pre-receive');
    fs.writeFileSync(hook, '#!/bin/sh\necho "protected branch: footfall may not be pushed" >&2\nexit 1\n');
    fs.chmodSync(hook, 0o755);
    const pushes = [];
    const git = (dir, args, opts) => (args[0] === 'push' && pushes.push(args), realGit(dir, args, opts));
    const r = await go(store, cfg(src('a', 'fine')), { writer: createWriter({ dir: store.dir, git }) });
    assert.equal(r.exit, 3);
    assert.equal(pushes.length, 1, 'no retry');
    assert.match(r.log.at(-1), /^STORE_FAILED: the push to the store branch footfall was refused: remote: protected branch: footfall may not be pushed$/);
  });

  test('exit 4 against the real writer: published with a hard failure, the status goes in the file', async () => {
    const store = makeStore();
    const r = await go(store, cfg(src('a', 'fine'), src('b', 'old-major')));
    assert.equal(r.exit, 4);
    assert.equal(r.published, true);
    const n = JSON.parse(store.read('footfall', NUMBERS));
    assert.deepEqual(n.sources.b, { status: 'skipped', code: 'UNSUPPORTED_VERSION' });
    assert.ok(n.metrics['stub.n']);
  });
});
