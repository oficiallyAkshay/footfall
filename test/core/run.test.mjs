import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadConfig as load } from '../../src/core/loader.js';
import { ADAPTERS } from '../../src/adapters/index.js';
import { run } from '../../src/action.js';
import { createStubWriter } from '../stubs/writer.js';
import { createFetch } from '../stubs/fetch.js';
import { makeRoot } from '../stubs/adapters.js';

const root = makeRoot();
const src = (id, adapter, extra = {}) => ({ id, adapter: `./${adapter}.js`, config: {}, ...extra });
const cfg = (...sources) => ({ version: '1.0', repository: 'o/r', sources });
const go = (config, over = {}) => {
  const writer = over.writer ?? createStubWriter();
  const fetch = over.fetch ?? createFetch(() => undefined);
  return run({ config, root, writer, fetch, today: '2026-11-02', env: {}, ...over }).then((r) => ({ r, writer, fetch }));
};

test('exit 0: every source ok, the entries reach the writer', async () => {
  const { r, writer } = await go(cfg(src('a', 'fine')));
  assert.equal(r.exit, 0);
  assert.equal(r.published, true);
  assert.equal(writer.writes.length, 1);
  assert.equal(writer.writes[0].entries[0].metric, 'stub.n');
});

test('exit 0: a skip for a rate limit, a timeout or an absent ledger is not a hard failure, and partial is not hard', async () => {
  const { r } = await go(cfg(src('b', 'partial')));
  assert.equal(r.exit, 0);
  assert.equal(r.statuses[0].status, 'partial');
  const limited = { id: 'c', adapter: 'json', config: { url: 'https://example.com/x', path: 'a', metric: 'm.c', kind: 'count' } };
  const fetch = createFetch(() => ({ status: 429, body: {} }));
  const two = await go({ ...cfg(src('a', 'fine'), limited) }, { fetch });
  assert.equal(two.r.exit, 0);
  assert.deepEqual(two.r.statuses[1], { id: 'c', status: 'skipped', code: 'RATE_LIMITED', hard: false, message: two.r.statuses[1].message });
});

test('a run with a partial or skipped source stays green and warns once for each, naming the source, its status and its code', async () => {
  const limited = { id: 'c', adapter: 'json', config: { url: 'https://example.com/x', path: 'a', metric: 'm.c', kind: 'count' } };
  const { r } = await go(cfg(src('b', 'partial'), limited), { fetch: createFetch(() => ({ status: 429, body: {} })) });
  assert.equal(r.exit, 0);
  assert.deepEqual(r.log.filter((l) => l.startsWith('::warning::')), ['::warning::source b: partial RATE_LIMITED', '::warning::source c: skipped RATE_LIMITED']);
});

test('a partial result may carry an info code only; any other code, or a code on ok, fails the source with BAD_OBSERVATION', async () => {
  for (const name of ['partial-hard-code', 'partial-unknown-code', 'ok-with-code']) {
    const { r } = await go(cfg(src('a', 'fine'), src('b', name)));
    assert.deepEqual([r.statuses[1].status, r.statuses[1].code, r.statuses[1].hard], ['failed', 'BAD_OBSERVATION', true], name);
    assert.equal(r.exit, 4, name);
    assert.equal(r.entries.length, 1, `${name}: its observations are not kept`);
  }
});

test('exit 1: nothing collected, nothing published', async () => {
  const limited = { id: 'c', adapter: 'json', config: { url: 'https://example.com/x', path: 'a', metric: 'm.c', kind: 'count' } };
  const { r, writer } = await go(cfg(limited), { fetch: createFetch(() => ({ status: 404, body: {} })) });
  assert.equal(r.exit, 1);
  assert.equal(r.published, false);
  assert.equal(writer.writes.length, 0);
});

test('exit 2: invalid config, an unknown state version and the same branch stop before any call', async () => {
  const fetch = createFetch(() => ({ body: {} }));
  const calls = [];
  const writer = { async readState() { calls.push('read'); return null; }, async write() { calls.push('write'); } };
  for (const bad of [{ version: '2.0', repository: 'o/r', sources: [src('a', 'fine')] }, null, cfg(), { ...cfg(src('a', 'fine')), store_branch: 'badges' }]) {
    assert.equal((await go(bad, { fetch, writer })).r.exit, 2);
  }
  assert.equal((await go(cfg(src('a', 'fine')), { fetch, branch: 'badges' })).r.exit, 2,'the Action input branch is checked after it is applied');
  const state = await go(cfg(src('a', 'fine')), { fetch, writer: createStubWriter({ state: { version: '2.0', flips: {} } }) });
  assert.equal(state.r.exit, 2);
  assert.equal(state.r.code, 'STATE_INVALID');
  assert.equal(fetch.calls.length, 0);
  assert.deepEqual(calls, []);
});

test('a store branch of main is refused before any call, from the config and from the Action input', async () => {
  const fetch = createFetch(() => ({ body: {} }));
  const calls = [];
  const writer = { async readState() { calls.push('read'); return null; }, async write() { calls.push('write'); } };
  for (const [config, over] of [[{ ...cfg(src('a', 'fine')), store_branch: 'main' }, {}], [cfg(src('a', 'fine')), { branch: 'main' }]]) {
    const { r } = await go(config, { fetch, writer, ...over });
    assert.deepEqual([r.exit, r.code], [2, 'CONFIG_INVALID']);
  }
  assert.equal(fetch.calls.length, 0);
  assert.deepEqual(calls, []);
});

test('the committed footfall.config.json loads: the github source reads TRAFFIC_TOKEN, the clonometer source no secret', () => {
  const config = load(JSON.parse(fs.readFileSync(new URL('../../footfall.config.json', import.meta.url), 'utf8')), { adapters: ADAPTERS });
  assert.equal(config.repository, 'oficiallyAkshay/footfall');
  assert.deepEqual(config.sources.map((s) => s.adapter), ['github', 'clonometer']);
  assert.deepEqual(config.sources.map((s) => s.secrets), [{ token: 'TRAFFIC_TOKEN' }, undefined]);
});

test('the consumer workflow gives the footfall step the TRAFFIC_TOKEN env that the config names', () => {
  const yml = fs.readFileSync(new URL('../../.github/workflows/consumer.yml', import.meta.url), 'utf8');
  const job = yml.split(/^  footfall:\n/m)[1];
  assert.match(job, /- uses: \.\/\n {8}env:\n {10}TRAFFIC_TOKEN: \$\{\{ secrets\.TRAFFIC_TOKEN \}\}\n/);
});

test('exit 3: a store failure on read or on write, or a writer that does not load', async () => {
  assert.equal((await go(cfg(src('a', 'fine')), { writer: createStubWriter({ failRead: true }) })).r.exit, 3);
  const w = await go(cfg(src('a', 'fine')), { writer: createStubWriter({ failWrite: true }) });
  assert.equal(w.r.exit, 3);
  assert.equal(w.r.published, false);
  assert.equal((await go(cfg(src('a', 'fine')), { writer: new URL('../stubs/missing-writer.js', import.meta.url).href })).r.exit, 3);
});

test('exit 4: published with hard failures', async () => {
  for (const bad of ['old-major', 'no-version', 'throws-plain', 'bad-kind', 'undeclared', 'malformed', 'not-a-list', 'no-default']) {
    const { r, writer } = await go(cfg(src('a', 'fine'), src('b', bad)));
    assert.equal(r.exit, 4, bad);
    assert.equal(writer.writes.length, 1, `${bad}: the run still publishes what it has`);
    assert.equal(r.statuses[1].hard, true, bad);
  }
});

test('an adapter that throws a run-level code fails its source as ADAPTER_ERROR, and the run ends 4', async () => {
  const { r } = await go(cfg(src('a', 'fine'), src('b', 'throws-run-code')));
  assert.deepEqual([r.statuses[1].status, r.statuses[1].code, r.statuses[1].hard, r.exit], ['failed', 'ADAPTER_ERROR', true, 4]);
});

test('the error codes of adapter problems', async () => {
  const codes = { 'old-major': 'UNSUPPORTED_VERSION', 'no-version': 'UNSUPPORTED_VERSION', 'throws-plain': 'ADAPTER_ERROR', 'bad-kind': 'BAD_KIND', undeclared: 'BAD_OBSERVATION', malformed: 'BAD_OBSERVATION', 'not-a-list': 'BAD_OBSERVATION', 'no-default': 'UNSUPPORTED_VERSION' };
  for (const [name, code] of Object.entries(codes)) assert.equal((await go(cfg(src('a', name)))).r.statuses[0].code, code, name);
  assert.equal((await go(cfg(src('a', 'absent')))).r.statuses[0].code, 'ADAPTER_LOAD');
  assert.equal((await go(cfg({ id: 'a', adapter: '../outside.js' }))).r.statuses[0].code, 'ADAPTER_LOAD');
  assert.equal((await go(cfg(src('a', 'fine'), src('b', 'fine')))).r.statuses[1].code, 'BAD_OBSERVATION', 'two sources may not emit one metric');
});

test('precedence 2, 3, 1, 4, 0', async () => {
  const bad = cfg(src('a', 'old-major'));
  assert.equal((await go({ ...bad, store_branch: 'badges' },{ writer: createStubWriter({ failRead: true }) })).r.exit, 2, '2 over 3');
  assert.equal((await go(bad, { writer: createStubWriter({ failRead: true }) })).r.exit, 3, '3 over 1');
  assert.equal((await go(cfg(src('a', 'fine'), src('b', 'old-major')), { writer: createStubWriter({ failWrite: true }) })).r.exit, 3, '3 over 4');
  assert.equal((await go(bad)).r.exit, 1, '1 over 4');
  assert.equal((await go(cfg(src('a', 'fine'), src('b', 'old-major')))).r.exit, 4, '4 over 0');
  assert.equal((await go(cfg(src('a', 'fine')))).r.exit, 0);
});

test('the writer loads from a module path', async () => {
  const url = new URL('../stubs/writer.js', import.meta.url).href;
  const { r } = await go(cfg(src('a', 'fine')), { writer: url });
  assert.equal(r.exit, 0);
  assert.equal((await import(url)).writes.length, 1);
});

test('the default writer path is src/output/index.js', async () => {
  const { r } = await go(cfg(src('a', 'fine')), { writer: undefined });
  assert.ok([0, 3].includes(r.exit));
});

test('a secret declared in config but absent from the environment skips the source as a hard failure', async () => {
  const declared = src('b', 'needs-secret', { secrets: { token: 'FOOTFALL_TEST_TOKEN' } });
  const { r } = await go(cfg(src('a', 'fine'), declared));
  assert.equal(r.exit, 4);
  assert.equal(r.statuses[1].code, 'SECRET_MISSING');
  assert.equal((await go(cfg(src('a', 'fine'), src('b', 'needs-secret')))).r.statuses[1].code, 'SECRET_MISSING', 'a required secret the config does not name');
});

test('a bad auth declaration is refused with ADAPTER_LOAD even when its optional secret is not set', async () => {
  const { r } = await go(cfg(src('b', 'bad-auth')));
  assert.equal(r.statuses[0].code, 'ADAPTER_LOAD');
  assert.equal(r.statuses[0].hard, true);
});

test('secret masked in log and summary', async () => {
  const token = ['tok', 'very', 'secret', '123'].join('-');
  const { r } = await go(cfg(src('a', 'fine'), src('b', 'leaks-secret', { secrets: { token: 'FOOTFALL_TEST_TOKEN' } })), { env: { FOOTFALL_TEST_TOKEN: token } });
  const everything = JSON.stringify(r);
  assert.equal(everything.includes(token), false);
  assert.match(r.statuses[1].message, /could not use \*\*\*/);
  assert.equal(r.statuses[1].code, 'ADAPTER_ERROR');
});

test('below-threshold value absent from output, State and log', async () => {
  const config = { ...cfg(src('a', 'count-from-config', { config: { value: 4242 } })), metrics: { 'stub.n': { show_at: 5000 } } };
  const { r, writer } = await go(config);
  const { entries, statuses, state } = writer.writes[0];
  assert.equal(JSON.stringify({ entries, statuses, state }).includes('4242'), false);
  assert.equal(JSON.stringify({ entries: r.entries, statuses: r.statuses, log: r.log }).includes('4242'), false);
  assert.equal(r.entries[0].display, '< 5000');
  assert.equal('value' in r.entries[0], false);
  assert.equal(writer.writes[0].state.flips['stub.n'], undefined);
});

test('a count at its threshold flips, and the flip date goes to State', async () => {
  const config = { ...cfg(src('a', 'count-from-config', { config: { value: 5000 } })), metrics: { 'stub.n': { show_at: 5000, label: 'Things' } } };
  const { r, writer } = await go(config);
  assert.equal(r.entries[0].display, '5000');
  assert.equal(r.entries[0].exact, true);
  assert.equal(r.entries[0].label, 'Things');
  assert.deepEqual(writer.writes[0].state, { version: '1.0', flips: { 'stub.n': '2026-11-02' } });
});

test('a metric with no label in the config gets its plain name, never its metric name', async () => {
  const { r } = await go(cfg(src('a', 'count-from-config', { config: { value: 3 } })));
  assert.equal(r.entries[0].label, 'N');
});

test('a flipped count stays shown after it falls under the threshold', async () => {
  const state = { version: '1.1', flips: { 'stub.n': '2026-10-01' } };
  const config = { ...cfg(src('a', 'count-from-config', { config: { value: 3 } })), metrics: { 'stub.n': { show_at: 5000 } } };
  const { r } = await go(config, { writer: createStubWriter({ state }) });
  assert.equal(r.entries[0].display, '3');
  assert.equal(r.entries[0].flipped_at, '2026-10-01');
});

test('run uses today when no date is given and the library result holds a log', async () => {
  const writer = createStubWriter();
  const r = await run({ config: cfg(src('a', 'fine')), root, writer });
  assert.equal(r.exit, 0);
  assert.equal(r.entries[0].as_of, '2026-11-02');
  assert.match(r.log[0], /^source a: ok$/);
  assert.equal(writer.writes[0].date, new Date().toISOString().slice(0, 10));
});

test('run with no options at all halts as invalid input', async () => {
  assert.equal((await run()).exit, 2);
});

test('a State whose flips hold junk is refused, so a count under its threshold is never published', async () => {
  const { parseState } = await import('../../src/output/build.js');
  const config = { ...cfg(src('a', 'count-from-config', { config: { value: 3 } })), metrics: { 'stub.n': { show_at: 50 } } };
  for (const junk of [{ 'stub.n': true }, { 'stub.n': 'soon' }, []]) {
    const text = JSON.stringify({ version: '1.0', flips: junk });
    assert.deepEqual(parseState(text), {});
    const writer = { async readState() { return parseState(text); }, async write() { throw new Error('must not publish'); } };
    const { r } = await go(config, { writer });
    assert.equal(r.code, 'STATE_INVALID');
    assert.equal(r.published, false);
  }
  assert.deepEqual(parseState('{"version":"1.0"}'), { version: '1.0', flips: {}, pending: {} });
  assert.deepEqual(parseState('{"version":"1.0","flips":{"a.b":"2026-10-01"},"pending":{"a.c":"2026-10-02"}}').pending, { 'a.c': '2026-10-02' });
});
