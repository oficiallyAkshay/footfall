import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../../src/action.js';
import { createStubWriter } from '../stubs/writer.js';
import { createFetch, fixture } from '../stubs/fetch.js';

const repo = fixture('repository.json');
const releases = fixture('releases.json');
const REPO = 'oficiallyAkshay/clonometer';
const P = `/repos/${REPO}`;

const routes = (over = {}) => (u) => {
  const key = u.pathname.replace(P, '') || '/';
  const r = {
    '/': { body: repo },
    '/releases': { body: releases },
    '/commits': { body: [{ sha: 'c0ffee', commit: { committer: { date: '2026-10-30T09:00:00Z' } } }] },
    '/forks': { body: fixture('forks.json') },
    '/contributors': { body: [{ login: 'oficiallyAkshay' }, { login: 'someone' }, { login: 'someone-else' }] },
    '/traffic/clones': { body: { count: 527, uniques: 226 } },
    '/traffic/views': { body: { count: 90, uniques: 31 } },
    ...over,
  };
  if (u.pathname === '/search/code') return over.search ?? { body: fixture('code-search.json') };
  const hit = r[key];
  return typeof hit === 'function' ? hit(u) : hit;
};

async function collect({ over, owners = ['oficiallyAkshay'], env = {}, secrets, sleep = async () => {} } = {}) {
  const fetch = createFetch(routes(over));
  const writer = createStubWriter();
  const source = { id: 'gh', adapter: 'github', config: {}, ...(secrets && { secrets }) };
  const r = await run({ config: { version: '1.0', repository: REPO, owner_accounts: owners, sources: [source] }, writer, fetch, today: '2026-11-02', env, sleep });
  const by = Object.fromEntries(r.entries.map((e) => [e.metric, e]));
  return { r, by, fetch, status: r.statuses[0] };
}
test('GitHub adapter reads the recorded payloads into its metrics', async () => {
  const { by, status } = await collect();
  assert.equal(status.status, 'ok');
  assert.deepEqual(Object.keys(by).sort(), ['github.contributors', 'github.forks', 'github.last_commit', 'github.licence', 'github.references', 'github.releases', 'github.stars', 'github.version', 'github.watchers']); // the recorded releases carry no files
  assert.equal(by['github.stars'].scope, 'repository');
  assert.equal(by['github.last_commit'].kind, 'label');
  assert.equal(by['github.licence'].kind, 'label');
  const latest = releases.find((x) => !x.prerelease && !x.draft);
  assert.equal(by['github.version'].display, latest.tag_name);
  assert.equal(by['github.releases'].kind, 'count');
});

test('owner accounts are excluded from references and forks', async () => {
  const { by } = await collect();
  for (const m of ['references', 'forks', 'contributors']) assert.equal(by[`github.${m}`].owner_excluded, true, m);
  assert.equal(by['github.references'].bound, 'lower');
  const run1 = async (owners, forksCount, extra) => {
    const fetch = createFetch(routes({ '/': { body: { ...repo, forks_count: forksCount } } }));
    const writer = createStubWriter();
    const metrics = { 'github.forks': { show_at: 1 }, 'github.references': { show_at: 1 }, 'github.contributors': { show_at: 1 } };
    const r = await run({ config: { version: '1.0', repository: REPO, owner_accounts: owners, metrics, sources: [{ id: 'gh', adapter: 'github', config: {} }] }, writer, fetch, today: '2026-11-02', sleep: async () => {} });
    return Object.fromEntries(r.entries.map((e) => [e.metric, e.value]));
  };
  const forkOwner = fixture('forks.json')[0].owner.login;
  assert.equal((await run1(['oficiallyAkshay'], 5))['github.forks'], 5);
  assert.equal((await run1(['oficiallyAkshay', forkOwner], 5))['github.forks'], 4);
  assert.equal((await run1(['oficiallyAkshay'], 5))['github.references'], undefined, 'every hit is the owner: floor, no value');
  assert.equal((await run1(['nobody'], 5))['github.references'], 8, 'distinct repositories that name this one');
  assert.equal((await run1(['oficiallyAkshay'], 5))['github.contributors'], 2);
  assert.equal((await run1(['someone', 'oficiallyAkshay'], 5))['github.contributors'], 1);
});

test('owner exclusion ignores letter case', async () => {
  const metrics = { 'github.contributors': { show_at: 1 }, 'github.forks': { show_at: 1 }, 'github.references': { show_at: 1 } };
  const fetch = createFetch(routes({ '/': { body: { ...repo, forks_count: 5 } }, '/forks': { body: [{ owner: { login: 'FORKER-one' } }] } }));
  const r = await run({ config: { version: '1.0', repository: REPO, owner_accounts: ['OFICIALLYAKSHAY', 'forker-ONE'], metrics, sources: [{ id: 'gh', adapter: 'github' }] }, writer: createStubWriter(), fetch, today: '2026-11-02', sleep: async () => {} });
  const by = Object.fromEntries(r.entries.map((e) => [e.metric, e]));
  assert.equal(by['github.contributors'].value, 2);
  assert.equal(by['github.forks'].value, 4);
  assert.equal(by['github.references'].display, '< 1', 'every hit is an owner repository: floor, no value');
});

test('aggregate observations carry owner_excluded false', async () => {
  const { by } = await collect({ env: { T: 'tok' }, secrets: { token: 'T' } });
  for (const m of ['stars', 'watchers', 'releases', 'clones', 'page_views', 'unique_visitors', 'version', 'licence', 'last_commit']) assert.equal(by[`github.${m}`].owner_excluded, false, m);
});

test('traffic metrics need the token', async () => {
  const none = await collect();
  assert.equal(none.by['github.clones'], undefined);
  assert.ok(none.fetch.calls.every((c) => !c.headers.authorization), 'no token, no header');
  const withToken = await collect({ env: { T: 'tok-1' }, secrets: { token: 'T' } });
  assert.equal(withToken.by['github.clones'].display, '527');
});

test('with a token set, every call carries it, so an anonymous rate limit loses no metric', async () => {
  const limited = { status: 403, headers: { 'x-ratelimit-remaining': '0' }, body: {} };
  const fetch = createFetch((u, init) => (init.headers?.authorization ? routes()(u) : limited));
  const r = await run({ config: { version: '1.0', repository: REPO, owner_accounts: ['oficiallyAkshay'], sources: [{ id: 'gh', adapter: 'github', secrets: { token: 'T' } }] }, writer: createStubWriter(), fetch, today: '2026-11-02', env: { T: 'tok' }, sleep: async () => {} });
  assert.ok(fetch.calls.length > 0);
  const bare = fetch.calls.filter((c) => !c.headers.authorization).map((c) => new URL(c.url).pathname);
  assert.deepEqual(bare, [], 'calls made with no token');
  assert.deepEqual([r.statuses[0].status, r.statuses[0].code], ['ok', undefined]);
  const metrics = new Set(r.entries.map((e) => e.metric));
  for (const m of ['stars', 'forks', 'watchers', 'contributors', 'releases', 'last_commit', 'clones']) assert.ok(metrics.has(`github.${m}`), m);
});

test('the last commit is the newest commit of the default branch, not pushed_at', async () => {
  const pushed = { ...repo, pushed_at: '2026-11-02T23:08:34Z' };
  const { by, fetch } = await collect({ over: { '/': { body: pushed }, '/commits': { body: [{ commit: { committer: { date: '2026-10-21T08:00:00Z' } } }] } } });
  assert.equal(by['github.last_commit'].display, '2026-10-21');
  const call = fetch.calls.find((c) => new URL(c.url).pathname === `${P}/commits`);
  assert.equal(new URL(call.url).searchParams.get('sha'), null, 'no branch named: GitHub reads the default branch');
  assert.equal(new URL(call.url).searchParams.get('per_page'), '1');
});

test('a repository with no commits loses only the last commit', async () => {
  const { by, status } = await collect({ over: { '/commits': { status: 409, body: {} } } });
  assert.deepEqual([status.status, status.code], ['partial', 'NOT_FOUND']);
  assert.equal(by['github.last_commit'], undefined);
  assert.ok(by['github.stars']);
});

test('traffic values pass the flip rule', async () => {
  const fetch = createFetch(routes());
  const metrics = { 'github.clones': { show_at: 500 }, 'github.page_views': { show_at: 100 }, 'github.unique_visitors': { show_at: 30 } };
  const r = await run({ config: { version: '1.0', repository: REPO, metrics, sources: [{ id: 'gh', adapter: 'github', secrets: { token: 'T' } }] }, writer: createStubWriter(), fetch, today: '2026-11-02', env: { T: 't' }, sleep: async () => {} });
  const by = Object.fromEntries(r.entries.map((e) => [e.metric, e.display]));
  assert.deepEqual([by['github.clones'], by['github.page_views'], by['github.unique_visitors']], ['527', '< 100', '31']);
});

test('a rejected token skips the whole source as a hard failure', async () => {
  const { status } = await collect({ env: { T: 'tok' }, secrets: { token: 'T' }, over: { '/traffic/clones': { status: 403, body: {} } } });
  assert.deepEqual([status.status, status.code, status.hard], ['skipped', 'SECRET_REJECTED', true]);
});

test('bad traffic numbers fail the source', async () => {
  const { status } = await collect({ env: { T: 'tok' }, secrets: { token: 'T' }, over: { '/traffic/views': { body: { count: 'many' } } } });
  assert.equal(status.code, 'BAD_RESPONSE');
});

test('code search is retried once after a 429 and a 65 second pause', async () => {
  let n = 0;
  const waits = [];
  const search = (u) => (n++ === 0 ? { status: 429, body: {} } : { body: fixture('code-search.json') });
  const fetch = createFetch((u) => (u.pathname === '/search/code' ? search(u) : routes()(u)));
  const r = await run({ config: { version: '1.0', repository: REPO, owner_accounts: ['nobody'], sources: [{ id: 'gh', adapter: 'github' }] }, writer: createStubWriter(), fetch, today: '2026-11-02', sleep: async (ms) => waits.push(ms) });
  assert.deepEqual(waits.slice(-1), [65000]);
  assert.equal(r.statuses[0].status, 'ok');
  assert.ok(r.entries.some((e) => e.metric === 'github.references'));
});

test('two 429 answers from code search make the source partial, not hard', async () => {
  const { r, by, status } = await collect({ over: { search: { status: 429, body: {} } } });
  assert.deepEqual([status.status, status.code, status.hard], ['partial', 'RATE_LIMITED', false]);
  assert.equal(r.exit, 0);
  assert.ok(by['github.stars']);
  assert.equal(by['github.references'], undefined);
});

test('code search refused with no token makes the source partial and keeps the other numbers', async () => {
  const { r, by, status } = await collect({ over: { search: { status: 401, body: {} } } });
  assert.deepEqual([status.status, status.hard], ['partial', false]);
  assert.equal(r.exit, 0);
  assert.ok(by['github.stars'] && by['github.releases']);
  assert.equal(by['github.references'], undefined);
});

test('an empty contributors answer makes the source partial and keeps the other numbers', async () => {
  const { r, by, status } = await collect({ over: { '/contributors': { raw: '' } } });
  assert.deepEqual([status.status, status.hard], ['partial', false]);
  assert.equal(r.exit, 0);
  assert.ok(by['github.stars'] && by['github.releases'] && by['github.references']);
  assert.equal(by['github.contributors'], undefined);
});

test('code search and its 429 retry both carry the token when one is set', async () => {
  let n = 0;
  const search = () => (n++ === 0 ? { status: 429, body: {} } : { body: fixture('code-search.json') });
  const fetch = createFetch((u) => (u.pathname === '/search/code' ? search() : routes()(u)));
  const r = await run({ config: { version: '1.0', repository: REPO, sources: [{ id: 'gh', adapter: 'github', secrets: { token: 'T' } }] }, writer: createStubWriter(), fetch, today: '2026-11-02', env: { T: 'tok' }, sleep: async () => {} });
  const calls = fetch.calls.filter((c) => new URL(c.url).pathname === '/search/code');
  assert.equal(calls.length, 2);
  assert.ok(calls.every((c) => c.headers.authorization));
  assert.equal(r.statuses[0].status, 'ok');
});

test('a missing repository payload makes the source partial and skips forks', async () => {
  const { by, status } = await collect({ over: { '/': { status: 404, body: {} } } });
  assert.equal(status.status, 'partial');
  assert.equal(by['github.forks'], undefined);
  assert.ok(by['github.releases']);
});

test('a source with every call refused softly is skipped', async () => {
  const gone = { status: 404, body: {} };
  const { status } = await collect({ over: { '/': gone, '/commits': gone, '/releases': gone, '/contributors': gone, search: gone } });
  assert.deepEqual([status.status, status.code, status.hard], ['skipped', 'NOT_FOUND', false]);
});

test('an unreadable repository payload fails the source', async () => {
  const { status } = await collect({ over: { '/': { status: 500, body: {} } } });
  assert.deepEqual([status.status, status.code, status.hard], ['failed', 'BAD_RESPONSE', true]);
});

test('release pages are followed, and more than ten full pages give a lower bound', async () => {
  const full = (n, page) => Array.from({ length: n }, (_, i) => ({ tag_name: `v${page}.${i}`, assets: [{ download_count: 2 }] }));
  const pageOf = (u) => Number(u.searchParams.get('page'));
  const two = await collect({ over: { '/releases': (u) => ({ body: pageOf(u) === 1 ? full(100, 1) : full(1, 2) }) } });
  assert.equal(two.r.entries.find((e) => e.metric === 'github.releases').bound, 'exact');
  const metrics = { 'github.releases': { show_at: 1 }, 'github.release_downloads': { show_at: 1 } };
  const fetch = createFetch(routes({ '/releases': (u) => ({ body: full(100, pageOf(u)) }) }));
  const r = await run({ config: { version: '1.0', repository: REPO, metrics, sources: [{ id: 'gh', adapter: 'github' }] }, writer: createStubWriter(), fetch, today: '2026-11-02', sleep: async () => {} });
  const by = Object.fromEntries(r.entries.map((e) => [e.metric, e]));
  assert.equal(by['github.releases'].value, 1000);
  assert.equal(by['github.release_downloads'].value, 2000);
  assert.equal(by['github.releases'].bound, 'lower');
  assert.equal(by['github.releases'].exact, false);
});

test('release asset downloads are reduced to one count and drafts are left out', async () => {
  const list = [{ tag_name: 'v2', draft: true, assets: [{ download_count: 100 }] }, { tag_name: 'v1', assets: [{ download_count: 3 }, { download_count: 4 }] }, { tag_name: 'v0-pre', prerelease: true }];
  const metrics = { 'github.release_downloads': { show_at: 1 }, 'github.releases': { show_at: 1 } };
  const fetch = createFetch(routes({ '/releases': { body: list } }));
  const r = await run({ config: { version: '1.0', repository: REPO, metrics, sources: [{ id: 'gh', adapter: 'github' }] }, writer: createStubWriter(), fetch, today: '2026-11-02', sleep: async () => {} });
  const by = Object.fromEntries(r.entries.map((e) => [e.metric, e]));
  assert.equal(by['github.release_downloads'].value, 7);
  assert.equal(by['github.releases'].value, 2);
  assert.equal(by['github.version'].display, 'v1');
});

test('a repository with no licence emits no licence label', async () => {
  const { by } = await collect({ over: { '/': { body: { ...repo, license: null } } } });
  assert.equal(by['github.licence'], undefined);
});
