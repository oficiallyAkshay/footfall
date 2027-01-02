// Built-in adapter: the numbers of one product, read from PostHog into the numbers file. The query and the refusals are those of
// src/products.js (`checkPublic`: no install id, address or place; no zeros for no data). Config: the product, its project, its numbers.
// The read key is the Action input `posthog-key`; the config names no secret. Events marked is_test and events of other products are left out.

import { AdapterError } from '../core/contract.js';
import { observe } from '../core/observation.js';
import { NO_DATA, buildFile, checkPublic, loadHost, loadProduct, queryFor, totalsQueryFor } from '../products.js';

const name = (group, key) => `posthog.${group}.${key}`;
const HEADLINE = { 'posthog.installs_sending': 'Installs sending, 30 days', 'posthog.active_installs': 'Active installs, 7 days' };
const TOTALS = ['sum', 'max', 'latest'];
// The product of a slice, with the host: a slice with no project is no product to read.
const productOf = (slice) => {
  if (slice.project === undefined) throw new Error('posthog needs product and project');
  return loadProduct({ ...slice, name: slice.product });
};
const metricsOf = (slice) => {
  const p = productOf(slice);
  return [...(p.no_install_id ? [] : Object.keys(HEADLINE)), ...p.numbers.map((n) => name(n.group, n.key))];
};
// A total has its own span; `all_time` is for the counts of events and installs.
const spanOf = (n) => ((TOTALS.includes(n.of) ? n.of !== 'latest' : n.all_time) ? 'all time' : 'last 30 days');

export default {
  id: 'posthog',
  api_version: '1.0',
  hideable: false, // the numbers are the maker's own product, so no shape hides them
  metrics: (slice) => Object.fromEntries(metricsOf(slice).map((m) => [m, 'count'])),
  facts: () => Object.fromEntries(Object.entries(HEADLINE).map(([m, label]) => [m, { label }])),
  check(source) {
    try {
      loadHost(source.config?.host);
      if (metricsOf(source.config ?? {}).length === 0) return 'posthog has no number to read: list numbers, or drop no_install_id';
    } catch (e) {
      return e.message;
    }
    return undefined;
  },
  needs: {
    hosts: (slice) => [new URL(loadHost(slice.host)).hostname],
    files: [],
    // The key is the Action input `posthog-key`, which a workflow sets from its own secret.
    secrets: [{ name: 'key', host: (slice) => new URL(loadHost(slice.host)).hostname, required: true, env: 'INPUT_POSTHOG-KEY' }],
  },
  async collect(ctx) {
    const product = productOf(ctx.config);
    const host = loadHost(ctx.config.host);
    // A forced refresh: the default answer can be an hour old and empty. An aggregate always has one row, so no row is an answer that cannot be read.
    const ask = async (query) => {
      const res = await ctx.http.post(`${host}/api/projects/${product.project}/query/`, {
        secret: 'key',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ query: { kind: 'HogQLQuery', query }, refresh: 'force_blocking' }),
        timeoutMs: 60000,
      });
      if (res.status === 429) throw new AdapterError('RATE_LIMITED', 'rate limited by the PostHog host');
      if (res.status === 401 || res.status === 403) throw new AdapterError('SECRET_REJECTED', `status ${res.status} from the PostHog host`);
      if (res.status === 404) throw new AdapterError('NOT_FOUND', 'the PostHog project was not found');
      if (res.status !== 200) throw new AdapterError('BAD_RESPONSE', `status ${res.status} from the PostHog host`);
      let answer;
      try {
        answer = await res.json();
      } catch (e) {
        // The timeout also covers the body: a body that comes too slowly is a soft TIMEOUT, as `getJson` reads it.
        throw new AdapterError(['AbortError', 'TimeoutError'].includes(e?.name) ? 'TIMEOUT' : 'BAD_RESPONSE', 'the answer could not be read in time');
      }
      const row = answer?.results?.[0];
      if (!Array.isArray(row)) throw new AdapterError('BAD_RESPONSE', 'the answer has no result row');
      return row;
    };
    const row = await ask(queryFor(product));
    const sums = totalsQueryFor(product);
    const file = buildFile(product, row, `${ctx.today}T00:00:00.000Z`, undefined, sums ? await ask(sums) : undefined);
    const faults = checkPublic(file, product);
    if (faults.length > 0) throw new AdapterError('BAD_OBSERVATION', `refused: ${faults.join(', ')}`);
    if (file.status === NO_DATA) throw new AdapterError('NOT_FOUND', `no data yet for ${product.name}`);
    const scope = (span) => `PostHog, product ${product.name}, ${span}`;
    const observations = product.no_install_id ? [] : [
      observe('posthog.installs_sending', file.installs_sending, 'count', ctx, { scope: scope('last 30 days') }),
      observe('posthog.active_installs', file.active_installs, 'count', ctx, { scope: scope('last 7 days') }),
    ];
    for (const n of product.numbers) {
      const value = file[n.group][n.key];
      if (value !== undefined) observations.push(observe(name(n.group, n.key), value, 'count', ctx, { scope: scope(spanOf(n)) }));
    }
    return { status: 'ok', observations };
  },
};
