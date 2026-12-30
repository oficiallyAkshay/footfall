// Feature action-script (enrich.json). The Action script, run against a real local remote. `src/action.js` is exempt from the changed-line rule; this keeps its inputs honest.
import { suite, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { mkdtempSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { main } from '../../src/action.js';
import { makeStore } from '../stubs/store.js';

const NUMBERS = 'footfall.numbers.json';
const STATE = 'footfall.state.json';

function setup(over = {}) {
  const store = makeStore();
  fs.writeFileSync(path.join(store.dir, 'data.json'), JSON.stringify({ n: 60 }));
  const config = { version: '1.0', repository: 'o/r', sources: [{ id: 's', adapter: 'json', config: { file: 'data.json', path: 'n', metric: 'custom.n', kind: 'count', show_at: 50 } }], ...over };
  fs.writeFileSync(path.join(store.dir, 'footfall.config.json'), JSON.stringify(config));
  const lines = [];
  const log = { log: (l) => lines.push(l), error: (l) => lines.push(l) };
  const act = (inputs = {}) => main(Object.fromEntries(Object.entries(inputs).map(([k, v]) => [`INPUT_${k.toUpperCase()}`, v])), store.dir, log);
  return { store, act, lines };
}

// Every test has its own temporary store, so they run side by side.
suite('the Action', { concurrency: true }, () => {
  test('the Action runs the whole thing on the default config path and the default branch', async () => {
    const { store, act, lines } = setup();
    assert.equal(await act(), 0);
    assert.equal(JSON.parse(store.read('footfall', NUMBERS)).metrics['custom.n'].display, '60');
    assert.ok(lines.some((l) => l === 'source s: ok'));
  });

  test('the Action input config names another file, and the input branch overrides store_branch', async () => {
    const { store, act } = setup({ store_branch: 'from-config' });
    fs.renameSync(path.join(store.dir, 'footfall.config.json'), path.join(store.dir, 'other.json'));
    assert.equal(await act({ config: 'other.json' }), 0);
    assert.ok(store.read('from-config', NUMBERS));
    assert.equal(await act({ config: 'other.json', branch: 'from-input' }), 0);
    assert.ok(store.read('from-input', NUMBERS));
  });

  test('the Action halts with 2 on an unreadable config and when the resolved branch is the Clonometer branch', async () => {
    const { store, act } = setup();
    assert.equal(await act({ config: 'missing.json' }), 2);
    assert.equal(await act({ branch: 'badges' }), 2);
    assert.equal(await act({ branch: 'badges', repair: 'reset-state' }), 2);
    assert.equal(store.read('badges', NUMBERS), null);
  });

  test('the Action refuses a store branch of main, for a run and for a repair, and pushes nothing', async () => {
    const { store, act } = setup();
    assert.equal(await act({ branch: 'main' }), 2);
    assert.equal(await act({ branch: 'main', repair: 'reset-state' }), 2);
    assert.equal(store.read('main', NUMBERS), null);
    assert.equal(store.read('main', STATE), null);
  });

  test('the Action reports a hard failure as an annotation and ends 4', async () => {
    const { act, lines } = setup({ sources: [{ id: 's', adapter: './missing-adapter.js' }, { id: 't', adapter: 'json', config: { file: 'data.json', path: 'n', metric: 'custom.n', kind: 'count', show_at: 50 } }] });
    assert.equal(await act(), 4);
    assert.ok(lines.some((l) => l.startsWith('::error::source s: ADAPTER_LOAD')));
  });

  test('the Action writes each warning of a green run to the job summary', async () => {
    const { store, act, lines } = setup({ sources: [{ id: 's', adapter: 'json', config: { file: 'data.json', path: 'n', metric: 'custom.n', kind: 'count', show_at: 50 } }, { id: 'gone', adapter: 'json', config: { file: 'absent.json', path: 'x', metric: 'custom.m', kind: 'count' } }] });
    const summary = path.join(store.base, 'summary.md');
    const act2 = () => main({ GITHUB_STEP_SUMMARY: summary }, store.dir, { log: (l) => lines.push(l), error: (l) => lines.push(l) });
    assert.equal(await act2(), 0);
    assert.ok(lines.includes('::warning::source gone: skipped FILE_ABSENT, no entry left'));
    assert.equal(fs.readFileSync(summary, 'utf8'), 'Footfall: 1 source(s) not ok\n\n- source gone: skipped FILE_ABSENT, no entry left\n');
    assert.equal(await act(), 0, 'no summary file named, no summary written');
  });

  test('repair forget:<metric> and reset-state run once and exit 0; a bad repair or a bad State exits 2', async () => {
    const { store, act } = setup();
    await act();
    const before = store.commits('footfall');
    assert.equal(await act({ repair: 'forget:custom.n' }), 0);
    assert.deepEqual(JSON.parse(store.read('footfall', STATE)).flips, {});
    assert.equal(await act({ repair: 'reset-state' }), 0);
    assert.equal(store.commits('footfall'), String(Number(before) + 2), 'a repair does not run the sources');
    assert.equal(await act({ repair: 'forget:' }), 2);
    assert.equal(await act({ repair: 'something-else' }), 2);
    store.put('footfall', { [STATE]: 'broken' });
    assert.equal(await act({ repair: 'forget:custom.n' }), 2);
    assert.equal(await act({ repair: 'reset-state' }), 0, 'reset-state clears the halt');
    assert.equal(await act(), 0);
  });

  test('a store failure on repair exits 3', async () => {
    const { store, act } = setup();
    fs.rmSync(store.remote, { recursive: true });
    assert.equal(await act({ repair: 'reset-state' }), 3);
    assert.equal(await act(), 3);
  });
});

test('the Action starts when run through a linked folder path', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'action linked '));
  const link = path.join(dir, 'linked src');
  symlinkSync(fileURLToPath(new URL('../../src/', import.meta.url)), link);
  const r = spawnSync(process.execPath, [path.join(link, 'action.js')], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /CONFIG_INVALID/);
});
