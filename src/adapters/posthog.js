// Built-in adapter: the numbers of one product, read from PostHog into the numbers file. The query and the refusals are those of
// src/products.js (`checkPublic`: no install id, address or place; no zeros for no data). Config: the product, its project, its numbers.
// The read key is the Action input `posthog-key`; the config names no secret. Events marked is_test and events of other products are left out.

import { AdapterError } from '../core/contract.js';
import { observe } from '../core/observation.js';
import { DEFAULT_QUERY_KEYS, NO_DATA, buildFile, checkPublic, defaultsQueryFor, loadHost, loadProduct, queryFor, totalsQueryFor } from '../products.js';

const name = (group, key) => `posthog.${group}.${key}`;
// The default set: each has one name, label and counting rule (src/contract/adapter.md). `default_off` in the slice turns one off.
const DEFAULTS = {
  installs_sending: { label: 'Installs sending, 30 days', span: 'last 30 days' },
  active_installs: { label: 'Active installs, 7 days', span: 'last 7 days' },
  installs: { label: 'Installs, all time', span: 'all time' },
  users: { label: 'Users, all time', span: 'all time' },
  wau: { label: 'Weekly active users', span: 'last 7 days' },
  mau: { label: 'Monthly active users', span: 'last 30 days' },
};
const HEADLINE = Object.fromEntries(Object.entries(DEFAULTS).map(([k, d]) => [`posthog.${k}`, d.label]));
const offOf = (slice) => {
  const off = slice.default_off ?? [];
  if (!Array.isArray(off) || off.some((k) => !(k in DEFAULTS))) throw new Error(`default_off must list names of ${Object.keys(DEFAULTS).join(', ')}`);
  return off;
};
const onOf = (slice) => Object.keys(DEFAULTS).filter((k) => !offOf(slice).includes(k));
const TOTALS = ['sum', 'max', 'latest'];
// The product of a slice, with the host: a slice with no project is no product to read.
const productOf = (slice) => {
  if (slice.project === undefined) throw new Error('posthog needs product and project');
  return loadProduct({ ...slice, name: slice.product });
};
const metricsOf = (slice) => {
  const p = productOf(slice);
  return [...(p.no_install_id ? [] : onOf(slice).map((k) => `posthog.${k}`)), ...p.numbers.map((n) => name(n.group, n.key))];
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
    const off = offOf(ctx.config);
    const defaultsQuery = defaultsQueryFor(product, off);
    const defaults = { ...file, ...(defaultsQuery ? Object.fromEntries((await ask(defaultsQuery)).map((v, i) => [DEFAULT_QUERY_KEYS[i], Number(v)])) : {}) };
    const observations = [];
    // A default the events cannot support is left out, never shown as zero; the two install counts of the headline keep their rule.
    if (!product.no_install_id) {
      for (const k of Object.keys(DEFAULTS)) {
        const v = defaults[k];
        if (off.includes(k) || !Number.isInteger(v) || v < 0 || (DEFAULT_QUERY_KEYS.includes(k) && v === 0)) continue;
        observations.push(observe(`posthog.${k}`, v, 'count', ctx, { scope: scope(DEFAULTS[k].span) }));
      }
    }
    for (const n of product.numbers) {
      const value = file[n.group][n.key];
      if (value !== undefined) observations.push(observe(name(n.group, n.key), value, 'count', ctx, { scope: scope(spanOf(n)) }));
    }
    return { status: 'ok', observations };
  },
};
