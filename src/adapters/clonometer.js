// Built-in adapter: reads the Clonometer ledger (last7, total, window uniques). It never writes.
// An absent ledger branch is a skip; schema 1 is the one accepted value. The ledger only grows, so its all-time total flips at once (`exempt`); the 7 day and unique counts can fall and keep the two-run rule.

import { AdapterError, DEFAULT_LEDGER_BRANCH } from '../core/contract.js';
import { rawUrl } from '../raw-url.js';
import { observe } from '../core/observation.js';

const num = (v) => typeof v === 'number' && Number.isFinite(v);

export function createLedger({ http, repository, branch, file, sleep }) {
  async function read() {
    let doc;
    const url = rawUrl(repository, branch, file);
    try {
      // Host allowed by the ticket: the Clonometer reader reads the public ledger file (no token, see test/fixtures/token-matrix.md).
      try {
        doc = await http.getJson(url);
      } catch (e) {
        if (e.code !== 'BAD_RESPONSE' && e.code !== 'TIMEOUT') throw e;
        await sleep(5000); // the file host may lag seconds behind the push; one retry
        doc = await http.getJson(url);
      }
    } catch (e) {
      throw e.code === 'NOT_FOUND' ? new AdapterError('LEDGER_ABSENT', `no ledger on branch ${branch}`) : e;
    }
    if (doc?.schema !== 1) throw new AdapterError('SCHEMA_CHANGED', `ledger schema is ${doc?.schema}`);
    if (!num(doc.last7) || !num(doc.total) || !num(doc.window?.uniques) || typeof doc.updated !== 'string') throw new AdapterError('BAD_RESPONSE', 'ledger fields are not numeric');
    return { last7: doc.last7, total: doc.total, uniques: doc.window.uniques, updated: doc.updated };
  }
  return { read };
}

export default {
  id: 'clonometer',
  api_version: '1.0',
  settings: { clonometer_branch: DEFAULT_LEDGER_BRANCH, clonometer_file: 'clones.json' }, // config keys and their defaults
  ledger_branch: 'clonometer_branch', // the setting that names a branch the store branch may not use
  exempt: ['clonometer.clones_total'],
  metrics: { 'clonometer.clones_7d': 'count', 'clonometer.clones_total': 'count', 'clonometer.unique_cloners': 'count' },
  facts: { 'clonometer.clones_7d': { label: 'Clones, 7 days' }, 'clonometer.clones_total': { label: 'Clones, all time' }, 'clonometer.unique_cloners': { label: 'Unique cloners, 14 days' } },
  needs: { hosts: ['raw.githubusercontent.com'], files: [], secrets: [] },
  async collect(ctx) {
    const { clonometer_branch: branch, clonometer_file: file } = ctx.settings;
    const l = await createLedger({ http: ctx.http, repository: ctx.repository, branch, file, sleep: ctx.sleep }).read();
    const at = { as_of: l.updated, scope: 'clones, all visitors' };
    return {
      status: 'ok',
      observations: [
        observe('clonometer.clones_7d', l.last7, 'count', ctx, at),
        observe('clonometer.clones_total', l.total, 'count', ctx, at),
        observe('clonometer.unique_cloners', l.uniques, 'count', ctx, at),
      ],
    };
  },
};
