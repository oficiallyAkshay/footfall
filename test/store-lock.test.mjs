// Both workflows that write the store branch share one concurrency group, and never cancel a run in progress.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const root = new URL('..', import.meta.url).pathname;
const lock = (file) => {
  const text = fs.readFileSync(`${root}.github/workflows/${file}`, 'utf8').split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
  return /^concurrency:\n  group: (\S+)\n  cancel-in-progress: (\S+)\n/m.exec(text).slice(1);
};

test('consumer.yml and products.yml use one concurrency group with cancel-in-progress false', () => {
  const [a, b] = [lock('consumer.yml'), lock('products.yml')];
  assert.equal(a[0], b[0]);
  assert.equal(a[1], 'false');
  assert.equal(b[1], 'false');
});
