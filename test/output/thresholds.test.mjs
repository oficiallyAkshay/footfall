// Feature summed-totals (enrich.json). Default thresholds per metric (a contract change, see output.md) and the contributors count.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { run } from '../../src/action.js';
import { ADAPTERS, FACTS } from '../../src/adapters/index.js';
import { createStubWriter } from '../stubs/writer.js';
import { createFetch } from '../stubs/fetch.js';
import { makeStore } from '../stubs/store.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'footfall-thresholds-'));

async function display(metric, value, metrics) {
  fs.writeFileSync(path.join(dir, 't.json'), JSON.stringify({ v: value }));
  const config = { version: '1.0', repository: 'o/r', sources: [{ id: 's', adapter: 'json', config: { file: 't.json', path: 'v', metric, kind: 'count' } }], ...(metrics && { metrics }) };
  // The json source stands in for the adapter that owns the metric, so it carries that metric's built-in facts.
  const adapters = { ...ADAPTERS, json: { ...ADAPTERS.json, facts: () => ({ [metric]: FACTS[metric] ?? {} }) } };
  const r = await run({ config, adapters, root: dir, writer: createStubWriter(), today: '2026-11-02', env: {} });
  return r.entries[0].display;
}

test('the default threshold of each summed total, and 10 for any other count', async () => {
  const table = [
    ['github.contributors', 4, '< 5'], ['github.contributors', 5, '5'],
    ['github.watchers', 9, '< 10'], ['github.watchers', 10, '10'],
    ['github.page_views', 49, '< 50'], ['github.page_views', 50, '50'],
    ['github.stars', 49, '< 50'], ['github.stars', 50, '50'],
    ['github.references', 9, '< 10'], ['github.references', 10, '10'],
    ['custom.other', 9, '< 10'], ['custom.other', 10, '10'],
  ];
  for (const [metric, value, shown] of table) assert.equal(await display(metric, value, undefined), shown, `${metric} ${value}`);
});

test('a threshold in the config overrides the default', async () => {
  assert.equal(await display('github.stars', 5, { 'github.stars': { show_at: 5 } }), '5');
  assert.equal(await display('github.stars', 60, { 'github.stars': { show_at: 100 } }), '< 100');
});

test('contributors count leaves out the owner and bots, and the numbers file holds no login', async () => {
  const humans = ['user-1', 'user-2', 'user-3', 'user-4', 'user-5', 'user-6'].map((login) => ({ login, type: 'User' }));
  const people = [{ login: 'zed-owner', type: 'User' }, ...humans, { login: 'dependabot[bot]', type: 'Bot' }, { login: 'renovate-helper', type: 'Bot' }];
  const fetch = createFetch((u) => (u.pathname === '/repos/zed-owner/proj/contributors' ? { body: people } : undefined));
  const store = makeStore();
  const config = { version: '1.0', repository: 'zed-owner/proj', sources: [{ id: 'gh', adapter: 'github' }] };
  const r = await run({ config, writer: store.writer, fetch, today: '2026-11-02', env: {}, sleep: async () => {} });
  assert.equal(r.exit, 0);
  const text = store.read('footfall', 'footfall.numbers.json');
  const entry = JSON.parse(text).metrics['github.contributors'];
  assert.equal(entry.display, '6');
  assert.equal(entry.owner_excluded, true);
  for (const login of [...humans.map((h) => h.login), 'zed-owner', 'dependabot', 'renovate']) assert.equal(text.includes(login), false, login);
  assert.equal(r.log.join('\n').includes('user-1'), false);
});
