// The Clonometer ledger reader. It only reads. An absent ledger branch is a skip; schema 1 is the one accepted value.

import { AdapterError } from './contract.js';

const num = (v) => typeof v === 'number' && Number.isFinite(v);

export function createLedger({ http, repository, branch, file }) {
  async function read() {
    let doc;
    try {
      // Host allowed by the ticket: the Clonometer reader reads the public ledger file (no token, see test/fixtures/token-matrix.md).
      doc = await http.getJson(`https://raw.githubusercontent.com/${repository}/${branch}/${file}`);
    } catch (e) {
      throw e.code === 'NOT_FOUND' ? new AdapterError('LEDGER_ABSENT', `no ledger on branch ${branch}`) : e;
    }
    if (doc?.schema !== 1) throw new AdapterError('SCHEMA_CHANGED', `ledger schema is ${doc?.schema}`);
    if (!num(doc.last7) || !num(doc.total) || !num(doc.window?.uniques) || typeof doc.updated !== 'string') throw new AdapterError('BAD_RESPONSE', 'ledger fields are not numeric');
    return { last7: doc.last7, total: doc.total, uniques: doc.window.uniques, updated: doc.updated };
  }
  return { read };
}
