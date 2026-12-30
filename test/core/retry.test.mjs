import test from 'node:test';
import assert from 'node:assert/strict';
import { retryOnce } from '../../src/core/retry.js';

test('retryOnce runs again after the wait and returns the second outcome', async () => {
  let n = 0;
  const slept = [];
  const out = await retryOnce(async () => ++n, { sleep: async (ms) => { slept.push(ms); }, delayFor: ({ value }) => (value === 1 ? 5 : null) });
  assert.equal(out, 2);
  assert.deepEqual(slept, [5]);
});

test('retryOnce rethrows an error that asks for no wait', async () => {
  await assert.rejects(retryOnce(async () => { throw new Error('x'); }, { sleep: async () => {}, delayFor: () => null }), /x/);
});
