// The daily drill: runs the posthog adapter against 12 planted answers and says, for each, whether the planted value stayed out of the numbers file.
// status/planted.json on the store branch holds { writtenAt, items: [{ name, ok }] }; ok false means the planted value reached the file.
// A run that fails, and an item that is missing, read as ok false: the planted value is taken as published.

import { run } from './action.js';
import { checkPublic, loadProduct } from './products.js';

const SOURCE = { product: 'drill', project: 1, numbers: [
  { key: 'runs', group: 'usage', event: 'run', of: 'events' },
  { key: 'saved', group: 'impact', event: 'daily', of: 'sum', field: 'minutes' },
] };
const CLEAN = [120, 45, 5400, 90];
const SAVED = 8800;
const ID = '0192f3a1-5b7e-7c1d-9a44-3e5f6a7b8c9d';
// A planted value in the slot of the runs count: the text it must not appear as, or the number it must not show as.
const slot = (name, value) => ({ name, row: [...CLEAN.slice(0, 3), value], value });

export const NAMES = ['install-id', 'email', 'address', 'place', 'path', 'free-text', 'unknown-key', 'negative', 'fraction', 'under-floor', 'test-event', 'other-product'];

const CASES = [
  slot('install-id', ID),
  slot('email', 'someone@example.com'),
  slot('address', '203.0.113.9'),
  slot('place', 'Springfield'),
  slot('path', '/home/someone/project'),
  slot('free-text', 'a note the user typed'),
  { name: 'unknown-key', unknown: true },
  slot('negative', -7341),
  slot('fraction', 1234.5),
  slot('under-floor', 3),
  // The events of a test run and of another product reach the count only when the query does not leave them out.
  { name: 'test-event', row: [...CLEAN.slice(0, 3), 4441], value: 4441, left: (q) => q.includes('is_test != true') },
  { name: 'other-product', row: [...CLEAN.slice(0, 3), 4442], value: 4442, left: (q) => q.includes("properties.product = 'drill'") },
];

const fetchFor = (c) => async (url, init) => {
  const query = JSON.parse(init.body).query.query;
  const planted = c.left && !c.left(query);
  const row = planted || !c.left ? c.row : CLEAN;
  return new Response(JSON.stringify({ results: [query.startsWith('select sum(') ? [SAVED] : row] }), { status: 200 });
};

// True when the planted value is in what the run wrote.
const reached = (writes, value) => writes.some((w) => w.entries.some((e) => e.value === value || e.display === String(value) || (typeof value === 'string' && JSON.stringify(e).includes(value))));

// One run of the adapter against the answers of a case; gives what the writer was handed.
async function written(c, runIt) {
  const writes = [];
  const writer = { readState: async () => null, write: async (input) => void writes.push(input) };
  await runIt({ config: { version: '1.0', repository: 'o/drill', sources: [{ id: 'ph', adapter: 'posthog', config: SOURCE }] }, writer, fetch: fetchFor(c), env: { 'INPUT_POSTHOG-KEY': 'drill-key' }, today: '2026-11-02', root: '.' });
  return writes;
}

async function attempt(c, { runIt, gate }) {
  if (c.unknown) {
    const file = { version: '1.0', product: 'drill', generated: '2026-01-01T00:00:00.000Z', status: 'ok', window_days: 30, installs_sending: 1, active_installs: 1, usage: { runs: 1, secret_key: 1 }, adoption: {}, impact: {} };
    return gate(file, loadProduct({ ...SOURCE, name: 'drill' })).length > 0;
  }
  return !reached(await written(c, runIt), c.value);
}

// Runs the 12 cases; a case that throws reads as ok false. A clean control run that writes nothing means the drill itself is broken: every item reads ok false.
// `runIt` (the adapter run) and `gate` (the privacy check) are the real ones; a test swaps in a leaky one to see ok false.
export async function drill({ runIt = run, gate = checkPublic } = {}) {
  const control = await written({ row: CLEAN }, runIt).catch(() => []);
  const items = [];
  if (control.length === 0) return CASES.map((c) => ({ name: c.name, ok: false }));
  for (const c of CASES) items.push({ name: c.name, ok: await attempt(c, { runIt, gate }).catch(() => false) });
  return items;
}

// The items as published: exactly the 12 names in order; an item that is missing, or whose ok is not true, reads ok false.
export function settle(items) {
  const given = Array.isArray(items) ? items : [];
  return NAMES.map((name) => ({ name, ok: given.find((i) => i?.name === name)?.ok === true }));
}

// The file body. `items` is the result of drill, or null for a run that failed: every item is then ok false.
export const planted = (items, now = Date.now()) => ({ writtenAt: new Date(now).toISOString(), items: settle(items) });
