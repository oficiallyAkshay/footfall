// The built-in posthog adapter, against recorded PostHog answers: a normal product, one with no install id and one with no events.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../../src/action.js';
import { parseNumbers } from '../../src/core/contract.js';
import { buildNumbers, emptiedSources, parseState } from '../../src/output/build.js';
import { ADAPTERS } from '../../src/adapters/index.js';
import { createStubWriter } from '../stubs/writer.js';
import { createFetch, fixture } from '../stubs/fetch.js';

const KEY = 'sentinel-read-key';
const answers = fixture('posthog-answers.json');
const NORMAL = { product: 'gadget', project: 42, numbers: [
  { key: 'runs', group: 'usage', event: 'run', of: 'events' },
  { key: 'users', group: 'adoption', of: 'installs' },
  { key: 'saved_minutes', group: 'impact', event: 'daily', of: 'sum', field: 'minutes' },
] };
const QUIET = { product: 'widget', project: 43, no_install_id: true, numbers: [
  { key: 'runs', group: 'usage', event: 'run', of: 'events' },
  { key: 'saved_minutes', group: 'impact', event: 'daily', of: 'latest', field: 'minutes' },
] };
const EMPTY = { product: 'gizmo', project: 44, numbers: [{ key: 'runs', group: 'usage', event: 'run', of: 'events' }] };
const BY_PROJECT = { 42: answers.normal, 43: answers.no_install_id, 44: answers.no_events };

// The fake PostHog: a query that starts `select sum(` is the totals query, one that starts with the daily-event count is the defaults, any other is the counts.
const posthog = (over = {}) => {
  const bodies = [];
  const fetch = createFetch((u, init) => {
    bodies.push(init.body);
    return answer(u, init, over);
  });
  fetch.bodies = bodies;
  return fetch;
};
const answer = (u, init, over) => {
  if (u.hostname !== 'us.posthog.com') return undefined;
  if (over.status) return { status: over.status, body: {} };
  const set = BY_PROJECT[u.pathname.split('/')[3]];
  const query = JSON.parse(init.body).query.query;
  return { body: query.startsWith('select sum(') ? set.totals : query.startsWith('select countDistinctIf(distinct_id, event =') ? set.defaults : set.headline };
};

const go = (config, fetch, env = { 'INPUT_POSTHOG-KEY': KEY }, writer = createStubWriter()) => run({
  config: { version: '1.0', repository: 'o/gadget', sources: [{ id: 'ph', adapter: 'posthog', config }] }, writer, fetch, env, today: '2026-11-02', root: '.',
}).then((r) => ({ r, writer, status: r.statuses[0], by: Object.fromEntries(r.entries.map((e) => [e.metric, e])) }));

test('a normal product: its numbers land by group with the same floor rule, and the key goes only to the host as a bearer token', async () => {
  const fetch = posthog();
  const { r, by, status } = await go(NORMAL, fetch);
  assert.deepEqual([status.status, r.exit], ['ok', 0], r.log.join('\n'));
  const shown = Object.fromEntries(Object.entries(by).map(([m, e]) => [m, e.display]));
  assert.deepEqual(shown, { 'posthog.installs_sending': '120', 'posthog.active_installs': '45', 'posthog.installs': '150', 'posthog.users': '310', 'posthog.wau': '60', 'posthog.mau': '200', 'posthog.usage.runs': '3100', 'posthog.adoption.users': '120', 'posthog.impact.saved_minutes': '8800' });
  assert.equal(by['posthog.installs_sending'].label, 'Installs sending, 30 days');
  assert.equal(by['posthog.usage.runs'].label, 'Runs');
  assert.equal(by['posthog.usage.runs'].scope, 'PostHog, product gadget, last 30 days');
  assert.equal(by['posthog.impact.saved_minutes'].scope, 'PostHog, product gadget, all time');
  assert.deepEqual(fetch.calls.map((c) => [c.method, c.url]), Array(3).fill(['POST', 'https://us.posthog.com/api/projects/42/query/']));
  assert.equal(fetch.calls[0].headers.authorization, `Bearer ${KEY}`);
});

test('a count under the threshold is the floor, and the config threshold moves it', async () => {
  const { by } = await go(NORMAL, posthog());
  assert.equal(by['posthog.usage.runs'].display, '3100');
  const low = await run({ config: { version: '1.0', repository: 'o/r', metrics: { 'posthog.usage.runs': { show_at: 5000 } }, sources: [{ id: 'ph', adapter: 'posthog', config: NORMAL }] }, writer: createStubWriter(), fetch: posthog(), env: { 'INPUT_POSTHOG-KEY': KEY }, today: '2026-11-02', root: '.' });
  assert.equal(low.entries.find((e) => e.metric === 'posthog.usage.runs').display, '< 5000');
});

test('the query leaves out test events and other products', async () => {
  const fetch = posthog();
  await go(NORMAL, fetch);
  assert.equal(fetch.bodies.length, 3);
  for (const body of fetch.bodies) assert.ok(body.includes('is_test') && body.includes("properties.product = 'gadget'"), body);
});

test('a product with no install id keeps working: no install counts, its own numbers', async () => {
  const { r, by } = await go(QUIET, posthog());
  assert.equal(r.exit, 0, r.log.join('\n'));
  assert.deepEqual(Object.keys(by).sort(), ['posthog.impact.saved_minutes', 'posthog.usage.runs']);
  assert.deepEqual([by['posthog.usage.runs'].display, by['posthog.impact.saved_minutes'].display], ['700', '4321']);
});

test('a repository that names only its project and product gets the default set, with its labels and scopes', async () => {
  const { r, by } = await go({ product: 'gadget', project: 42 }, posthog());
  assert.equal(r.exit, 0, r.log.join('\n'));
  const shown = Object.fromEntries(Object.entries(by).map(([m, e]) => [m, [e.label, e.display, e.scope]]));
  assert.deepEqual(shown, {
    'posthog.installs_sending': ['Installs sending, 30 days', '120', 'PostHog, product gadget, last 30 days'],
    'posthog.active_installs': ['Active installs, 7 days', '45', 'PostHog, product gadget, last 7 days'],
    'posthog.installs': ['Installs, all time', '150', 'PostHog, product gadget, all time'],
    'posthog.users': ['Users, all time', '310', 'PostHog, product gadget, all time'],
    'posthog.wau': ['Weekly active users', '60', 'PostHog, product gadget, last 7 days'],
    'posthog.mau': ['Monthly active users', '200', 'PostHog, product gadget, last 30 days'],
  });
});

test('a default can be renamed or turned off, and a default the events cannot support is left out', async () => {
  const fetch = posthog();
  const { by } = await go({ product: 'gadget', project: 42, default_off: ['mau', 'installs_sending'] }, fetch);
  assert.deepEqual(Object.keys(by).sort(), ['posthog.active_installs', 'posthog.installs', 'posthog.users', 'posthog.wau']);
  const renamed = await run({ config: { version: '1.0', repository: 'o/r', metrics: { 'posthog.users': { label: 'People' } }, sources: [{ id: 'ph', adapter: 'posthog', config: { product: 'gadget', project: 42 } }] }, writer: createStubWriter(), fetch: posthog(), env: { 'INPUT_POSTHOG-KEY': KEY }, today: '2026-11-02', root: '.' });
  assert.equal(renamed.entries.find((e) => e.metric === 'posthog.users').label, 'People');
  // Every default off: no defaults query is sent for the id-based counts.
  const none = posthog();
  await go({ ...NORMAL, default_off: ['installs', 'users', 'wau', 'mau'] }, none);
  assert.equal(none.bodies.length, 2);
  assert.match(ADAPTERS.posthog.check({ config: { ...NORMAL, default_off: ['nope'] } }), /default_off/);
  // A count of zero (no daily event) is left out, never shown as zero.
  const zero = createFetch((u, init) => (JSON.parse(init.body).query.query.startsWith('select countDistinctIf(distinct_id, event =') ? { body: answers.no_events.defaults } : { body: answers.normal.headline }));
  const { by: left } = await go({ product: 'gadget', project: 42 }, zero);
  assert.deepEqual(Object.keys(left).sort(), ['posthog.active_installs', 'posthog.installs_sending']);
});

test('a product with no install id publishes none of the id-based defaults, no zeros, and asks no defaults query', async () => {
  const fetch = posthog();
  const { by } = await go({ product: 'widget', project: 43, no_install_id: true, numbers: [{ key: 'runs', group: 'usage', event: 'run', of: 'events' }] }, fetch);
  assert.deepEqual(Object.keys(by), ['posthog.usage.runs']);
  assert.ok(fetch.bodies.every((b) => !b.includes('person_id')));
});

test('a product with no events gives no number, never a zero', async () => {
  const { r, by, status } = await go(EMPTY, posthog());
  assert.deepEqual([status.status, status.code, status.hard, r.exit], ['skipped', 'NOT_FOUND', false, 1]);
  assert.deepEqual(by, {});
});

test('a failed read is named, and a rejected key is a hard failure that holds no key', async () => {
  for (const [code, status, hard] of [[429, 'skipped', false], [401, 'skipped', true], [403, 'skipped', true], [404, 'skipped', false], [500, 'failed', true]]) {
    const { status: s, r } = await go(NORMAL, posthog({ status: code }));
    assert.deepEqual([s.status, s.hard], [status, hard], String(code));
    assert.ok(!JSON.stringify(r).includes(KEY), String(code));
  }
});

test('an answer with no result row fails the source', async () => {
  const fetch = createFetch(() => ({ body: { results: [] } }));
  assert.equal((await go(NORMAL, fetch)).status.code, 'BAD_RESPONSE');
  assert.equal((await go(NORMAL, createFetch(() => ({ raw: 'not json' })))).status.code, 'BAD_RESPONSE');
});

test('an answer that comes too slowly is a soft timeout, and a body that cannot be read fails the source', async () => {
  const slow = (name) => async () => ({ status: 200, headers: new Headers(), json: async () => { throw Object.assign(new Error('stopped'), { name }); } });
  assert.deepEqual([(await go(NORMAL, slow('TimeoutError'))).status.code, (await go(NORMAL, slow('SyntaxError'))).status.code], ['TIMEOUT', 'BAD_RESPONSE']);
  assert.equal((await go(NORMAL, slow('TimeoutError'))).status.hard, false);
});

test('a total keeps its own span whatever all_time says, and a slice with nothing to read is refused', async () => {
  const numbers = [{ key: 'saved_minutes', group: 'impact', event: 'daily', of: 'latest', field: 'minutes', all_time: true }, { key: 'runs', group: 'usage', event: 'run', of: 'events', all_time: true }];
  const { by } = await go({ ...NORMAL, numbers }, posthog());
  assert.deepEqual([by['posthog.impact.saved_minutes'].scope, by['posthog.usage.runs'].scope], ['PostHog, product gadget, last 30 days', 'PostHog, product gadget, all time']);
  assert.match(ADAPTERS.posthog.check({ config: { ...QUIET, numbers: [] } }), /no number to read/);
});

test('an answer that holds an install id or text is refused and nothing is published', async () => {
  const fetch = createFetch(() => ({ body: { results: [[120, 45, 5400, 'install-7f3a', 120]] } }));
  const { status } = await go(NORMAL, fetch);
  assert.deepEqual([status.status, status.code], ['failed', 'BAD_OBSERVATION']);
});

test('the source is not usable without its key: SECRET_MISSING, and no call is made', async () => {
  const fetch = posthog();
  const { status } = await go(NORMAL, fetch, {});
  assert.deepEqual([status.status, status.code, status.hard], ['skipped', 'SECRET_MISSING', true]);
  assert.equal(fetch.calls.length, 0);
});

test('the config check names what is wrong and the config names no secret', async () => {
  for (const [slice, word] of [[{ ...NORMAL, product: undefined }, 'lowercase name'], [{ ...NORMAL, project: undefined }, 'needs product and project'], [{ ...NORMAL, host: 'http://us.posthog.com' }, 'https'], [{ ...NORMAL, numbers: [{ key: 'x', group: 'other', of: 'events', event: 'e' }] }, 'group']]) {
    const { r } = await go(slice, posthog());
    assert.equal(r.exit, 2, word);
    assert.match(r.log.join('\n'), new RegExp(word));
  }
  assert.equal(ADAPTERS.posthog.check({ config: NORMAL }), undefined);
  assert.ok(ADAPTERS.posthog.needs.secrets.every((s) => s.env.startsWith('INPUT_')));
});

test('another host of the config is the one called, and a secret of the config is not needed', async () => {
  const fetch = createFetch((u) => (u.hostname === 'eu.posthog.com' ? { body: answers.normal.headline } : undefined));
  const { status } = await go({ ...NORMAL, host: 'https://eu.posthog.com', numbers: [{ key: 'runs', group: 'usage', event: 'run', of: 'events' }] }, fetch);
  assert.equal(status.status, 'ok');
  assert.equal(fetch.calls[0].url, 'https://eu.posthog.com/api/projects/42/query/');
});

// The numbers file and State as the writer builds them, kept in memory: the same build and parse code, no git.
function memoryStore() {
  let numbers = null;
  let state = null;
  return {
    files: () => [numbers, state],
    async readState() { return state === null ? null : parseState(state); },
    async readNumbers() { return parseNumbers(numbers); },
    async write({ date, config, view, statuses, entries, state: next }) {
      const input = { date, config, view, statuses, entries, flips: next.flips };
      const prior = parseNumbers(numbers, date);
      const emptied = emptiedSources(input, prior);
      numbers = JSON.stringify(buildNumbers(input, prior), null, 2);
      state = JSON.stringify(next, null, 2);
      return emptied;
    },
  };
}
// A second source that always answers, so the run publishes when the PostHog read fails.
const again = (writer, fetch) => run({
  config: { version: '1.0', repository: 'o/gadget', sources: [{ id: 'ph', adapter: 'posthog', config: NORMAL }, { id: 'own', adapter: 'json', config: { file: 'package.json', path: 'name', metric: 'custom.name', kind: 'label' } }] },
  writer, fetch, env: { 'INPUT_POSTHOG-KEY': KEY }, today: '2026-11-02', root: '.',
}).then((r) => ({ r }));

test('running twice gives the same numbers file and State, and neither holds the key', async () => {
  const writer = memoryStore();
  assert.equal((await again(writer, posthog())).r.exit, 0);
  const first = writer.files();
  assert.equal((await again(writer, posthog())).r.exit, 0);
  assert.deepEqual(writer.files(), first);
  assert.equal(JSON.parse(first[0]).metrics['posthog.usage.runs'].display, '3100');
  for (const text of first) assert.ok(!text.includes(KEY));
});

test('a failed read keeps the last numbers, ends red and leaves the key out of every line', async () => {
  const writer = memoryStore();
  await again(writer, posthog());
  await again(writer, posthog());
  const before = JSON.parse(writer.files()[0]);
  const { r } = await again(writer, posthog({ status: 500 }));
  assert.equal(r.exit, 4);
  const after = JSON.parse(writer.files()[0]);
  assert.deepEqual(after.metrics, before.metrics);
  assert.equal(after.sources.ph.status, 'failed');
  for (const text of [JSON.stringify(after), ...r.log]) assert.ok(!text.includes(KEY));
});

test('the key is masked in a log line even when an adapter puts it in a message', async () => {
  const leaky = { id: 'leaky', api_version: '1.0', metrics: {}, needs: { hosts: [], files: [], secrets: [{ name: 'key', host: 'example.com', required: true, env: 'INPUT_LEAK' }] }, async collect(ctx) { throw new Error(`bad ${ctx.secrets.key}`); } };
  const r = await run({ config: { version: '1.0', repository: 'o/r', sources: [{ id: 'l', adapter: 'leaky' }] }, adapters: { leaky }, writer: createStubWriter(), fetch: createFetch(() => undefined), env: { INPUT_LEAK: KEY }, today: '2026-11-02', root: '.' });
  assert.ok(r.log.some((l) => l.includes('bad ***')));
  assert.ok(!JSON.stringify(r).includes(KEY));
});
