import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const dir = new URL('./fixtures/', import.meta.url).pathname;
const files = fs.readdirSync(dir);

test('every JSON fixture parses', () => {
  for (const f of files.filter((x) => x.endsWith('.json'))) JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
});

test('the recorded Clonometer file has the keys the reader needs', () => {
  const c = JSON.parse(fs.readFileSync(path.join(dir, 'clonometer-clones.json'), 'utf8'));
  for (const k of ['total', 'last7', 'since', 'updated', 'window']) assert.ok(k in c, k);
  assert.equal(typeof c.total, 'number');
});

test('the repository payload carries the fields the GitHub adapter reads', () => {
  const r = JSON.parse(fs.readFileSync(path.join(dir, 'repository.json'), 'utf8'));
  for (const k of ['stargazers_count', 'forks_count', 'subscribers_count', 'pushed_at']) assert.ok(k in r, k);
});

test('every fixture is listed in the fixture index', () => {
  const index = fs.readFileSync(path.join(dir, 'README.md'), 'utf8');
  for (const f of files.filter((x) => x !== 'README.md')) assert.ok(index.includes(f), `${f} missing from README.md`);
});
