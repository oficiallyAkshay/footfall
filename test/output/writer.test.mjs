// Feature numbers-writer (enrich.json): the numbers file and State, written to the store branch by the real writer.
import { suite, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { run } from '../../src/action.js';
import { createWriter } from '../../src/output/index.js';
import { git as realGit } from '../../src/output/git.js';
import { makeRoot } from '../stubs/adapters.js';
import { makeStore } from '../stubs/store.js';

const root = makeRoot();
fs.writeFileSync(path.join(root, 'data.json'), JSON.stringify({ subs: 120, tag: 'v1.2', nested: { deep: 3 } }));
fs.writeFileSync(path.join(root, 'acme.js'), "export default { api_version: '1.4', metrics: { 'acme.widgets': 'count' }, needs: { hosts: [], files: [], secrets: [] }, async collect(ctx) { return { status: 'ok', observations: [{ metric: 'acme.widgets', value: 12, kind: 'count', as_of: ctx.today, bound: 'exact', scope: 'widgets', owner_excluded: false }] }; } };\n");

fs.writeFileSync(path.join(root, 'quiet.js'), "export default { api_version: '1.0', metrics: {}, needs: { hosts: [], files: [], secrets: [] }, async collect() { return { status: 'ok', observations: [] }; } };\n");

const NUMBERS = 'footfall.numbers.json';
const STATE = 'footfall.state.json';
const stub = (value) => ({ id: 'a', adapter: './count-from-config.js', config: { value } });
const json = (id, metric, kind, p, extra = {}) => ({ id, adapter: 'json', config: { file: 'data.json', path: p, metric, kind, ...extra } });
const gone = { id: 'a', adapter: 'json', config: { file: 'absent.json', path: 'x', metric: 'stub.n', kind: 'count' } };
const cfg = (sources, metrics) => ({ version: '1.0', repository: 'o/r', sources, ...(metrics && { metrics }) });
const go = (store, config, today = '2026-11-02', over = {}) => run({ config, root, writer: store.writer, today, env: {}, ...over });
const numbers = (store) => JSON.parse(store.read('footfall', NUMBERS));
const state = (store) => JSON.parse(store.read('footfall', STATE));
const keep = json('k', 'custom.keep', 'count', 'nested.deep', { show_at: 1 });

// Every test has its own temporary store, so they run side by side.
suite('the writer', { concurrency: true }, () => {
  test('the numbers file holds the schema version, the date, a status per source, the config version and the fields of every metric', async () => {
    const store = makeStore();
    const r = await go(store, cfg([stub(5000), json('v', 'custom.tag', 'label', 'tag')], { 'stub.n': { show_at: 5000, label: 'Things', stale_after_days: 9 } }));
    assert.equal(r.exit, 0);
    const n = numbers(store);
    assert.equal(n.version, '1.1');
    assert.equal(n.generated, '2026-11-02');
    assert.equal(n.footfall_config, '1.0');
    assert.deepEqual(n.sources, { a: { status: 'ok' }, v: { status: 'ok' } });
    assert.deepEqual(n.metrics['stub.n'], { display: '5000', label: 'Things', kind: 'count', exact: true, as_of: '2026-11-02', stale_after_days: 9, bound: 'exact', owner_excluded: false, source: 'a' });
    assert.equal(n.metrics['custom.tag'].display, 'v1.2');
    assert.equal(n.metrics['custom.tag'].kind, 'label');
    assert.deepEqual(state(store), { version: '1.0', flips: { 'stub.n': '2026-11-02' } });
  });

  test('a run reads the store branch once: one ls-remote and one fetch before the commit, and run.js reads no numbers file of its own', async () => {
    const store = makeStore();
    await go(store, cfg([stub(60), keep], { 'stub.n': { show_at: 50 } }));
    const calls = [];
    const git = (dir, args, opts) => (calls.push(args[0]), realGit(dir, args, opts));
    const real = createWriter({ dir: store.dir, git });
    let reads = 0;
    const writer = { ...real, readNumbers: (...a) => (reads++, real.readNumbers(...a)) };
    const r = await go(store, cfg([gone, keep], { 'stub.n': { show_at: 50 } }), '2026-11-03', { writer });
    assert.equal(r.exit, 0);
    const before = calls.slice(0, calls.indexOf('push'));
    assert.equal(before.filter((c) => c === 'ls-remote').length, 1);
    assert.equal(before.filter((c) => c === 'fetch').length, 1);
    assert.equal(numbers(store).metrics['stub.n'].display, '60', 'the kept entry is in the file');
    assert.equal(reads, 0, 'State holds a flip, so run reads no numbers file');
  });

  test('the numbers file and State go to the store branch in one commit', async () => {
    const store = makeStore();
    await go(store, cfg([stub(5000)], { 'stub.n': { show_at: 5000 } }));
    assert.equal(store.commits('footfall'), '1');
    assert.ok(store.read('footfall', NUMBERS) && store.read('footfall', STATE));
    await go(store, cfg([stub(5000)], { 'stub.n': { show_at: 5000 } }), '2026-11-03');
    assert.equal(store.commits('footfall'), '2');
  });

  test('below-threshold value absent from output, State and log', async () => {
    const store = makeStore();
    const r = await go(store, cfg([stub(4242)], { 'stub.n': { show_at: 5000 } }));
    const everything = [store.read('footfall', NUMBERS), store.read('footfall', STATE), JSON.stringify(r.log), JSON.stringify(r.statuses)].join('\n');
    assert.equal(everything.includes('4242'), false);
    assert.equal(numbers(store).metrics['stub.n'].display, '< 5000');
    assert.deepEqual(state(store).flips, {});
  });

  test('floor shows no value', async () => {
    const store = makeStore();
    await go(store, cfg([stub(7)], { 'stub.n': { show_at: 50 } }));
    const m = numbers(store).metrics['stub.n'];
    assert.equal('value' in m, false);
    assert.equal(m.display, '< 50');
    assert.equal(m.exact, false);
  });

  test('at threshold shows the real number', async () => {
    const store = makeStore();
    await go(store, cfg([stub(50)], { 'stub.n': { show_at: 50 } }));
    assert.equal(numbers(store).metrics['stub.n'].display, '50');
    assert.equal(numbers(store).metrics['stub.n'].exact, true);
  });

  test('under threshold shows the floor', async () => {
    const store = makeStore();
    await go(store, cfg([stub(49)], { 'stub.n': { show_at: 50 } }));
    assert.equal(numbers(store).metrics['stub.n'].display, '< 50');
  });

  test('zero shows the floor', async () => {
    const store = makeStore();
    await go(store, cfg([stub(0)], { 'stub.n': { show_at: 1 } }));
    assert.equal(numbers(store).metrics['stub.n'].display, '< 1');
  });

  test('flip is sticky', async () => {
    const store = makeStore();
    const metrics = { 'stub.n': { show_at: 50 } };
    await go(store, cfg([stub(60)], metrics));
    await go(store, cfg([stub(3)], metrics), '2026-11-03');
    assert.equal(numbers(store).metrics['stub.n'].display, '3');
    assert.deepEqual(state(store).flips, { 'stub.n': '2026-11-02' });
  });

  test('stale hidden in output', async () => {
    const store = makeStore();
    await go(store, cfg([stub(60), keep], { 'stub.n': { show_at: 50, stale_after_days: 7 } }));
    assert.ok(numbers(store).metrics['stub.n']);
    await go(store, cfg([stub(60), keep], { 'stub.n': { show_at: 50, stale_after_days: 7 } }), '2026-11-09');
    assert.ok(numbers(store).metrics['stub.n'], 'seven days old is still fresh');
    await go(store, cfg([stub(60), keep], { 'stub.n': { show_at: 50, stale_after_days: 7 } }), '2026-11-10');
    assert.equal(numbers(store).metrics['stub.n'], undefined);
    assert.equal(numbers(store).metrics['custom.keep'].as_of, '2026-11-10');
  });

  test('flipped metric survives one skipped run', async () => {
    const store = makeStore();
    const metrics = { 'stub.n': { show_at: 50 } };
    await go(store, cfg([stub(60), keep], metrics));
    const r = await go(store, cfg([gone, keep], metrics), '2026-11-03');
    assert.equal(r.exit, 0);
    const n = numbers(store);
    assert.equal(n.sources.a.status, 'skipped');
    assert.equal(n.metrics['stub.n'].display, '60');
    assert.equal(n.metrics['stub.n'].as_of, '2026-11-02');
    assert.equal(state(store).flips['stub.n'], '2026-11-02');
  });

  test('flipped metric goes stale on schedule', async () => {
    const store = makeStore();
    const metrics = { 'stub.n': { show_at: 50, stale_after_days: 3 } };
    await go(store, cfg([stub(60), keep], metrics));
    await go(store, cfg([gone, keep], metrics), '2026-11-05');
    assert.equal(numbers(store).metrics['stub.n'].display, '60');
    await go(store, cfg([gone, keep], metrics), '2026-11-06');
    assert.equal(numbers(store).metrics['stub.n'], undefined);
    assert.equal(state(store).flips['stub.n'], '2026-11-02', 'State keeps the flip date');
  });

  test('a label keeps its last entry through a skipped run, and a floor is not kept', async () => {
    const store = makeStore();
    const label = json('v', 'custom.tag', 'label', 'tag');
    await go(store, cfg([stub(4), label, keep], { 'stub.n': { show_at: 50 } }));
    const lost = { id: 'v', adapter: 'json', config: { file: 'absent.json', path: 'x', metric: 'custom.tag', kind: 'label' } };
    await go(store, cfg([gone, lost, keep], { 'stub.n': { show_at: 50 } }), '2026-11-03');
    const n = numbers(store);
    assert.equal(n.metrics['custom.tag'].display, 'v1.2');
    assert.equal(n.metrics['stub.n'], undefined, 'a floor has no flip date and is not kept');
  });

  test('an entry is dropped when its source ran ok and no longer emits it, or is no longer in the config', async () => {
    const store = makeStore();
    const metrics = { 'stub.n': { show_at: 50 } };
    const label = json('v', 'custom.tag', 'label', 'tag');
    await go(store, cfg([stub(60), label, keep], metrics));
    assert.deepEqual(Object.keys(numbers(store).metrics).sort(), ['custom.keep', 'custom.tag', 'stub.n']);
    await go(store, cfg([{ id: 'a', adapter: './quiet.js' }, { id: 'v', adapter: './quiet.js' }, keep], metrics), '2026-11-03');
    assert.deepEqual(Object.keys(numbers(store).metrics), ['custom.keep'], 'ok sources that emit nothing');
    assert.equal(state(store).flips['stub.n'], '2026-11-02', 'State keeps the flip date');
    await go(store, cfg([stub(60), label, keep], metrics), '2026-11-04');
    await go(store, cfg([keep], metrics), '2026-11-05');
    assert.deepEqual(Object.keys(numbers(store).metrics), ['custom.keep'], 'sources gone from the config');
  });

  test('the writer keeps nothing from the previous file but entries State vouches for, and ignores a previous file it cannot read', async () => {
    const store = makeStore();
    store.put('footfall', { [NUMBERS]: 'not json', [STATE]: JSON.stringify({ version: '1.0', flips: {} }), 'notes.txt': 'keep me' });
    const r = await go(store, cfg([stub(60), keep], { 'stub.n': { show_at: 50 } }));
    assert.equal(r.exit, 0);
    assert.equal(numbers(store).metrics['stub.n'].display, '60');
    assert.equal(store.read('footfall', 'notes.txt'), 'keep me', 'other files on the store branch stay');
    store.put('footfall', { [NUMBERS]: JSON.stringify({ version: '2.0', metrics: { 'x.y': { kind: 'label', display: 'z', as_of: '2026-11-03', stale_after_days: 7 } } }) });
    await go(store, cfg([stub(60), keep], { 'stub.n': { show_at: 50 } }), '2026-11-03');
    assert.equal(numbers(store).metrics['x.y'], undefined, 'another major means no prior entries');
    store.put('footfall', { [NUMBERS]: JSON.stringify({ version: '1.0', metrics: { 'x.y': null, 'x.z': { kind: 'label' } } }) });
    await go(store, cfg([stub(60), keep], { 'stub.n': { show_at: 50 } }), '2026-11-04');
    assert.deepEqual(Object.keys(numbers(store).metrics).sort(), ['custom.keep', 'stub.n']);
  });

  test('custom json metric appears in numbers file', async () => {
    const store = makeStore();
    await go(store, cfg([json('news', 'custom.newsletter', 'count', 'subs', { label: 'Newsletter', show_at: 100 })]));
    assert.deepEqual(numbers(store).metrics['custom.newsletter'], { display: '120', label: 'Newsletter', kind: 'count', exact: true, as_of: '2026-11-02', stale_after_days: 7, bound: 'exact', owner_excluded: false, source: 'news' });
  });

  test('new adapter metric needs no core change', async () => {
    const store = makeStore();
    const r = await go(store, cfg([{ id: 'x', adapter: './acme.js' }], { 'acme.widgets': { show_at: 10, label: 'Widgets' } }));
    assert.equal(r.exit, 0);
    assert.equal(numbers(store).metrics['acme.widgets'].display, '12');
    assert.equal(numbers(store).metrics['acme.widgets'].label, 'Widgets');
  });

  test('unknown state version halts', async () => {
    const store = makeStore();
    store.put('footfall', { [STATE]: JSON.stringify({ version: '2.0', flips: {} }) });
    const before = store.commits('footfall');
    const r = await go(store, cfg([stub(60)]));
    assert.equal(r.exit, 2);
    assert.equal(r.code, 'STATE_INVALID');
    assert.equal(store.commits('footfall'), before, 'nothing is written');
    store.put('footfall', { [STATE]: 'not json at all' });
    assert.equal((await go(store, cfg([stub(60)]))).exit, 2, 'an unreadable State halts too');
    store.put('footfall', { [STATE]: 'null' });
    assert.equal((await go(store, cfg([stub(60)]))).exit, 2, 'a State that is not an object halts too');
  });
});
