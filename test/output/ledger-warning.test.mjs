// Every source that is not ok gets one warning line, and one that leaves no entry in the numbers file says so; the exit code and the write do not change.
import { suite, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { run } from '../../src/action.js';
import { emptiedSources } from '../../src/output/build.js';
import { makeRoot } from '../stubs/adapters.js';
import { makeStore } from '../stubs/store.js';
import { createFetch } from '../stubs/fetch.js';

const root = makeRoot();
fs.writeFileSync(path.join(root, 'data.json'), JSON.stringify({ nested: { deep: 3 } }));
const NUMBERS = 'footfall.numbers.json';
const STATE = 'footfall.state.json';
const METRIC = 'clonometer.clones_7d';
const TODAY = '2026-11-09';
const config = {
  version: '1.0', repository: 'o/r',
  sources: [{ id: 'clono', adapter: 'clonometer' }, { id: 'k', adapter: 'json', config: { file: 'data.json', path: 'nested.deep', metric: 'custom.keep', kind: 'count', show_at: 1 } }],
  metrics: { [METRIC]: { show_at: 300 } },
};
const missing = createFetch(() => ({ status: 404, body: {} }));
const entry = (as_of) => ({ display: '334', label: METRIC, kind: 'count', exact: true, as_of, stale_after_days: 7, bound: 'exact', owner_excluded: false, source: 'clono' });
const seed = (store, as_of, flips) => store.put('footfall', {
  [NUMBERS]: JSON.stringify({ version: '1.0', metrics: { [METRIC]: entry(as_of) } }),
  [STATE]: JSON.stringify({ version: '1.0', flips }),
});
const go = (store) => run({ config, root, writer: store.writer, today: TODAY, env: {}, fetch: missing });
const warnings = (r) => r.log.filter((l) => l.startsWith('::warning::'));
const numbers = (store) => JSON.parse(store.read('footfall', NUMBERS));

async function warned(store) {
  const r = await go(store);
  assert.equal(r.exit, 0);
  assert.equal(r.published, true);
  assert.deepEqual(warnings(r), ['::warning::source clono: skipped LEDGER_ABSENT, no entry left']);
  assert.equal(r.log.filter((l) => l.includes('LEDGER_ABSENT')).length, 2, 'the status line and the warning');
  return r;
}

// Every test has its own temporary store, so they run side by side.
suite('the ledger warning', { concurrency: true }, () => {
  test('no earlier entry: one warning, exit 0, numbers written', async () => {
    const store = makeStore();
    await warned(store);
    assert.equal(numbers(store).metrics['custom.keep'].display, '3');
  });

  test('an earlier flipped entry past its stale limit: one warning', async () => {
    const store = makeStore();
    seed(store, '2026-11-01', { [METRIC]: '2026-10-20' });
    await warned(store);
    assert.equal(numbers(store).metrics[METRIC], undefined);
  });

  test('a fresh earlier count with no flip is dropped by the writer: one warning', async () => {
    const store = makeStore();
    seed(store, '2026-11-08', {});
    await warned(store);
    assert.equal(numbers(store).metrics[METRIC], undefined);
  });

  test('a flipped earlier entry inside its stale limit stays, and the warning does not say no entry is left', async () => {
    const store = makeStore();
    seed(store, '2026-11-05', { [METRIC]: '2026-10-20' });
    const r = await go(store);
    assert.equal(r.exit, 0);
    assert.deepEqual(warnings(r), ['::warning::source clono: skipped LEDGER_ABSENT']);
    assert.equal(numbers(store).metrics[METRIC].as_of, '2026-11-05');
  });

  test('a hard skip also gets the warning, and keeps exit 4', async () => {
    const store = makeStore();
    const hard = { ...config, sources: [{ id: 'g', adapter: 'github', secrets: { token: 'NO_SUCH_VAR' } }, config.sources[1]] };
    const r = await run({ config: hard, root, writer: store.writer, today: TODAY, env: {}, fetch: missing });
    assert.equal(r.exit, 4);
    assert.deepEqual(warnings(r), ['::warning::source g: skipped SECRET_MISSING, no entry left']);
  });

  test('a writer with no readNumbers gives each skipped source the warning', () => {
    const statuses = [{ id: 'a', status: 'skipped', code: 'TIMEOUT' }, { id: 'b', status: 'ok' }];
    assert.deepEqual(emptiedSources({ date: TODAY, statuses, entries: [], flips: {} }, undefined).map((s) => s.id), ['a']);
  });
});
