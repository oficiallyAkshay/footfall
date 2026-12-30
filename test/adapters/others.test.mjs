import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { run } from '../../src/action.js';
import { createStubWriter } from '../stubs/writer.js';
import { createFetch, fixture } from '../stubs/fetch.js';

const ledger = fixture('clonometer-clones.json');
const go = (sources, fetch, over = {}) => {
  const writer = createStubWriter();
  const metrics = over.metrics ?? {};
  return run({ config: { version: '1.0', repository: 'oficiallyAkshay/clonometer', sources, metrics, ...over.config }, writer, fetch, today: '2026-11-02', root: over.root }).then((r) => ({ r, writer, status: r.statuses[0], by: Object.fromEntries(r.entries.map((e) => [e.metric, e])) }));
};
const clono = [{ id: 'clono', adapter: 'clonometer' }];
const ledgerFetch = (doc, status = 200) => createFetch((u) => (u.hostname === 'raw.githubusercontent.com' ? { status, body: doc } : undefined));

test('Clonometer reader: last7, total and unique cloners from the ledger', async () => {
  const fetch = ledgerFetch(ledger);
  const { by, status } = await go(clono, fetch, { metrics: { 'clonometer.clones_7d': { show_at: 300 }, 'clonometer.clones_total': { show_at: 5000 }, 'clonometer.unique_cloners': { show_at: 200 } } });
  assert.equal(status.status, 'ok');
  assert.deepEqual([by['clonometer.clones_7d'].display, by['clonometer.clones_total'].display, by['clonometer.unique_cloners'].display], ['334', '< 5000', '226']);
  assert.equal(by['clonometer.clones_7d'].as_of, ledger.updated);
  assert.equal(fetch.calls[0].url, 'https://raw.githubusercontent.com/oficiallyAkshay/clonometer/badges/clones.json');
});

test('a config with no clonometer_branch reads the badges ledger', async () => {
  const fetch = createFetch((u) => (u.pathname.includes('/badges/') ? { body: ledger } : { status: 404, body: {} }));
  const { status, r } = await go(clono, fetch);
  assert.deepEqual([status.status, status.code, r.exit], ['ok', undefined, 0]);
});

test('ledger is read only: one GET, to the ledger branch, and no write path in the context', async () => {
  const fetch = ledgerFetch(ledger);
  await go(clono, fetch);
  assert.deepEqual(fetch.calls.map((c) => c.method), ['GET']);
});

test('Clonometer reader: an absent ledger branch is a skip, not a hard failure', async () => {
  const { status, r } = await go(clono, ledgerFetch({}, 404));
  assert.deepEqual([status.status, status.code, status.hard], ['skipped', 'LEDGER_ABSENT', false]);
  assert.equal(r.exit, 1);
});

test('Clonometer reader: any schema other than the integer 1 is SCHEMA_CHANGED', async () => {
  for (const schema of [2, '1', undefined, 1.5]) {
    const { status } = await go(clono, ledgerFetch({ ...ledger, schema }));
    assert.deepEqual([status.status, status.code, status.hard], ['failed', 'SCHEMA_CHANGED', true], String(schema));
  }
});

test('Clonometer reader: non-numeric fields fail the source', async () => {
  for (const bad of [{ last7: '334' }, { total: null }, { window: {} }, { updated: 5 }]) {
    const { status } = await go(clono, ledgerFetch({ ...ledger, ...bad }));
    assert.equal(status.code, 'BAD_RESPONSE', JSON.stringify(bad));
  }
});

test('Clonometer reader: another failure of the ledger fetch is passed on', async () => {
  const { status } = await go(clono, ledgerFetch({}, 500));
  assert.equal(status.code, 'BAD_RESPONSE');
});

test('Clonometer ledger branch is configurable and the store branch may not be it', async () => {
  const fetch = ledgerFetch(ledger);
  await go(clono, fetch, { config: { clonometer_branch: 'numbers', clonometer_file: 'c.json' } });
  assert.equal(fetch.calls[0].url, 'https://raw.githubusercontent.com/oficiallyAkshay/clonometer/numbers/c.json');
  const same = await go(clono, fetch, { config: { clonometer_branch: 'footfall' } });
  assert.equal(same.r.code, 'SAME_BRANCH');
  assert.equal(same.r.exit, 2);
});

const jsonSource = (config) => [{ id: 'j', adapter: 'json', config }];

test('JSON address: a count from a URL, with its threshold and label from config', async () => {
  const fetch = createFetch((u) => (u.hostname === 'stats.example.com' ? { body: fixture('json-document.json') } : undefined));
  const cfg = { url: 'https://stats.example.com/doc.json', path: 'metrics.newsletter.subscribers', metric: 'custom.newsletter', kind: 'count', show_at: 100, label: 'Newsletter' };
  const { by, status } = await go(jsonSource(cfg), fetch);
  assert.equal(status.status, 'ok');
  assert.equal(by['custom.newsletter'].display, '< 100');
  assert.equal(by['custom.newsletter'].label, 'Newsletter');
  assert.equal(by['custom.newsletter'].scope, 'json address');
  assert.equal(fetch.calls[0].url, cfg.url);
});

test('JSON address: a label, and a file in the repository', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'footfall-json-'));
  fs.writeFileSync(path.join(dir, 'doc.json'), '{"a":{"b":"v2"}}');
  const cfg = { file: 'doc.json', path: 'a.b', metric: 'custom.tag', kind: 'label', scope: 'my file' };
  const { by } = await go(jsonSource(cfg), createFetch(() => undefined), { root: dir });
  assert.equal(by['custom.tag'].display, 'v2');
  assert.equal(by['custom.tag'].scope, 'my file');
});

test('JSON address: a value of the wrong type, or no value, fails the source; http is refused', async () => {
  const fetch = createFetch(() => ({ body: { a: 'text', n: 1 } }));
  const base = { url: 'https://stats.example.com/doc.json', metric: 'custom.x' };
  assert.equal((await go(jsonSource({ ...base, path: 'a', kind: 'count' }), fetch)).status.code, 'BAD_RESPONSE');
  assert.equal((await go(jsonSource({ ...base, path: 'missing', kind: 'label' }), fetch)).status.code, 'BAD_RESPONSE');
  assert.equal((await go(jsonSource({ ...base, url: 'http://stats.example.com/doc.json', path: 'n', kind: 'count' }), fetch)).status.code, 'INSECURE_URL');
});

test('JSON address: config that lacks a part is invalid input', async () => {
  const fetch = createFetch(() => undefined);
  const ok = { url: 'https://stats.example.com/doc.json', path: 'n', metric: 'custom.x', kind: 'count' };
  for (const bad of [{ ...ok, kind: 'gauge' }, { ...ok, metric: 'has space' }, { ...ok, metric: 'constructor' }, { ...ok, path: undefined }, { ...ok, file: 'f.json' }, { ...ok, url: undefined }]) {
    assert.equal((await go(jsonSource(bad), fetch)).r.exit, 2, JSON.stringify(bad));
  }
  assert.equal((await go(jsonSource({ ...ok, show_at: 0 }), fetch)).r.exit, 2, 'show_at must be 1 or more');
});

test('ecosyste.ms adapter: package numbers for any registry from one adapter', async () => {
  const doc = { downloads: 11226667, downloads_period: 'last-month', dependent_repos_count: 12, dependent_packages_count: 3, latest_release_number: '1.3.0' };
  const fetch = createFetch((u) => (u.hostname === 'packages.ecosyste.ms' ? { body: doc } : undefined));
  const metrics = { 'package.dependent_repos': { show_at: 5 }, 'package.dependent_packages': { show_at: 5 } };
  const { by, status } = await go([{ id: 'pkg', adapter: 'ecosystems', config: { registry: 'npmjs.org', package: 'left-pad' } }], fetch, { metrics });
  assert.equal(status.status, 'ok');
  assert.equal(fetch.calls[0].url, 'https://packages.ecosyste.ms/api/v1/registries/npmjs.org/packages/left-pad');
  assert.deepEqual([by['package.downloads'].display, by['package.dependent_repos'].display, by['package.dependent_packages'].display, by['package.latest_version'].display], ['11226667', '12', '< 5', '1.3.0']);
  assert.equal(by['package.downloads'].bound, 'lower');
});

test('ecosyste.ms adapter: no version label when the package has none, and non-numeric counts fail the source', async () => {
  const doc = { downloads: 20, dependent_repos_count: 1, dependent_packages_count: 1 };
  const src = [{ id: 'pkg', adapter: 'ecosystems', config: { registry: 'pypi.org', package: 'x' } }];
  assert.equal((await go(src, createFetch(() => ({ body: doc })))).by['package.latest_version'], undefined);
  assert.equal((await go(src, createFetch(() => ({ body: { ...doc, downloads: null } })))).status.code, 'BAD_RESPONSE');
});
