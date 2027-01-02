// The daily drill: 12 planted answers, ok false when a planted value reaches the file, and a missing item counts as published.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { NAMES, drill, planted, settle } from '../src/planted.js';

const NOW = Date.parse('2026-12-27T12:00:00Z');

test('the real adapter keeps all 12 planted values out of the file', async () => {
  const items = await drill();
  assert.deepEqual(items.map((i) => i.name), NAMES);
  assert.equal(NAMES.length, 12);
  assert.deepEqual(items.filter((i) => !i.ok), []);
});

test('a planted value that gets through reads ok false', async () => {
  // A leaky run: it writes whatever number the answer held, so the planted count reaches the file.
  const runIt = async ({ fetch, writer }) => {
    const res = await fetch('https://us.posthog.com/api/projects/1/query/', { body: JSON.stringify({ query: { query: 'select count()' } }) });
    const value = (await res.json()).results[0][3];
    await writer.write({ entries: [{ metric: 'posthog.usage.runs', value, display: String(value) }] });
  };
  const items = await drill({ runIt, gate: () => [] });
  assert.equal(items.length, 12);
  assert.ok(items.every((i) => i.ok === false));
});

test('a drill that writes nothing, or throws, reads ok false for every item', async () => {
  for (const runIt of [async () => {}, async () => { throw new Error('down'); }]) {
    const items = await drill({ runIt });
    assert.equal(items.length, 12);
    assert.ok(items.every((i) => i.ok === false));
  }
});

test('a missing item counts as published, so it reads ok false', () => {
  const some = settle([{ name: 'email', ok: true }, { name: 'place', ok: 'yes' }, { name: 'stray', ok: true }]);
  assert.deepEqual(some.map((i) => i.name), NAMES);
  assert.deepEqual(some.filter((i) => i.ok).map((i) => i.name), ['email']);
  assert.ok(settle(undefined).every((i) => !i.ok));
  const file = planted([], NOW);
  assert.equal(file.writtenAt, '2026-12-27T12:00:00.000Z');
  assert.equal(file.items.length, 12);
});

test('the script writes status/planted.json, and a failed run writes ok false for every item', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'footfall-planted-'));
  const script = new URL('../scripts/planted.mjs', import.meta.url).pathname;
  for (const [mode, every] of [['run', true], ['fail', false]]) {
    const r = spawnSync(process.execPath, [script, mode, dir], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const file = JSON.parse(fs.readFileSync(path.join(dir, 'status', 'planted.json'), 'utf8'));
    assert.deepEqual(Object.keys(file), ['writtenAt', 'items']);
    assert.deepEqual(file.items.map((i) => i.name), NAMES);
    assert.ok(file.items.every((i) => i.ok === every));
  }
  assert.equal(spawnSync(process.execPath, [script, 'nope'], { encoding: 'utf8' }).status, 2);
});

test('the workflow starts by itself once a day, shares the store lock, and writes ok false when the drill fails', () => {
  const yml = fs.readFileSync(new URL('../.github/workflows/planted.yml', import.meta.url), 'utf8');
  assert.deepEqual([...yml.matchAll(/cron: "([^"]+)"/g)].map((m) => m[1]), ['41 5 * * *']);
  assert.match(yml, /concurrency:\n {2}group: footfall-consumer\n {2}cancel-in-progress: false/);
  assert.match(yml, /name: Write ok false for every item\n {8}if: \$\{\{ failure\(\) \}\}\n {8}run: node scripts\/planted\.mjs fail store/);
  assert.match(yml, /name: Save to the footfall branch\n {8}if: \$\{\{ !cancelled\(\) \}\}/);
  assert.doesNotMatch(yml, /secrets\./);
});
