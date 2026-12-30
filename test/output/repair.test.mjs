// Feature state-repair (enrich.json): forgetFlip and resetState.
import { suite, test } from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../../src/action.js';
import { forgetFlip, readState, resetState, write } from '../../src/output/index.js';
import { makeRoot } from '../stubs/adapters.js';
import { makeStore } from '../stubs/store.js';

const root = makeRoot();
const NUMBERS = 'footfall.numbers.json';
const STATE = 'footfall.state.json';
const stub = (value) => ({ id: 'a', adapter: './count-from-config.js', config: { value } });
const metrics = { 'stub.n': { show_at: 50 } };
const cfg = (value) => ({ version: '1.0', repository: 'o/r', sources: [stub(value)], metrics });
const go = (store, value, today = '2026-11-02') => run({ config: cfg(value), root, writer: store.writer, today, env: {} });
const state = (store) => JSON.parse(store.read('footfall', STATE));

// Every test has its own temporary store, so they run side by side.
suite('repair', { concurrency: true }, () => {
  test('forgetFlip deletes the flip key, and the next run shows the floor again', async () => {
    const store = makeStore();
    await go(store, 60);
    const r = await store.writer.forgetFlip('stub.n');
    assert.deepEqual(r, { changed: true });
    assert.deepEqual(state(store), { version: '1.0', flips: {} });
    assert.equal(JSON.parse(store.read('footfall', NUMBERS)).metrics['stub.n'].display, '60', 'the numbers file is left alone');
    await go(store, 3, '2026-11-03');
    assert.equal(JSON.parse(store.read('footfall', NUMBERS)).metrics['stub.n'].display, '< 50');
  });

  test('forgetFlip changes nothing for a metric with no flip or for an absent State', async () => {
    const store = makeStore();
    assert.deepEqual(await store.writer.forgetFlip('stub.n'), { changed: false });
    assert.equal(store.read('footfall', STATE), null);
    await go(store, 60);
    const before = store.commits('footfall');
    assert.deepEqual(await store.writer.forgetFlip('other.metric'), { changed: false });
    assert.equal(store.commits('footfall'), before);
  });

  test('forgetFlip refuses a State it cannot read, and resetState replaces it with an empty one', async () => {
    const store = makeStore();
    store.put('footfall', { [STATE]: '{ nope' });
    await assert.rejects(store.writer.forgetFlip('stub.n'), { code: 'STATE_INVALID' });
    await store.writer.resetState();
    assert.deepEqual(state(store), { version: '1.0', flips: {} });
    assert.equal((await go(store, 60)).exit, 0, 'the next run is a first run');
  });

  test('resetState replaces a State of another major', async () => {
    const store = makeStore();
    store.put('footfall', { [STATE]: JSON.stringify({ version: '2.0', flips: { 'stub.n': '2026-10-01' } }) });
    await assert.rejects(store.writer.forgetFlip('stub.n'), { code: 'STATE_INVALID' });
    await store.writer.resetState({ branch: 'footfall' });
    assert.deepEqual(state(store), { version: '1.0', flips: {} });
  });

  test('the library entry points work in the directory named by FOOTFALL_STORE_DIR and refuse to guess one', async () => {
    const store = makeStore();
    store.put('footfall', { [STATE]: JSON.stringify({ version: '1.0', flips: { 'stub.n': '2026-10-01' } }) });
    const saved = process.env.FOOTFALL_STORE_DIR;
    try {
      delete process.env.FOOTFALL_STORE_DIR;
      for (const call of [() => readState(), () => write({}), () => forgetFlip('stub.n'), () => resetState()]) await assert.rejects(call, /no store/);
      process.env.FOOTFALL_STORE_DIR = store.dir;
      assert.equal((await readState()).flips['stub.n'], '2026-10-01');
      assert.deepEqual(await forgetFlip('stub.n'), { changed: true });
      await resetState();
      const entries = [{ metric: 'a.b', label: 'A', kind: 'count', display: '3', exact: true, as_of: '2026-11-02', stale_after_days: 7, bound: 'exact', owner_excluded: false, source: 's' }];
      await write({ date: '2026-11-02', config: { version: '1.0', store_branch: 'footfall' }, statuses: [], entries, state: { version: '1.0', flips: {} } });
    } finally {
      if (saved === undefined) delete process.env.FOOTFALL_STORE_DIR;
      else process.env.FOOTFALL_STORE_DIR = saved;
    }
    assert.deepEqual(state(store), { version: '1.0', flips: {} });
    assert.equal(JSON.parse(store.read('footfall', NUMBERS)).metrics['a.b'].display, '3');
  });
});
