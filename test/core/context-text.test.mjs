import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { run } from '../../src/action.js';
import { createStubWriter } from '../stubs/writer.js';
import { createFetch } from '../stubs/fetch.js';

const doc = fs.readFileSync(new URL('../../src/contract/adapter.md', import.meta.url), 'utf8');

// The members the context table of adapter.md names, and the ones the run really hands to collect.
test('the context table of adapter.md names exactly the members of the context', async () => {
  let ctx;
  const probe = { id: 'probe', api_version: '1.0', metrics: { 'probe.n': 'count' }, needs: { hosts: [], files: [], secrets: [] }, async collect(c) { ctx = c; return { status: 'ok', observations: [] }; } };
  await run({ config: { version: '1.0', repository: 'o/r', sources: [{ id: 'p', adapter: 'probe' }] }, adapters: { probe }, root: '.', writer: createStubWriter(), fetch: createFetch(() => undefined), today: '2026-11-02', env: {} });
  const table = doc.split('## Context')[1].split('##')[0];
  const named = [...table.matchAll(/^\| `(\w+)` \| [^|]+ \|/gm)].map((m) => m[1]).sort();
  assert.deepEqual(named, Object.keys(ctx).sort());
  assert.deepEqual(Object.keys(ctx.http).sort(), ['get', 'getJson', 'post']);
  for (const op of ['http.get', 'http.post', 'http.getJson']) assert.ok(doc.includes(`| \`${op}\` |`), op);
  assert.doesNotMatch(doc, /`ledger\.read`/);
});
