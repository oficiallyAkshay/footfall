// Product numbers: the file of each product, the privacy check, "no data yet", the 36-hour rule and the daily and hourly jobs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NO_DATA, buildFile, check, coverage, diagOf, checkPublic, loadProductsConfig, publishedCount, queryFor, read } from '../src/products.js';

const product = { name: 'acme-tool', project: '12', numbers: [
  { key: 'runs', group: 'usage', event: 'run_done', of: 'events' },
  { key: 'teams', group: 'adoption', event: 'team_made', of: 'installs' },
  { key: 'saves', group: 'impact', event: 'time_saved', of: 'events' },
] };
const NOW = Date.parse('2026-12-27T12:00:00Z');
const hoursAgo = (h) => new Date(NOW - h * 3600 * 1000).toISOString();
const quiet = { log() {}, error() {} };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'footfall-products-'));
// A row in the shape the query API answers: installs, active, events, then each listed number.
const ROW = [7, 4, 120, 90, 3, 11];

test('a product with events gets a totals-only file with its usage, adoption and impact numbers', () => {
  const f = buildFile(product, ROW, hoursAgo(0));
  assert.deepEqual(f, { version: '1.0', product: 'acme-tool', generated: hoursAgo(0), status: 'ok', window_days: 30, installs_sending: 7, active_installs: 4, usage: { runs: 90 }, adoption: { teams: 3 }, impact: { saves: 11 } });
  assert.deepEqual(checkPublic(f), []);
});

test('a product with no events says "no data yet" and is not counted as published', () => {
  for (const row of [undefined, [0, 0, 0, 0, 0, 0]]) {
    const f = buildFile(product, row, hoursAgo(0));
    assert.deepEqual(f, { version: '1.0', product: 'acme-tool', generated: hoursAgo(0), status: NO_DATA });
    assert.doesNotMatch(JSON.stringify(f), /"\w+":0/, 'no zeros');
    const r = publishedCount({ 'acme-tool': f }, ['acme-tool'], NOW);
    assert.equal(r.published, 0);
    assert.equal(r.products['acme-tool'], NO_DATA);
  }
});

test('the privacy check fails when an install id, an address or a place is in a file', () => {
  const good = buildFile(product, ROW, hoursAgo(0));
  const planted = [
    { ...good, distinct_id: '0192f3a1-5b7e-7c1d-9a44-3e5f6a7b8c9d' },
    { ...good, ip: '203.0.113.9' },
    { ...good, city: 'Springfield' },
    { ...good, country: 'Wonderland' },
    { ...good, usage: { runs: 90, install_0192f3a1: 1 } },
    { ...good, usage: { runs: 90, someone: 1 } },
    { ...good, usage: { runs: '203.0.113.9' } },
    { ...good, product: 'someone@example.com' },
    { ...good, status: 'Springfield' },
  ];
  for (const f of planted) assert.notEqual(checkPublic(f, product).length, 0, JSON.stringify(f));
  assert.deepEqual(checkPublic(null), ['not an object']);
  assert.ok(checkPublic({ ...good, version: '2.0', generated: 'today', window_days: -1, impact: null }).length >= 4);
});

test('a read never writes a file that fails the privacy check', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'products.config.json'), JSON.stringify({ products: [product] }));
  const fetch = async () => ({ ok: true, json: async () => ({ results: [ROW] }) });
  const lines = [];
  assert.equal(await read({ cwd: dir, outDir: dir, fetch, now: NOW, env: { POSTHOG_READ_KEY: 'k' }, out: { log: (l) => lines.push(l), error() {} } }), 0);
  const file = JSON.parse(fs.readFileSync(path.join(dir, 'products', 'acme-tool.json'), 'utf8'));
  assert.deepEqual(checkPublic(file), []);
  assert.equal(file.installs_sending, 7);
});

test('a read sends the key, the project, a forced refresh and a query that leaves out test events', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'products.config.json'), JSON.stringify({ products: [product] }));
  const seen = [];
  const fetch = async (url, init) => { seen.push({ url, init }); return { ok: true, json: async () => ({ results: [ROW] }) }; };
  await read({ cwd: dir, outDir: dir, fetch, now: NOW, env: { POSTHOG_READ_KEY: 'k' }, out: quiet });
  assert.equal(seen[0].url, 'https://us.posthog.com/api/projects/12/query/');
  assert.equal(seen[0].init.headers.authorization, 'Bearer k');
  const body = JSON.parse(seen[0].init.body);
  assert.equal(body.refresh, 'force_blocking');
  assert.match(body.query.query, /properties\.product = 'acme-tool'/);
  assert.match(body.query.query, /is_test != true/);
  assert.equal(queryFor(product), body.query.query);
});

test('a read keeps going when one product fails, and exits 1 when none can be read, 2 without a key or a config', async () => {
  const dir = tmp();
  const two = { products: [product, { ...product, name: 'other-tool' }] };
  fs.writeFileSync(path.join(dir, 'products.config.json'), JSON.stringify(two));
  const lines = [];
  const out = { log: (l) => lines.push(l), error: (l) => lines.push(l) };
  let n = 0;
  const half = async () => (n++ === 0 ? { ok: false, status: 500 } : { ok: true, json: async () => ({ results: [ROW] }) });
  assert.equal(await read({ cwd: dir, outDir: dir, fetch: half, now: NOW, env: { POSTHOG_READ_KEY: 'k' }, out }), 0);
  assert.ok(lines.some((l) => l.startsWith('skipped acme-tool: answered 500')));
  assert.equal(fs.existsSync(path.join(dir, 'products', 'acme-tool.json')), false);
  assert.equal(await read({ cwd: dir, outDir: dir, fetch: async () => ({ ok: false, status: 403 }), now: NOW, env: { POSTHOG_READ_KEY: 'k' }, out }), 1);
  // A result that carries an extra field the file may not hold is refused, not written.
  assert.equal(await read({ cwd: dir, outDir: tmp(), fetch: async () => ({ ok: true, json: async () => ({}) }), now: NOW, env: { POSTHOG_READ_KEY: 'k' }, out }), 0);
  assert.equal(await read({ cwd: dir, outDir: dir, env: {}, out: quiet }), 2);
  assert.equal(await read({ cwd: tmp(), outDir: dir, env: { POSTHOG_READ_KEY: 'k' }, out: quiet }), 2);
});

test('a file over 36 hours old lowers the published count, and the check writes the count', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'products.config.json'), JSON.stringify({ products: [product, { ...product, name: 'old-tool' }, { ...product, name: 'new-tool' }, { ...product, name: 'gone-tool' }] }));
  fs.mkdirSync(path.join(dir, 'products'));
  const put = (name, f) => fs.writeFileSync(path.join(dir, 'products', `${name}.json`), JSON.stringify(f));
  put('acme-tool', buildFile(product, ROW, hoursAgo(35)));
  put('old-tool', buildFile({ ...product, name: 'old-tool' }, ROW, hoursAgo(37)));
  put('new-tool', buildFile({ ...product, name: 'new-tool' }, undefined, hoursAgo(1)));
  fs.writeFileSync(path.join(dir, 'products', 'gone-tool.json'), 'not json');
  assert.equal(check({ cwd: dir, dir, now: NOW, out: quiet }), 0);
  const r = JSON.parse(fs.readFileSync(path.join(dir, 'products', 'published.json'), 'utf8'));
  assert.equal(r.published, 1);
  assert.deepEqual(r.products, { 'acme-tool': 'fresh', 'old-tool': 'stale', 'new-tool': NO_DATA, 'gone-tool': 'missing' });
  // Two hours later the same file is over the line and the count drops to 0.
  check({ cwd: dir, dir, now: NOW + 2 * 3600 * 1000, out: quiet });
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'products', 'published.json'), 'utf8')).published, 0);
  // A file that fails the privacy check is never counted.
  put('acme-tool', { ...buildFile(product, ROW, hoursAgo(1)), ip: '203.0.113.9' });
  check({ cwd: dir, dir, now: NOW, out: quiet });
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'products', 'published.json'), 'utf8')).products['acme-tool'], 'refused');
});

test('the config refuses a bad name, a duplicate, a bad project, a bad event and a bad host', () => {
  assert.equal(loadProductsConfig({ products: [product] }).host, 'https://us.posthog.com');
  const bad = [
    null, { products: [] }, { products: [product], host: 'http://x.example' },
    { products: [{ ...product, name: "x'; drop" }] }, { products: [product, product] }, { products: [{ ...product, project: 'abc' }] },
    { products: [{ ...product, numbers: [{ key: 'a', group: 'usage', event: "x' or 1=1", of: 'events' }] }] },
    { products: [{ ...product, numbers: [{ key: 'a', group: 'other', event: 'x', of: 'events' }] }] },
    { products: [{ ...product, numbers: [product.numbers[0], product.numbers[0]] }] },
  ];
  for (const raw of bad) assert.throws(() => loadProductsConfig(raw));
});

test('the committed config is valid and lists only products with a project', () => {
  const config = loadProductsConfig(JSON.parse(fs.readFileSync(new URL('../products.config.json', import.meta.url), 'utf8')));
  assert.ok(config.products.length >= 1);
});

test('the coverage file counts published, fault-ready and numbers-complete, and a missing file, a stale file and an extra field each lower the right count', () => {
  const dir = tmp();
  const names = ['ok-tool', 'gone-tool', 'old-tool', 'extra-tool'];
  const p = (name) => ({ ...product, name, fields: ['team'] });
  fs.writeFileSync(path.join(dir, 'products.config.json'), JSON.stringify({ products: names.map(p) }));
  fs.mkdirSync(path.join(dir, 'products'));
  const put = (name, f) => fs.writeFileSync(path.join(dir, 'products', `${name}.json`), JSON.stringify(f));
  const good = { schema: 1, extra: 0 };
  put('ok-tool', buildFile(p('ok-tool'), ROW, hoursAgo(1), good));
  put('old-tool', buildFile(p('old-tool'), ROW, hoursAgo(40), good));
  put('extra-tool', buildFile(p('extra-tool'), ROW, hoursAgo(1), { schema: 2, extra: 1 }));
  check({ cwd: dir, dir, now: NOW, out: quiet });
  const c = JSON.parse(fs.readFileSync(path.join(dir, 'posthog-coverage.json'), 'utf8'));
  assert.equal(c.at, new Date(NOW).toISOString());
  assert.deepEqual([c.products_published, c.products_fault_ready, c.products_numbers_complete], [2, 1, 2]);
  assert.equal(c.products['ok-tool'].published, null);
  assert.equal(c.products['gone-tool'].published, 'missing');
  assert.equal(c.products['old-tool'].published, 'stale');
  assert.equal(c.products['extra-tool'].fault_ready, 'field outside the listed fields');
  assert.equal(c.products['extra-tool'].numbers_complete, null);
  // Without a diag_schema of 1 or more, or with a number left out, the product misses that count only.
  const files = { 'ok-tool': buildFile(p('ok-tool'), ROW, hoursAgo(1), { schema: 0, extra: 0 }) };
  assert.equal(coverage(files, [p('ok-tool')], NOW).products['ok-tool'].fault_ready, 'diag_schema below 1');
  delete files['ok-tool'].usage.runs;
  const r = coverage(files, [p('ok-tool')], NOW);
  assert.equal(r.products['ok-tool'].numbers_complete, 'missing number runs');
  assert.equal(r.products_published, 1);
});

test('only counts leave the daily event check: extra fields are counted, never named', () => {
  const row = [JSON.stringify({ product: 'acme-tool', diag_schema: 3, team: 'a', $ip: 'x', city: 'Springfield', is_test: false })];
  assert.deepEqual(diagOf({ ...product, fields: ['team'] }, row), { schema: 3, extra: 1 });
  assert.equal(diagOf(product, [null]), undefined);
  assert.equal(diagOf(product, ['not json']), undefined);
  assert.throws(() => loadProductsConfig({ products: [{ ...product, fields: ['Bad Name'] }] }));
});

test('a product whose daily event cannot be read is still written and the log names it', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'products.config.json'), JSON.stringify({ products: [product] }));
  const lines = [];
  let n = 0;
  const fetch = async () => (n++ === 0 ? { ok: true, json: async () => ({ results: [ROW] }) } : { ok: false, status: 500 });
  assert.equal(await read({ cwd: dir, outDir: dir, fetch, now: NOW, env: { POSTHOG_READ_KEY: 'k' }, out: { log: (l) => lines.push(l), error() {} } }), 0);
  assert.ok(lines.some((l) => l.startsWith('no daily event for acme-tool: answered 500')));
  assert.equal(fs.existsSync(path.join(dir, 'products', 'acme-tool.json')), true);
});
