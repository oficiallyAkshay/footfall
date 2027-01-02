// Product numbers: reads PostHog every hour and builds one public totals-only file for each product.
// A headline total is over all time; installs are those of the last 30 days. The file's keys are listed in docs/products.md.
// A file holds counts and fixed words only: never an install id, an address or a place. `checkPublic` refuses any other key or value.
// A product with no events gets a file that says "no data yet" and is not counted as published (`publishedCount`).

import { readConfigFile } from './core/config-file.js';
import fs from 'node:fs';
import path from 'node:path';
import { EXIT, isWholeNumber } from './core/contract.js';
import { createClient } from './core/client.js';
import { createFileWriter } from './core/files.js';

const PRODUCTS_VERSION = '1.0';
export const NO_DATA = 'no data yet';
const FRESH_HOURS = 36;
const NO_DAILY = 'no daily event in 36 hours';
const NAME = /^[a-z][a-z0-9-]*$/;
const KEY = /^[a-z][a-z0-9_]*$/;
const EVENT = /^[\w$.-]+$/;
const GROUPS = ['usage', 'adoption', 'impact'];
const TOTALS = ['sum', 'max', 'latest'];
const FIELD = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$/;
const DEFAULT_HOST = 'https://us.posthog.com';
const HOURS = 3600 * 1000;
// An unchanged file is kept as it is (so the branch gets no commit) until its time is this old: it then gets a new time, so it never reads as stale.
// This is under the daily run interval, so every run renews each file and none is older than one interval plus the run time.
const KEEP_HOURS = 12;
const DAILY_EVENT = 'daily';
// Properties every event may carry beyond a product's listed fields.
const BASE_FIELDS = ['product', 'is_test', 'diag_schema'];

// Returns { host, products: [{ name, project, untagged, numbers: [{ key, group, event (absent: any), of, field or fields, all_time }] }] } or throws an Error that says what is wrong.
// A product whose events carry a new random id each time says `no_install_id`: installs are then never counted by id.
// `of` is "events" (how many were sent), "installs" (how many installs sent one), or a total of a field: "sum", "max" or "latest". The names the config lists are the only products read.
export function loadProductsConfig(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.products) || raw.products.length === 0) throw new Error('products must be a non-empty list');
  const seen = new Set();
  return { host: loadHost(raw.host), products: raw.products.map((p) => loadProduct(p, seen)) };
}

// The PostHog host of a config: an https address with no path, the US cloud when none is named.
export function loadHost(host = DEFAULT_HOST) {
  if (!/^https:\/\/[\w.-]+$/.test(host)) throw new Error('host must be an https address with no path');
  return host;
}

// One product of the config, checked and normalised. `seen` holds the names taken: a name used twice is refused.
export function loadProduct(p, seen = new Set()) {
  if (!NAME.test(p?.name ?? '') || seen.has(p.name)) throw new Error('each product needs a unique lowercase name');
  seen.add(p.name);
  // A product that sends no telemetry has no project, no daily event and no fields: it is listed and says "no data yet".
  const quiet = p.project === undefined && (p.numbers ?? []).length === 0 && p.daily_event === undefined && (p.fields ?? []).length === 0;
  if (!quiet && !/^\d+$/.test(String(p.project ?? ''))) throw new Error(`product ${p.name}: project must be a PostHog project number`);
  const numbers = (p.numbers ?? []).map((n) => {
    if (!KEY.test(n?.key ?? '') || !GROUPS.includes(n.group) || !(n.event === undefined ? n.of === 'installs' : EVENT.test(n.event)) || !['events', 'installs', ...TOTALS].includes(n.of)) throw new Error(`product ${p.name}: a number needs a key, a group (${GROUPS.join(', ')}), an event (installs may leave it out) and of events, installs, ${TOTALS.join(', ')}`);
    const several = n.fields !== undefined;
    if (several && !(n.of === 'latest' && n.field === undefined && Array.isArray(n.fields) && n.fields.length > 0 && n.fields.every((x) => FIELD.test(x ?? '')))) throw new Error(`product ${p.name}: only a latest number takes fields, a list of property names, in place of field`);
    if (isTotal(n) && !several && !FIELD.test(n.field ?? '')) throw new Error(`product ${p.name}: a total needs a field, a property name`);
    return { key: n.key, group: n.group, ...(n.event === undefined ? {} : { event: n.event }), of: n.of, ...(several ? { fields: n.fields } : isTotal(n) ? { field: n.field } : {}), ...(n.all_time === true ? { all_time: true } : {}) };
  });
  const noInstallId = p.no_install_id === true;
  if (noInstallId && numbers.some((n) => n.of === 'installs' || n.of === 'max')) throw new Error(`product ${p.name}: with no install id a number cannot be installs or max`);
  if (new Set(numbers.map((n) => n.key)).size !== numbers.length) throw new Error(`product ${p.name}: number keys must be unique`);
  const fields = p.fields ?? [];
  if (!Array.isArray(fields) || fields.some((f) => !/^[a-z][a-z0-9_]*$/.test(f ?? ''))) throw new Error(`product ${p.name}: fields must be a list of property names`);
  if (!EVENT.test(p.daily_event ?? DAILY_EVENT)) throw new Error(`product ${p.name}: daily_event is not an event name`);
  return { name: p.name, project: quiet ? null : String(p.project), untagged: p.untagged === true, ...(noInstallId ? { no_install_id: true } : {}), numbers, fields, daily_event: quiet ? null : (p.daily_event ?? DAILY_EVENT) };
}

// The one read of the products file: its parsed, checked config, or one Error that starts "products config:" and says what is wrong (a missing file, bad JSON or a bad list).
export function readProducts(cwd) {
  try {
    return loadProductsConfig(readConfigFile(cwd, 'products.config.json'));
  } catch (e) {
    throw new Error(`products config: ${e.message}`);
  }
}

const within = (days) => `timestamp > now() - interval ${days} day`;
const isTotal = (n) => TOTALS.includes(n.of);

// The events of one product, test events (is_test true) left out. Names are checked above, so they are safe in the text.
// Events of an `untagged` product carry no product property, so its listed event names tell them apart.
function eventsOf(product) {
  let own = `properties.product = '${product.name}'`;
  if (product.untagged) {
    const names = [...new Set([product.daily_event, ...product.numbers.flatMap((n) => n.event ?? [])])];
    own = `(${own} or (properties.product is null and event in (${names.map((e) => `'${e}'`).join(', ')})))`;
  }
  return `from events where ${own} and (properties.is_test is null or properties.is_test != true)`;
}

// The counts of a product: installs sending in 30 days, installs active in 7 days, events ever, then each listed count.
// With no install id the two install counts are 0 here and are left out of the file.
// A listed count is of the last 30 days unless it says all_time. A count of installs with no event takes any event of the product.
export function queryFor(product) {
  const extra = product.numbers.filter((n) => !isTotal(n)).map((n) => {
    const match = [n.event && `event = '${n.event}'`, !n.all_time && within(30)].filter(Boolean).join(' and ');
    if (!match) return 'countDistinct(distinct_id)';
    return n.of === 'events' ? `countIf(${match})` : `countDistinctIf(distinct_id, ${match})`;
  });
  const headline = product.no_install_id ? '0, 0' : `countDistinctIf(distinct_id, ${within(30)}), countDistinctIf(distinct_id, ${within(7)})`;
  return [`select ${headline}, count()${extra.map((e) => `, ${e}`).join('')}`, eventsOf(product)].join(' ');
}

// The totals of a product, or null when it lists none. Each install first gives one value: the sum of a field (amounts of
// one day), its highest (a running total, so it is never added up twice) or its newest in 30 days (how many there are now).
// The installs are then added up. An install with no such field gives no value.
// With no install id a newest value cannot be told apart by install, so it is the values of the newest day that holds the event added up (a daily event may be stamped at the start of the current day).
// A newest value may add several `fields` of one event: a missing one counts as nothing, and an event with none of them is passed over.
export function totalsQueryFor(product) {
  const totals = product.numbers.filter(isTotal);
  if (totals.length === 0) return null;
  const inner = totals.map((n, i) => {
    const values = (n.fields ?? [n.field]).map((f) => `toFloat(properties.${f})`);
    const value = n.fields ? values.map((v) => `if(${v} >= 0, ${v}, 0)`).join(' + ') : values[0];
    const held = values.map((v) => `${v} >= 0`).join(' or ');
    const match = `event = '${n.event}' and ${n.fields ? `(${held})` : held}`;
    if (n.of === 'latest' && product.no_install_id) return `sumIf(${value}, ${match} and toDate(timestamp) = (select max(toDate(timestamp)) ${eventsOf(product)} and ${match})) as t${i}`;
    if (n.of === 'latest') return `argMaxIf(${value}, timestamp, ${match} and ${within(30)}) as t${i}`;
    return `${n.of}If(${value}, ${match}) as t${i}`;
  });
  return `select ${totals.map((_, i) => `sum(t${i})`).join(', ')} from (select ${inner.join(', ')} ${eventsOf(product)} group by distinct_id)`;
}

// The default numbers of a product with an install id, read with one query of their own: installs (ids that sent the daily event, ever),
// users (people behind any event, ever), weekly and monthly active users (people with an event in 7 and in 30 days). Null when no default of these is on.
export const DEFAULT_QUERY_KEYS = ['installs', 'users', 'wau', 'mau'];
export function defaultsQueryFor(product, off = []) {
  const on = (k) => !off.includes(k);
  if (product.no_install_id || !DEFAULT_QUERY_KEYS.some(on)) return null;
  const column = { installs: `countDistinctIf(distinct_id, event = '${product.daily_event ?? DAILY_EVENT}')`, users: 'countDistinct(person_id)', wau: `countDistinctIf(person_id, ${within(7)})`, mau: `countDistinctIf(person_id, ${within(30)})` };
  return `select ${DEFAULT_QUERY_KEYS.map((k) => column[k]).join(', ')} ${eventsOf(product)}`;
}

// The query for the newest report (`daily_event`) of a product received in the last 36 hours: its properties, as the fault check reads them.
function diagQueryFor(product) {
  return `select properties ${eventsOf(product)} and event = '${product.daily_event ?? DAILY_EVENT}' and timestamp > now() - interval ${FRESH_HOURS} hour order by timestamp desc limit 1`;
}

// `row` is the result row of diagQueryFor. Returns { schema, extra }: the diag_schema (0 when absent) and how many fields are outside the product's list.
// Only counts leave this function: no field name or value reaches a file. Returns undefined when there is no daily event.
export function diagOf(product, row) {
  let props = row?.[0];
  if (typeof props === 'string') {
    try { props = JSON.parse(props); } catch { return undefined; }
  }
  if (!props || typeof props !== 'object') return undefined;
  const allowed = new Set([...BASE_FIELDS, ...(product.fields ?? [])]);
  const schema = Number(props.diag_schema);
  return { schema: Number.isInteger(schema) && schema > 0 ? schema : 0, extra: Object.keys(props).filter((k) => !k.startsWith('$') && !allowed.has(k)).length };
}

// `row` is the one result row of queryFor, `totals` that of totalsQueryFor. No events at all gives the "no data yet" file, never zeros.
// A total is rounded down to a whole count; one that no event holds is left out.
export function buildFile(product, row, generated, diag, totals = []) {
  const [installs, active, events, ...rest] = (row ?? []).map(Number);
  const base = { version: PRODUCTS_VERSION, product: product.name, generated };
  if (!(events > 0)) return { ...base, status: NO_DATA };
  const groups = Object.fromEntries(GROUPS.map((g) => [g, {}]));
  let counted = 0, summed = 0;
  for (const n of product.numbers) {
    if (!isTotal(n)) { groups[n.group][n.key] = rest[counted++]; continue; }
    const total = totals?.[summed++];
    if (typeof total === 'number' && total >= 0) groups[n.group][n.key] = Math.floor(total);
  }
  const headline = product.no_install_id ? {} : { installs_sending: installs, active_installs: active };
  return { ...base, status: 'ok', window_days: 30, ...headline, ...groups, ...(diag ? { diag_schema: diag.schema, diag_extra_fields: diag.extra } : {}) };
}

// Writes `file` unless the file there says the same apart from its time (`generated` or `at`). A file older than KEEP_HOURS is rewritten.
function writeIfChanged(writer, rel, file, now, keepHours = KEEP_HOURS) {
  const bare = ({ generated, at, ...rest }) => JSON.stringify(rest);
  return writer.writeJson(rel, file, (old) => old && bare(old) === bare(file) && now - Date.parse(old.generated ?? old.at) < keepHours * HOURS);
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
    for (const k of ['window_days', 'installs_sending', 'active_installs', 'diag_schema', 'diag_extra_fields', ...GROUPS]) allowed.add(k);
    for (const k of ['diag_schema', 'diag_extra_fields']) if (k in file && !isCount(file[k])) faults.push(k);
    // The two install counts come as a pair. A product with no install id has neither; every other product has both.
    const counted = product ? !product.no_install_id : 'installs_sending' in file || 'active_installs' in file;
    for (const k of ['installs_sending', 'active_installs']) if (counted ? !isCount(file[k]) : k in file) faults.push(k);
    if (!isCount(file.window_days)) faults.push('window_days');
    for (const g of GROUPS) {
      if (!file[g] || typeof file[g] !== 'object') faults.push(g);
      else for (const [k, v] of Object.entries(file[g])) if (!KEY.test(k) || k.length > 40 || !isCount(v) || (product && !product.numbers.some((n) => n.group === g && n.key === k))) faults.push(`${g}.${k}`);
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

// Coverage: the counts the outcome reads, and for each product the reason it misses a count (null when it counts).
// A product counts for the later two only with a fresh file that has data. fault-ready: a daily event with diag_schema 1 or more and no field outside the product's list.
// numbers-complete: the file holds every number the config lists for the product.
export function coverage(files, products, now) {
  const state = publishedCount(files, products.map((p) => p.name), now).products;
  const out = {};
  for (const p of products) {
    const f = files[p.name];
    const miss = state[p.name] === 'fresh' ? null : state[p.name];
    let fault = miss;
    const noDaily = !miss && f.diag_schema === undefined ? NO_DAILY : null;
    if (!fault) {
      if (noDaily) fault = noDaily;
      else if (f.diag_schema < 1) fault = 'diag_schema below 1';
      else if (f.diag_extra_fields > 0) fault = 'field outside the listed fields';
    }
    const gone = miss ? null : p.numbers.find((n) => f[n.group]?.[n.key] === undefined);
    out[p.name] = { published: miss, fault_ready: fault, numbers_complete: miss ?? noDaily ?? (gone ? `missing number ${gone.key}` : null) };
  }
  const count = (k) => Object.values(out).filter((r) => r[k] === null).length;
  return { version: PRODUCTS_VERSION, at: new Date(now).toISOString(), products_published: count('published'), products_fault_ready: count('fault_ready'), products_numbers_complete: count('numbers_complete'), products: out };
}

async function ask(product, config, http, query = queryFor(product)) {
  // A forced refresh: the default answer can be an hour old and empty.
  const res = await http.post(`${config.host}/api/projects/${product.project}/query/`, {
    secret: 'POSTHOG_READ_KEY',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: { kind: 'HogQLQuery', query }, refresh: 'force_blocking' }),
    timeoutMs: 60000,
  });
  if (!res.ok) throw new Error(`answered ${res.status}`);
  return (await res.json()).results?.[0];
}

// Exit 0 every product written, 1 none could be read, 2 the config or the key is missing, 4 some product was skipped after the others were written.
// A product that cannot be read keeps its last file (nothing is written for it) and is named in the log.
export async function read({ cwd = process.cwd(), outDir, out = console, fetch: fetchFn = fetch, now = Date.now(), env = {} } = {}) {
  let config;
  try {
    config = readProducts(cwd);
  } catch (e) {
    out.error(`::error::${e.message}`);
    return EXIT.INVALID;
  }
  if (!env.POSTHOG_READ_KEY) {
    out.error('::error::POSTHOG_READ_KEY is not set');
    return EXIT.INVALID;
  }
  const generated = new Date(now).toISOString();
  let written = 0;
  const skipped = [];
  const writer = createFileWriter(outDir);
  const http = createClient({ hosts: [new URL(config.host).hostname], secrets: { POSTHOG_READ_KEY: { value: env.POSTHOG_READ_KEY, host: new URL(config.host).hostname } }, fetch: fetchFn, log: () => {} });
  fs.mkdirSync(path.resolve(outDir, 'products'), { recursive: true });
  for (const product of config.products) {
    try {
      const row = product.project ? await ask(product, config, http) : undefined;
      // An aggregate answers with one row even for no events, so no row is an answer that cannot be read: keep the last file.
      if (product.project && !Array.isArray(row)) throw new Error('the answer has no result row');
      const sums = product.project ? totalsQueryFor(product) : null;
      const totals = sums ? await ask(product, config, http, sums) : undefined;
      let diag;
      try {
        if (!product.project) throw new Error('it sends no telemetry');
        diag = diagOf(product, await ask(product, config, http, diagQueryFor(product)));
      } catch (e) {
        out.log(`no daily event for ${product.name}: ${e.message}`);
      }
      const file = buildFile(product, row, generated, diag, totals);
      const faults = checkPublic(file, product);
      if (faults.length > 0) throw new Error(`refused: ${faults.join(', ')}`);
      writeIfChanged(writer, `products/${product.name}.json`, file, now);
      written++;
    } catch (e) {
      out.log(`skipped ${product.name}: ${e.message}`);
      skipped.push(product.name);
    }
  }
  // A product taken out of the config keeps no file: its old numbers would be served as live.
  const listed = new Set(config.products.map((p) => p.name));
  for (const f of fs.readdirSync(path.resolve(outDir, 'products'))) {
    const name = f.replace(/\.json$/, '');
    if (name !== f && name !== 'published' && NAME.test(name) && !listed.has(name)) fs.rmSync(path.resolve(outDir, 'products', f));
  }
  out.log(`products: ${written} of ${config.products.length} written`);
  // A skipped product keeps its old file, so the run ends red now, after every other product is written.
  if (skipped.length > 0) out.log(`::warning::products skipped: ${skipped.join(', ')}`);
  if (written === 0) return EXIT.NOTHING;
  return skipped.length > 0 ? EXIT.HARD : EXIT.OK;
}

// The hourly check: reads the product files in `dir/products`, writes `dir/products/published.json` and `dir/posthog-coverage.json`. Exit 0, or 2 when the products file is bad.
export function check({ cwd = process.cwd(), dir, out = console, now = Date.now() } = {}) {
  let config;
  try {
    config = readProducts(cwd);
  } catch (e) {
    out.error(`::error::${e.message}`);
    return EXIT.INVALID;
  }
  const files = {};
  for (const p of config.products) {
    try {
      files[p.name] = JSON.parse(fs.readFileSync(path.resolve(dir, 'products', `${p.name}.json`), 'utf8'));
    } catch {
      // a missing or unreadable file counts as missing
    }
  }
  const result = publishedCount(files, config.products.map((p) => p.name), now);
  const writer = createFileWriter(dir);
  writeIfChanged(writer, 'products/published.json', result, now);
  writeIfChanged(writer, 'posthog-coverage.json', coverage(files, config.products, now), now);
  out.log(`products published: ${result.published} of ${config.products.length}`);
  return EXIT.OK;
}
