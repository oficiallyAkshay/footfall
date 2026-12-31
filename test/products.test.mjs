// Product numbers: the file of each product, the privacy check, "no data yet", the 36-hour rule and the hourly job.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NO_DATA, buildFile, check, coverage, diagOf, checkPublic, loadProductsConfig, publishedCount, readProducts, queryFor, read, totalsQueryFor } from '../src/products.js';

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

test('an answer with no result row exits 1 and leaves the last file as it was', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'products.config.json'), JSON.stringify({ products: [product] }));
  const good = async () => ({ ok: true, json: async () => ({ results: [ROW] }) });
  const env = { POSTHOG_READ_KEY: 'k' };
  assert.equal(await read({ cwd: dir, outDir: dir, fetch: good, now: NOW, env, out: quiet }), 0);
  const target = path.join(dir, 'products', 'acme-tool.json');
  const before = fs.readFileSync(target, 'utf8');
  for (const body of [{}, { results: [] }]) {
    const lines = [];
    const out = { log: (l) => lines.push(l), error() {} };
    assert.equal(await read({ cwd: dir, outDir: dir, fetch: async () => ({ ok: true, json: async () => body }), now: NOW + 3600000, env, out }), 1);
    assert.ok(lines.some((l) => l.startsWith('skipped acme-tool: the answer has no result row')));
    assert.equal(fs.readFileSync(target, 'utf8'), before);
  }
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

test('a read keeps going when one product fails and then exits 4, exits 1 when none can be read, 2 without a key or a config', async () => {
  const dir = tmp();
  const two = { products: [product, { ...product, name: 'other-tool' }] };
  fs.writeFileSync(path.join(dir, 'products.config.json'), JSON.stringify(two));
  const lines = [];
  const out = { log: (l) => lines.push(l), error: (l) => lines.push(l) };
  let n = 0;
  const half = async () => (n++ === 0 ? { ok: false, status: 500 } : { ok: true, json: async () => ({ results: [ROW] }) });
  assert.equal(await read({ cwd: dir, outDir: dir, fetch: half, now: NOW, env: { POSTHOG_READ_KEY: 'k' }, out }), 4);
  assert.equal(fs.existsSync(path.join(dir, 'products', 'other-tool.json')), true);
  assert.ok(lines.some((l) => l.startsWith('skipped acme-tool: answered 500')));
  assert.ok(lines.includes('::warning::products skipped: acme-tool'));
  assert.equal(fs.existsSync(path.join(dir, 'products', 'acme-tool.json')), false);
  assert.equal(await read({ cwd: dir, outDir: dir, fetch: async () => ({ ok: false, status: 403 }), now: NOW, env: { POSTHOG_READ_KEY: 'k' }, out }), 1);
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

const FIVE = ['outcome-factory', 'ensemble', 'swarmjanitor', 'poolshark', 'spillproof'];
const shipped = () => JSON.parse(fs.readFileSync(new URL('../products.config.json', import.meta.url), 'utf8'));

test('the shipped config lists exactly the five products, each with a report event and fields', () => {
  const cfg = loadProductsConfig(shipped());
  assert.deepEqual(cfg.products.map((p) => p.name), FIVE);
  for (const p of cfg.products) {
    assert.match(p.daily_event, /^[a-z_]+$/, p.name);
    assert.ok(p.fields.length > 0, p.name);
    assert.match(p.project, /^\d+$/);
  }
});

// What the shipped config must hold: the five names in order, and for each product that sends telemetry a daily event and fields.
const problems = (raw) => {
  const out = [];
  const names = raw.products.map((p) => p.name);
  if (names.join() !== FIVE.join()) out.push('products are not the five');
  for (const p of raw.products) if (p.project && (!p.daily_event || !(p.fields ?? []).length)) out.push(`${p.name}: no daily_event or fields`);
  return out;
};

test('the check on the shipped config fails on a sixth product, a missing product or a product with no daily_event or fields', () => {
  const bad = (edit) => { const c = shipped(); edit(c); return problems(c); };
  assert.deepEqual(problems(shipped()), []);
  assert.notEqual(bad((c) => c.products.push({ name: 'extra-tool', project: '1', numbers: [], daily_event: 'x', fields: ['a'] })).length, 0);
  assert.notEqual(bad((c) => c.products.pop()).length, 0);
  assert.notEqual(bad((c) => { c.products[0] = { ...c.products[0], name: 'mission-status' }; }).length, 0);
  assert.notEqual(bad((c) => { delete c.products[1].daily_event; }).length, 0);
  assert.notEqual(bad((c) => { c.products[2].fields = []; }).length, 0);
});

test('a product with no PostHog project is written as "no data yet" without a query', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'products.config.json'), JSON.stringify({ products: [{ name: 'quiet-tool', numbers: [] }] }));
  let asked = 0;
  const fetch = async () => { asked++; return { ok: true, json: async () => ({ results: [] }) }; };
  assert.equal(await read({ cwd: dir, outDir: dir, fetch, now: NOW, env: { POSTHOG_READ_KEY: 'k' }, out: quiet }), 0);
  assert.equal(asked, 0);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'products', 'quiet-tool.json'), 'utf8')).status, NO_DATA);
});

const totalled = { name: 'acme-tool', project: '12', daily_event: 'report', numbers: [
  { key: 'runs', group: 'usage', event: 'run_done', of: 'events' },
  { key: 'sent', group: 'usage', event: 'report', of: 'sum', field: 'sent' },
  { key: 'done', group: 'impact', event: 'report', of: 'max', field: 'totals.done' },
  { key: 'open', group: 'usage', event: 'report', of: 'latest', field: 'open' },
  { key: 'unique_users', group: 'adoption', event: 'report', of: 'installs', all_time: true },
] };

test('a total adds a field up over all time; highest and newest are taken for each install first', () => {
  const [p] = loadProductsConfig({ products: [totalled] }).products;
  assert.doesNotMatch(queryFor(p).split(' where ')[1], /interval/, 'the headline is all time');
  assert.match(queryFor(p), /countDistinctIf\(distinct_id, timestamp > now\(\) - interval 30 day\)/);
  assert.match(queryFor(p), /countIf\(event = 'run_done' and timestamp > now\(\) - interval 30 day\)/);
  assert.match(queryFor(p), /countDistinctIf\(distinct_id, event = 'report'\)/);
  const q = totalsQueryFor(p);
  assert.match(q, /^select sum\(t0\), sum\(t1\), sum\(t2\) from \(select /);
  assert.match(q, /sumIf\(toFloat\(properties\.sent\), event = 'report' and toFloat\(properties\.sent\) >= 0\) as t0/);
  assert.match(q, /maxIf\(toFloat\(properties\.totals\.done\), [^)]*\)[^,]* as t1/);
  assert.match(q, /argMaxIf\(toFloat\(properties\.open\), timestamp, .*interval 30 day.* as t2/);
  assert.match(q, /group by distinct_id\)$/);
  assert.equal(totalsQueryFor(product), null);
});

test('a total is a whole count, and a field no event holds is left out, never 0', () => {
  const f = buildFile(totalled, [7, 4, 120, 90, 9], hoursAgo(0), undefined, [1234.9, null, 0]);
  assert.deepEqual(f.usage, { runs: 90, sent: 1234, open: 0 });
  assert.deepEqual(f.impact, {});
  assert.deepEqual(f.adoption, { unique_users: 9 });
  assert.deepEqual(checkPublic(f, totalled), []);
  assert.deepEqual(buildFile(totalled, [7, 4, 120, 90, 9], hoursAgo(0), undefined, [-1, 'x', undefined]).usage, { runs: 90 });
});

test('a total needs a field with a safe name', () => {
  for (const field of [undefined, 'Bad Name', "a') or 1", 'a..b']) {
    assert.throws(() => loadProductsConfig({ products: [{ ...totalled, numbers: [{ key: 'sent', group: 'usage', event: 'report', of: 'sum', field }] }] }), /field/);
  }
});

test('a product whose events carry no product property is told apart by its event names', () => {
  const [p] = loadProductsConfig({ products: [{ ...totalled, untagged: true }] }).products;
  for (const q of [queryFor(p), totalsQueryFor(p)]) assert.match(q, /\(properties\.product = 'acme-tool' or \(properties\.product is null and event in \('report', 'run_done'\)\)\)/);
});

test('a read asks for the totals and writes them', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'products.config.json'), JSON.stringify({ products: [totalled] }));
  const fetch = async (url, init) => {
    const q = JSON.parse(init.body).query.query;
    return { ok: true, json: async () => ({ results: [q.startsWith('select sum(') ? [5, 6, 7] : [1, 1, 3, 2, 1]] }) };
  };
  await read({ cwd: dir, outDir: dir, fetch, now: NOW, env: { POSTHOG_READ_KEY: 'k' }, out: quiet });
  const file = JSON.parse(fs.readFileSync(path.join(dir, 'products', 'acme-tool.json'), 'utf8'));
  assert.deepEqual([file.usage, file.impact], [{ runs: 2, sent: 5, open: 7 }, { done: 6 }]);
});

test('the shipped config asks for the numbers each website shows', () => {
  const keys = Object.fromEntries(loadProductsConfig(shipped()).products.map((p) => [p.name, p.numbers.map((n) => `${n.group}.${n.key}`)]));
  const want = {
    'outcome-factory': ['impact.tickets_done', 'usage.tickets_open', 'usage.outcomes_open', 'impact.outcomes_done', 'usage.pull_requests', 'usage.runs_total', 'usage.runs_failed'],
    ensemble: ['usage.messages_sent', 'usage.minutes_talked', 'usage.active_minutes', 'usage.sessions'],
    swarmjanitor: ['usage.runs', 'impact.hot_spells_ended', 'impact.agents_run', 'impact.fleet_size_supported', 'impact.gb_saved'],
    poolshark: ['impact.credit_used_usd', 'usage.pools', 'usage.keys'],
  };
  for (const [name, list] of Object.entries(want)) for (const k of [...list, 'adoption.unique_users']) assert.ok(keys[name].includes(k), `${name} ${k}`);
  const sj = loadProductsConfig(shipped()).products.find((p) => p.name === 'swarmjanitor').numbers;
  const pick = (k) => sj.find((n) => n.key === k);
  assert.deepEqual([pick('agents_run').of, pick('agents_run').field], ['sum', 'agents_run']);
  assert.deepEqual([pick('fleet_size_supported').of, pick('fleet_size_supported').field], ['max', 'fleet_size_max']);
  assert.deepEqual([pick('gb_saved').of, pick('gb_saved').field], ['sum', 'gb_freed']);
  const en = loadProductsConfig(shipped()).products.find((p) => p.name === 'ensemble').numbers.find((n) => n.key === 'sessions');
  assert.deepEqual([en.of, en.field], ['sum', 'sessions_used']);
  // A number with no events stays out of the file, never 0.
  const totalsOf = sj.filter((n) => ['sum', 'max', 'latest'].includes(n.of));
  const f = buildFile({ name: 'swarmjanitor', project: '1', numbers: sj }, [3, 2, 5, 5, 3], hoursAgo(0), undefined, totalsOf.map((n) => (n.key === 'gb_saved' ? null : 4)));
  assert.ok(!('gb_saved' in f.impact) && f.impact.agents_run === 4 && f.impact.fleet_size_supported === 4);
});

const staged = { name: 'acme-tool', project: '12', daily_event: 'report', numbers: [
  { key: 'open', group: 'usage', event: 'report', of: 'latest', fields: ['stage.new', 'stage.ready'] },
] };

test('a latest number adds several fields of one newest event, and is left out only when none is there', () => {
  const [p] = loadProductsConfig({ products: [staged] }).products;
  const a = 'toFloat(properties.stage.new)', b = 'toFloat(properties.stage.ready)';
  // One argMaxIf over the whole addition, so every field comes from the same event; a missing field adds 0.
  assert.ok(totalsQueryFor(p).includes(`argMaxIf(if(${a} >= 0, ${a}, 0) + if(${b} >= 0, ${b}, 0), timestamp, event = 'report' and (${a} >= 0 or ${b} >= 0) and timestamp > now() - interval 30 day) as t0`), totalsQueryFor(p));
  assert.deepEqual(buildFile(p, [1, 1, 3], hoursAgo(0), undefined, [null]).usage, {});
});

test('only a latest number takes a list of fields, each with a safe name, and never beside a single field', () => {
  const bad = [{ fields: [] }, { fields: 'stage.new' }, { fields: ['stage.new', "a') or 1"] }, { fields: ['stage.new'], field: 'open' }, { of: 'sum', fields: ['stage.new'] }, { of: 'max', field: 'done', fields: ['stage.new'] }];
  for (const edit of bad) {
    assert.throws(() => loadProductsConfig({ products: [{ ...staged, numbers: [{ ...staged.numbers[0], ...edit }] }] }), /field/, JSON.stringify(edit));
  }
});

test('the shipped config reads outcome-factory done outcomes and open tickets from fields its events hold', () => {
  const numbers = loadProductsConfig(shipped()).products[0].numbers;
  const of = (key) => numbers.find((n) => n.key === key);
  assert.equal(of('outcomes_done').field, 'outcomes.done');
  assert.deepEqual(of('tickets_open').fields, ['new', 'ready', 'running', 'waiting'].map((s) => `tickets.by_stage.${s}`));
});

test('unique_users counts the installs that ever sent any event of the product, filtered as installs_sending is', () => {
  const sending = loadProductsConfig(shipped()).products.filter((p) => p.project);
  assert.equal(sending.length, 5);
  for (const p of sending.filter((x) => !x.no_install_id)) {
    const [columns, where] = queryFor(p).split(' from events where ');
    const at = p.numbers.filter((n) => n.of === 'events' || n.of === 'installs').findIndex((n) => n.key === 'unique_users');
    assert.equal(columns.replace(/^select /, '').split(/, (?=count)/)[3 + at], 'countDistinct(distinct_id)', p.name);
    assert.ok(!where.includes('undefined'), p.name);
  }
});

test('only a count of installs may leave out its event', () => {
  const one = (of) => ({ products: [{ ...product, numbers: [{ key: 'n', group: 'usage', of }] }] });
  assert.match(queryFor(loadProductsConfig(one('installs')).products[0]), /countDistinctIf\(distinct_id, timestamp > now\(\) - interval 30 day\)(, [^,]*)* from/);
  assert.throws(() => loadProductsConfig(one('events')), /event/);
});

const anon = { name: 'acme-tool', project: '12', daily_event: 'daily', no_install_id: true, numbers: [
  { key: 'installs', group: 'adoption', event: 'installed', of: 'events', all_time: true },
  { key: 'runs', group: 'usage', event: 'daily', of: 'sum', field: 'runs' },
  { key: 'open_leaks', group: 'usage', event: 'daily', of: 'latest', field: 'open_leaks' },
] };

test('a product with no install id never counts by id, and its file has no install counts', () => {
  const [p] = loadProductsConfig({ products: [anon] }).products;
  assert.doesNotMatch(queryFor(p), /distinct/i);
  assert.match(queryFor(p), /^select 0, 0, count\(\), countIf\(event = 'installed'\) from /);
  assert.match(totalsQueryFor(p), /sumIf\(toFloat\(properties\.open_leaks\), event = 'daily' and toFloat\(properties\.open_leaks\) >= 0 and toDate\(timestamp\) = \(select max\(toDate\(timestamp\)\) from events where .*>= 0\)\) as t1/);
  assert.doesNotMatch(totalsQueryFor(p), /today\(\)/);
  assert.doesNotMatch(totalsQueryFor(p), /argMax/);
  const f = buildFile(p, [0, 0, 9, 2], hoursAgo(1), undefined, [40, null]);
  assert.deepEqual(f, { version: '1.0', product: 'acme-tool', generated: hoursAgo(1), status: 'ok', window_days: 30, usage: { runs: 40 }, adoption: { installs: 2 }, impact: {} });
  assert.deepEqual(checkPublic(f, p), []);
  assert.equal(publishedCount({ 'acme-tool': f }, ['acme-tool'], NOW).products['acme-tool'], 'fresh');
  assert.deepEqual(checkPublic({ ...f, installs_sending: 3 }, p), ['installs_sending']);
  assert.deepEqual(checkPublic({ ...f, installs_sending: 3 }), ['active_installs']);
  assert.deepEqual(checkPublic(f, product).filter((x) => ['installs_sending', 'active_installs'].includes(x)), ['installs_sending', 'active_installs']);
  assert.deepEqual(buildFile(p, [0, 0, 0, 0], hoursAgo(1)).status, NO_DATA);
});

test('a product with no install id refuses a number that needs one', () => {
  for (const edit of [{ of: 'installs' }, { of: 'max', field: 'runs' }]) {
    assert.throws(() => loadProductsConfig({ products: [{ ...anon, numbers: [{ key: 'n', group: 'usage', event: 'daily', ...edit }] }] }), /install id/);
  }
});

test('the shipped config reads the new report events', () => {
  const by = Object.fromEntries(loadProductsConfig(shipped()).products.map((p) => [p.name, p]));
  const sj = by.swarmjanitor;
  assert.equal(sj.daily_event, 'usage_hourly');
  assert.deepEqual(sj.numbers.filter((n) => n.event && n.key !== 'engine_starts').map((n) => `${n.key}:${n.event}`), ['daily_reports', 'installs_reporting', 'runs', 'hot_spells_ended', 'agents_run', 'fleet_size_supported', 'gb_saved'].map((k) => `${k}:usage_hourly`));
  for (const f of ['minutes', 'rss_mb_peak', 'runs', 'fleet_size_max', 'new_install', 'diag_schema']) assert.ok(sj.fields.includes(f), f);
  assert.equal(by.ensemble.daily_event, 'daily_summary');
  assert.deepEqual(diagOf(by.ensemble, [{ product: 'ensemble', diag_schema: 1 }]), { schema: 1, extra: 0 });
  const sp = by.spillproof;
  assert.deepEqual([sp.project, sp.daily_event, sp.no_install_id], ['673207', 'daily', true]);
  assert.deepEqual(sp.numbers.map((n) => `${n.group}.${n.key}:${n.of}`), ['adoption.installs:events', 'usage.runs:sum', 'impact.finds:sum', 'impact.fixed:sum', 'impact.open_leaks:latest', 'adoption.repos_protected:latest']);
  assert.deepEqual(diagOf(sp, [{ product: 'spillproof', runs: 1, system: 'x', version: '1', diag_schema: 1 }]), { schema: 1, extra: 0 });
});

test('the workflow reads PostHog on every scheduled run, once a day, and saves the count even after a failed read', () => {
  const yml = fs.readFileSync(new URL('../.github/workflows/products.yml', import.meta.url), 'utf8');
  assert.deepEqual([...yml.matchAll(/cron: "([^"]+)"/g)].map((m) => m[1]), ['23 4 * * *']);
  assert.doesNotMatch(yml, /github\.event\.schedule/);
  assert.match(yml, /name: Save to the footfall branch\n {8}if: \$\{\{ !cancelled\(\) \}\}/);
});

test('the workflow clones the footfall branch shallow and retries a failed clone before it gives up', () => {
  const yml = fs.readFileSync(new URL('../.github/workflows/products.yml', import.meta.url), 'utf8');
  assert.match(yml, /git clone --quiet --depth 1 --branch footfall --single-branch/);
  assert.match(yml, /for attempt in 1 2 3/);
});

test('the save step calls the save script', () => {
  const yml = fs.readFileSync(new URL('../.github/workflows/products.yml', import.meta.url), 'utf8');
  assert.match(yml, /sh scripts\/save-store\.sh store /);
});

test('a no-install-id product with a daily event dated today and open_leaks 0 keeps the 0 and is complete', () => {
  const sp = { name: 'acme-scan', project: '12', daily_event: 'daily', no_install_id: true, numbers: [
    { key: 'open_leaks', group: 'impact', event: 'daily', of: 'latest', field: 'open_leaks' },
  ] };
  const [p] = loadProductsConfig({ products: [sp] }).products;
  assert.doesNotMatch(totalsQueryFor(p), /today\(\)/);
  const f = buildFile(p, [0, 0, 5], hoursAgo(1), { schema: 1, extra: 0 }, [0]);
  assert.equal(f.impact.open_leaks, 0);
  const c = coverage({ 'acme-scan': f }, [p], NOW);
  assert.equal(c.products['acme-scan'].numbers_complete, null);
});

test('a product with no daily event in 36 hours misses lines 2 and 3, and the query holds the window', () => {
  const p = { ...product, name: 'old-daily', fields: ['team'] };
  const file = buildFile(p, ROW, hoursAgo(1), diagOf(p, []));
  const r = coverage({ 'old-daily': file }, [p], NOW);
  assert.equal(r.products['old-daily'].fault_ready, 'no daily event in 36 hours');
  assert.equal(r.products['old-daily'].numbers_complete, 'no daily event in 36 hours');
  assert.deepEqual([r.products_fault_ready, r.products_numbers_complete], [0, 0]);
});

test('the daily event is asked for only within the last 36 hours', async () => {
  const bodies = [];
  const fetchFn = async (_u, init) => { bodies.push(String(init.body)); return { ok: true, status: 200, json: async () => ({ results: [ROW] }) }; };
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'products.config.json'), JSON.stringify({ products: [{ ...product, fields: ['team'] }] }));
  await read({ cwd: dir, outDir: dir, out: quiet, fetch: fetchFn, env: { POSTHOG_READ_KEY: 'k' } });
  assert.ok(bodies.some((b) => b.includes(`order by timestamp desc limit 1`) && b.includes('interval 36 hour')));
});

test('an hourly read and check make no change to any file when only a generated time moved', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'products.config.json'), JSON.stringify({ products: [product] }));
  const fetch = async () => ({ ok: true, json: async () => ({ results: [ROW] }) });
  const env = { POSTHOG_READ_KEY: 'k' };
  const files = ['products/acme-tool.json', 'products/published.json', 'posthog-coverage.json'];
  const text = () => files.map((f) => fs.readFileSync(path.join(dir, f), 'utf8'));
  const hour = 3600 * 1000;
  await read({ cwd: dir, outDir: dir, fetch, now: NOW, env, out: quiet });
  check({ cwd: dir, dir, now: NOW, out: quiet });
  const before = text();
  await read({ cwd: dir, outDir: dir, fetch, now: NOW + hour, env, out: quiet });
  check({ cwd: dir, dir, now: NOW + hour, out: quiet });
  assert.deepEqual(text(), before);
  // A changed number is written with its new time.
  const more = async () => ({ ok: true, json: async () => ({ results: [[7, 4, 121, 91, 3, 11]] }) });
  await read({ cwd: dir, outDir: dir, fetch: more, now: NOW + 2 * hour, env, out: quiet });
  assert.equal(JSON.parse(text()[0]).usage.runs, 91);
  // An unchanged file is renewed after a day, so it never reads as stale.
  await read({ cwd: dir, outDir: dir, fetch: more, now: NOW + 27 * hour, env, out: quiet });
  assert.equal(JSON.parse(text()[0]).generated, new Date(NOW + 27 * hour).toISOString());
});

test('a daily check renews the time of the published and coverage files, and a read renews a product file with unchanged numbers', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'products.config.json'), JSON.stringify({ products: [product] }));
  fs.mkdirSync(path.join(dir, 'products'));
  const hour = 3600 * 1000;
  const put = (f) => fs.writeFileSync(path.join(dir, 'products', 'acme-tool.json'), JSON.stringify(f));
  const json = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  put(buildFile(product, ROW, new Date(NOW).toISOString()));
  check({ cwd: dir, dir, now: NOW, out: quiet });
  const later = NOW + 20 * hour;
  put(buildFile(product, ROW, new Date(NOW).toISOString()));
  check({ cwd: dir, dir, now: later, out: quiet });
  assert.equal(json('posthog-coverage.json').at, new Date(later).toISOString());
  assert.equal(json('products/published.json').generated, new Date(later).toISOString());
  const fetch = async () => ({ ok: true, json: async () => ({ results: [ROW] }) });
  await read({ cwd: dir, outDir: dir, fetch, now: later, env: { POSTHOG_READ_KEY: 'k' }, out: quiet });
  assert.equal(json('products/acme-tool.json').generated, new Date(later).toISOString());
});

test('a number key with a digit passes the config check and the public file check', () => {
  const keyed = { ...product, numbers: [{ key: 'runs_24h', group: 'usage', event: 'run_done', of: 'events' }] };
  const [p] = loadProductsConfig({ products: [keyed] }).products;
  const f = buildFile(p, [7, 4, 120, 90], hoursAgo(0));
  assert.deepEqual(f.usage, { runs_24h: 90 });
  assert.deepEqual(checkPublic(f, p), []);
});

test('products and totals keep no copy of the network call or the file write', () => {
  for (const f of ['src/products.js', 'src/totals.js']) {
    const text = fs.readFileSync(f, 'utf8');
    assert.match(text, /core\/client\.js/);
    assert.match(text, /core\/files\.js/);
    assert.doesNotMatch(text, /fetchFn\(|writeFileSync\(target/);
  }
});

test('a read deletes the file of a product no longer in the config, and keeps the published file', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'products.config.json'), JSON.stringify({ products: [product] }));
  fs.mkdirSync(path.join(dir, 'products'));
  for (const name of ['gone-tool.json', 'published.json', 'notes.txt']) fs.writeFileSync(path.join(dir, 'products', name), '{}');
  const fetch = async () => ({ ok: true, json: async () => ({ results: [ROW] }) });
  await read({ cwd: dir, outDir: dir, fetch, now: NOW, env: { POSTHOG_READ_KEY: 'k' }, out: quiet });
  assert.deepEqual(fs.readdirSync(path.join(dir, 'products')).sort(), ['acme-tool.json', 'notes.txt', 'published.json']);
});

test('a bad products file ends read and check with one named error', async () => {
  for (const text of ['not json', '{"products": []}']) {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, 'products.config.json'), text);
    assert.throws(() => readProducts(dir), /^Error: products config: /);
    for (const run of [() => check({ cwd: dir, dir, now: NOW, out: { log() {}, error: (m) => errors.push(m) } }), () => read({ cwd: dir, outDir: dir, env: { POSTHOG_READ_KEY: 'k' }, out: { log() {}, error: (m) => errors.push(m) } })]) {
      var errors = [];
      assert.equal(await run(), 2);
      assert.equal(errors.length, 1);
      assert.match(errors[0], /^::error::products config: /);
    }
  }
});
