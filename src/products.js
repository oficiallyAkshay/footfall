// Product numbers: reads PostHog once a day and builds one public totals-only file for each product.
// A file holds counts and fixed words only: never an install id, an address or a place. `checkPublic` refuses any other key or value.
// A product with no events gets a file that says "no data yet" and is not counted as published (`publishedCount`).

import fs from 'node:fs';
import path from 'node:path';
import { EXIT, isWholeNumber } from './core/contract.js';

export const PRODUCTS_VERSION = '1.0';
export const NO_DATA = 'no data yet';
export const FRESH_HOURS = 36;
const NAME = /^[a-z][a-z0-9-]*$/;
const EVENT = /^[\w$.-]+$/;
const GROUPS = ['usage', 'adoption', 'impact'];
const DEFAULT_HOST = 'https://us.posthog.com';
const HOURS = 3600 * 1000;

// Returns { host, products: [{ name, project, numbers: [{ key, group, event, of }] }] } or throws an Error that says what is wrong.
// `of` is "events" (how many were sent) or "installs" (how many installs sent one). The names the config lists are the only products read.
export function loadProductsConfig(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.products) || raw.products.length === 0) throw new Error('products must be a non-empty list');
  const host = raw.host ?? DEFAULT_HOST;
  if (!/^https:\/\/[\w.-]+$/.test(host)) throw new Error('host must be an https address with no path');
  const seen = new Set();
  const products = raw.products.map((p) => {
    if (!NAME.test(p?.name ?? '') || seen.has(p.name)) throw new Error('each product needs a unique lowercase name');
    seen.add(p.name);
    if (!/^\d+$/.test(String(p.project ?? ''))) throw new Error(`product ${p.name}: project must be a PostHog project number`);
    const numbers = (p.numbers ?? []).map((n) => {
      if (!/^[a-z][a-z0-9_]*$/.test(n?.key ?? '') || !GROUPS.includes(n.group) || !EVENT.test(n.event ?? '') || !['events', 'installs'].includes(n.of)) throw new Error(`product ${p.name}: a number needs a key, a group (${GROUPS.join(', ')}), an event and of events or installs`);
      return { key: n.key, group: n.group, event: n.event, of: n.of };
    });
    if (new Set(numbers.map((n) => n.key)).size !== numbers.length) throw new Error(`product ${p.name}: number keys must be unique`);
    return { name: p.name, project: String(p.project), numbers };
  });
  return { host, products };
}

// The one query for a product: installs sending in 30 days, installs active in 7 days, then each listed number.
// Test events (is_test true) and events of other products are left out. Names are checked above, so they are safe in the text.
export function queryFor(product) {
  const extra = product.numbers.map((n) => (n.of === 'events' ? `countIf(event = '${n.event}')` : `countDistinctIf(distinct_id, event = '${n.event}')`));
  return [
    `select count(distinct distinct_id), countDistinctIf(distinct_id, timestamp > now() - interval 7 day), count()${extra.map((e) => `, ${e}`).join('')}`,
    `from events where properties.product = '${product.name}' and (properties.is_test is null or properties.is_test != true) and timestamp > now() - interval 30 day`,
  ].join(' ');
}

// `row` is the one result row of queryFor. No events at all gives the "no data yet" file, never zeros.
export function buildFile(product, row, generated) {
  const [installs, active, events, ...rest] = (row ?? []).map(Number);
  const base = { version: PRODUCTS_VERSION, product: product.name, generated };
  if (!(events > 0)) return { ...base, status: NO_DATA };
  const groups = Object.fromEntries(GROUPS.map((g) => [g, {}]));
  product.numbers.forEach((n, i) => { groups[n.group][n.key] = rest[i]; });
  return { ...base, status: 'ok', window_days: 30, installs_sending: installs, active_installs: active, ...groups };
}

const isCount = (v) => Number.isInteger(v) && v >= 0;
const isIso = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(v);

// The faults of a product file, as a list of words; an empty list means it is safe to publish.
// With the product's config, a number key must be one the config lists. Only the fixed keys may appear, every number is a whole count and every string is a fixed word, so an install id, an address or a place cannot be in it.
export function checkPublic(file, product) {
  const faults = [];
  const allowed = new Set(['version', 'product', 'generated', 'status']);
  if (!file || typeof file !== 'object') return ['not an object'];
  if (file.version !== PRODUCTS_VERSION) faults.push('version');
  if (!NAME.test(file.product ?? '')) faults.push('product');
  if (!isIso(file.generated)) faults.push('generated');
  if (file.status === 'ok') {
    for (const k of ['window_days', 'installs_sending', 'active_installs', ...GROUPS]) allowed.add(k);
    for (const k of ['window_days', 'installs_sending', 'active_installs']) if (!isCount(file[k])) faults.push(k);
    for (const g of GROUPS) {
      if (!file[g] || typeof file[g] !== 'object') faults.push(g);
      else for (const [k, v] of Object.entries(file[g])) if (!/^[a-z][a-z_]*[a-z0-9]?$/.test(k) || k.length > 40 || !isCount(v) || (product && !product.numbers.some((n) => n.group === g && n.key === k))) faults.push(`${g}.${k}`);
    }
  } else if (file.status !== NO_DATA) faults.push('status');
  for (const k of Object.keys(file)) if (!allowed.has(k)) faults.push(`key ${k}`);
  return faults;
}

// The products published now: a file that has data, passes checkPublic and is no older than 36 hours.
// A file that says "no data yet", a file that is too old and a product with no file are not published; each gets its reason.
export function publishedCount(files, names, now) {
  const products = {};
  for (const name of names) {
    const f = files[name];
    if (!f) products[name] = 'missing';
    else if (checkPublic(f).length > 0) products[name] = 'refused';
    else if (f.status === NO_DATA) products[name] = NO_DATA;
    else products[name] = now - Date.parse(f.generated) > FRESH_HOURS * HOURS ? 'stale' : 'fresh';
  }
  return { version: PRODUCTS_VERSION, generated: new Date(now).toISOString(), published: Object.values(products).filter((s) => s === 'fresh').length, products };
}

async function ask(product, config, key, fetchFn) {
  const res = await fetchFn(`${config.host}/api/projects/${product.project}/query/`, {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    // A forced refresh: the default answer can be an hour old and empty.
    body: JSON.stringify({ query: { kind: 'HogQLQuery', query: queryFor(product) }, refresh: 'force_blocking' }),
    signal: AbortSignal.timeout(60000),
  });
  if (!res.ok) throw new Error(`answered ${res.status}`);
  return (await res.json()).results?.[0];
}

// Exit 0 every product written, 1 none could be read, 2 the config or the key is missing.
// A product that cannot be read keeps its last file (nothing is written for it) and is named in the log.
export async function read({ cwd = process.cwd(), outDir, out = console, fetch: fetchFn = fetch, now = Date.now(), env = {} } = {}) {
  let config;
  try {
    config = loadProductsConfig(JSON.parse(fs.readFileSync(path.resolve(cwd, 'products.config.json'), 'utf8')));
  } catch (e) {
    out.error(`::error::products config: ${e.message}`);
    return EXIT.INVALID;
  }
  if (!env.POSTHOG_READ_KEY) {
    out.error('::error::POSTHOG_READ_KEY is not set');
    return EXIT.INVALID;
  }
  const generated = new Date(now).toISOString();
  let written = 0;
  fs.mkdirSync(path.resolve(outDir, 'products'), { recursive: true });
  for (const product of config.products) {
    try {
      const file = buildFile(product, await ask(product, config, env.POSTHOG_READ_KEY, fetchFn), generated);
      const faults = checkPublic(file, product);
      if (faults.length > 0) throw new Error(`refused: ${faults.join(', ')}`);
      fs.writeFileSync(path.resolve(outDir, 'products', `${product.name}.json`), `${JSON.stringify(file, null, 2)}\n`);
      written++;
    } catch (e) {
      out.log(`skipped ${product.name}: ${e.message}`);
    }
  }
  out.log(`products: ${written} of ${config.products.length} written`);
  return written === 0 ? EXIT.NOTHING : EXIT.OK;
}

// The hourly check: reads the product files in `dir/products`, writes `dir/products/published.json`. Always exit 0.
export function check({ cwd = process.cwd(), dir, out = console, now = Date.now() } = {}) {
  const config = loadProductsConfig(JSON.parse(fs.readFileSync(path.resolve(cwd, 'products.config.json'), 'utf8')));
  const files = {};
  for (const p of config.products) {
    try {
      files[p.name] = JSON.parse(fs.readFileSync(path.resolve(dir, 'products', `${p.name}.json`), 'utf8'));
    } catch {
      // a missing or unreadable file counts as missing
    }
  }
  const result = publishedCount(files, config.products.map((p) => p.name), now);
  fs.mkdirSync(path.resolve(dir, 'products'), { recursive: true });
  fs.writeFileSync(path.resolve(dir, 'products', 'published.json'), `${JSON.stringify(result, null, 2)}\n`);
  out.log(`products published: ${result.published} of ${config.products.length}`);
  return EXIT.OK;
}
