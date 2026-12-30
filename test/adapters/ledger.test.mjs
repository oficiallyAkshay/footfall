import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLedger } from '../../src/adapters/clonometer.js';
import { AdapterError } from '../../src/core/contract.js';

const doc = { schema: 1, last7: 3, total: 9, window: { uniques: 2 }, updated: '2026-12-27' };
const make = (answers) => {
  const calls = { get: 0, sleeps: [] };
  const http = { getJson: async () => { const a = answers[calls.get++]; if (a instanceof Error) throw a; return a; } };
  const ledger = createLedger({ http, repository: 'o/r', branch: 'badges', file: 'clones.json', sleep: async (ms) => { calls.sleeps.push(ms); } });
  return { ledger, calls };
};
const bad = () => new AdapterError('BAD_RESPONSE', 'status 503 from raw.githubusercontent.com');

test('one 503 then a 200 reads the ledger after one 5 second wait', async () => {
  const { ledger, calls } = make([bad(), doc]);
  assert.equal((await ledger.read()).total, 9);
  assert.deepEqual(calls.sleeps, [5000]);
});

test('two 503s in a row still fail with BAD_RESPONSE', async () => {
  const { ledger, calls } = make([bad(), bad(), doc]);
  await assert.rejects(ledger.read(), { code: 'BAD_RESPONSE' });
  assert.equal(calls.get, 2);
});

test('an absent ledger is not retried', async () => {
  const { ledger, calls } = make([new AdapterError('NOT_FOUND', 'x'), doc]);
  await assert.rejects(ledger.read(), { code: 'LEDGER_ABSENT' });
  assert.equal(calls.get, 1);
});

test('no answer (TIMEOUT) is retried once', async () => {
  const { ledger } = make([new AdapterError('TIMEOUT', 'x'), doc]);
  assert.equal((await ledger.read()).last7, 3);
});
