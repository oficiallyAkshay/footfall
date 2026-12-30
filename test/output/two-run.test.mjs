// The two-run flip rule: a count flips only when it is at or over show_at on two runs with different dates.
// A first run (no earlier evidence) and a ledger-fed count flip on the first run at or over show_at.
import { suite, test } from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../../src/action.js';
import { makeRoot } from '../stubs/adapters.js';
import { makeStore } from '../stubs/store.js';
import { createFetch, fixture } from '../stubs/fetch.js';

const root = makeRoot();
const NUMBERS = 'footfall.numbers.json';
const STATE = 'footfall.state.json';
const stub = (value) => ({ id: 'a', adapter: './count-from-config.js', config: { value } });
const metrics = { 'stub.n': { show_at: 50 } };
const cfg = (value) => ({ version: '1.0', repository: 'o/r', sources: [stub(value)], metrics });
const go = (store, value, today) => run({ config: cfg(value), root, writer: store.writer, today, env: {} });
const display = (store) => JSON.parse(store.read('footfall', NUMBERS)).metrics['stub.n']?.display;
const state = (store) => JSON.parse(store.read('footfall', STATE));
// A store that has run before: one earlier run under the threshold left a State and a numbers file.
async function seeded() {
  const store = makeStore();
  await go(store, 3, '2026-11-01');
  return store;
}

// Every test has its own temporary store, so they run side by side.
suite('the two-run rule', { concurrency: true }, () => {
  test('one-day spike does not flip', async () => {
    const store = await seeded();
    await go(store, 70, '2026-11-02');
    assert.equal(display(store), '< 50');
    assert.deepEqual(state(store), { version: '1.0', flips: {}, pending: { 'stub.n': '2026-11-02' } });
    await go(store, 4, '2026-11-03');
    assert.equal(display(store), '< 50');
    await go(store, 4, '2026-11-04');
    assert.deepEqual(state(store), { version: '1.0', flips: {} });
  });

  test('two runs a day apart flip', async () => {
    const store = await seeded();
    await go(store, 70, '2026-11-02');
    await go(store, 65, '2026-11-04'); // a skipped day still counts: the dates differ
    assert.equal(display(store), '65');
    assert.deepEqual(state(store), { version: '1.0', flips: { 'stub.n': '2026-11-04' } });
    await go(store, 3, '2026-11-05');
    assert.equal(display(store), '3', 'a flipped count stays flipped');
  });

  test('pending clears when the count falls', async () => {
    const store = await seeded();
    await go(store, 70, '2026-11-02');
    await go(store, 10, '2026-11-03');
    assert.deepEqual(state(store), { version: '1.0', flips: {} });
    await go(store, 70, '2026-11-04');
    assert.equal(display(store), '< 50', 'the count starts again from one run');
  });

  test('a same-day second run does not count as a second day', async () => {
    const store = await seeded();
    await go(store, 70, '2026-11-02');
    await go(store, 80, '2026-11-02');
    assert.equal(display(store), '< 50');
    assert.deepEqual(state(store).pending, { 'stub.n': '2026-11-02' });
  });

  test('a first run with no State flips at once', async () => {
    const store = makeStore();
    await go(store, 70, '2026-11-02');
    assert.equal(display(store), '70');
    assert.deepEqual(state(store), { version: '1.0', flips: { 'stub.n': '2026-11-02' } });
  });

  test('a run with an empty State but a readable previous file uses the two-run rule', async () => {
    const store = await seeded();
    assert.deepEqual(state(store), { version: '1.0', flips: {} });
    await go(store, 70, '2026-11-02');
    assert.equal(display(store), '< 50');
  });

  test('the run after resetState uses the two-run rule while the previous numbers file is readable', async () => {
    const store = await seeded();
    await store.writer.resetState();
    await go(store, 70, '2026-11-02');
    assert.equal(display(store), '< 50');
    await go(store, 70, '2026-11-03');
    assert.equal(display(store), '70');
  });

  test('while a metric is pending the store branch holds the floor and no value', async () => {
    const store = await seeded();
    await go(store, 73, '2026-11-02');
    const files = `${store.read('footfall', NUMBERS)}${store.read('footfall', STATE)}`;
    assert.equal(JSON.parse(store.read('footfall', NUMBERS)).metrics['stub.n'].display, '< 50');
    assert.doesNotMatch(files, /73/);
  });

  test('only the all-time clones total flips at once; the 7 day and unique counts follow the two-run rule', async () => {
    const store = await seeded();
    const ledger = fixture('clonometer-clones.json');
    const fetch = createFetch((u) => (u.hostname === 'raw.githubusercontent.com' ? { body: ledger } : undefined));
    const metrics = { 'clonometer.clones_7d': { show_at: 300 }, 'clonometer.clones_total': { show_at: 300 }, 'clonometer.unique_cloners': { show_at: 200 } };
    const config = { version: '1.0', repository: 'o/r', sources: [{ id: 'clono', adapter: 'clonometer' }], metrics };
    const shown = () => JSON.parse(store.read('footfall', NUMBERS)).metrics;
    await run({ config, writer: store.writer, fetch, today: '2026-11-02', env: {} });
    assert.equal(shown()['clonometer.clones_total'].display, '2853');
    assert.equal(shown()['clonometer.clones_7d'].display, '< 300', 'pending: not flipped on the first run');
    assert.equal(shown()['clonometer.unique_cloners'].display, '< 200');
    await run({ config, writer: store.writer, fetch, today: '2026-11-03', env: {} });
    assert.equal(shown()['clonometer.clones_7d'].display, '334');
    assert.equal(shown()['clonometer.unique_cloners'].display, '226');
  });
});
