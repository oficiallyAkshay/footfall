// run: load the config, run every source through its adapter, apply the flip rules, hand the entries to the writer.
// Exit codes: 0 ok, 1 nothing collected, 2 invalid input or state, 3 store failure, 4 published with hard failures.
// When several apply the most severe ends the run, in the order 2, 3, 1, 4, 0.

import { AdapterError, DEFAULT_SHOW_AT, PLAIN_VIEW, DEFAULT_STALE_AFTER_DAYS, ERRORS, defaultLabel, EXIT, STATE_VERSION, STATUS, isHard, today as todayText } from './core/contract.js';
import { createClient, schemeOf } from './core/client.js';
import { createFileReader } from './core/files.js';
import { createLogger, createMasker } from './core/log.js';
import { evaluateFlip } from './core/flip.js';
import { loadAdapter, loadConfig } from './core/loader.js';
import { checkObservations } from './core/observation.js';

const DEFAULT_WRITER = new URL('./output/index.js', import.meta.url).href;

function buildContext({ source, adapter, cfg, env, root, fetch, timeoutMs, today, sleep, log, mask }) {
  const slice = source.config ?? {};
  const needs = adapter.needs ?? {};
  const secrets = {};
  const bound = {};
  for (const need of needs.secrets ?? []) {
    schemeOf(need.name, need.auth); // a bad declaration is refused whether or not the secret is set
    // The config binds a secret to a variable; an adapter may also name the variable its secret comes from (`env`), so the config names none.
    const variable = source.secrets?.[need.name] ?? need.env;
    const value = variable ? env[variable] : undefined;
    if (!value && (source.secrets?.[need.name] || need.required)) throw new AdapterError('SECRET_MISSING', `secret ${need.name} is declared but absent`);
    if (value) {
      secrets[need.name] = value;
      mask.add(value); // a secret an adapter reads from its own variable is masked from here on, as a bound one is
      bound[need.name] = { value, host: typeof need.host === 'function' ? need.host(slice) : need.host, auth: need.auth };
    }
  }
  const hosts = typeof needs.hosts === 'function' ? needs.hosts(slice) : needs.hosts ?? [];
  const http = createClient({ hosts, secrets: bound, fetch, timeoutMs, log: createLogger(log, mask) });
  const lowered = new Set(cfg.owner_accounts.map((o) => o.toLowerCase()));
  const isOwner = (login) => lowered.has(String(login).toLowerCase()); // GitHub logins are case-insensitive
  return { config: slice, owners: cfg.owner_accounts, isOwner, repository: cfg.repository, settings: cfg.settings ?? {}, http, files: createFileReader(root), secrets, today, sleep };
}

async function collect(args, seen) {
  const adapter = await loadAdapter(args.source, args.root, args.adapters);
  const ctx = buildContext({ ...args, adapter });
  const declared = typeof adapter.metrics === 'function' ? adapter.metrics(ctx.config) : adapter.metrics;
  const result = await adapter.collect(ctx);
  const status = result?.status === STATUS.PARTIAL ? STATUS.PARTIAL : STATUS.OK;
  // Only a partial may carry a code, and only a code that leaves the run green (info): any other code, or a code on ok, is a bad result.
  const code = result?.code;
  if (code !== undefined && (status !== STATUS.PARTIAL || !ERRORS[code] || ERRORS[code].log !== 'info')) {
    throw new AdapterError('BAD_OBSERVATION', `a ${status} result may not carry the code ${String(code)}`);
  }
  const facts = typeof adapter.facts === 'function' ? adapter.facts(ctx.config) : adapter.facts ?? {};
  return { status, code, exempt: Array.isArray(adapter.exempt) ? adapter.exempt : [], facts, observations: checkObservations(result?.observations, declared, seen, args.today) };
}

// Runs one source. Every failure becomes a status; nothing here throws.
async function runSource(args, seen) {
  const { source, mask } = args;
  try {
    const r = await collect(args, seen);
    return { id: source.id, status: r.status, code: r.code, hard: false, exempt: r.exempt, facts: r.facts, observations: r.observations };
  } catch (e) {
    const code = ERRORS[e.code]?.scope === 'source' ? e.code : 'ADAPTER_ERROR'; // a run-level code is the core's alone
    return { id: source.id, status: ERRORS[code].status, code, hard: isHard(code), message: mask(e.message), observations: [] };
  }
}

// The first run has no State; a readable State always holds both maps (parseState), so nothing else is defaulted.
const EMPTY_STATE = { flips: {}, pending: {} };

// firstRun: no earlier run left evidence (see isFirstRun); a count at or over its threshold then flips at once. A count fed by
// the Clonometer all-time total (a metric the adapter lists in `exempt`) also flips at once: it only grows. Otherwise the two-run rule applies.
function toEntries(observed, cfg, facts, state, firstRun, today) {
  const { flips, pending: pendings } = state ?? EMPTY_STATE;
  const entries = [];
  const nextFlips = { ...flips };
  const nextPending = { ...pendings };
  for (const { source, exempt, o } of observed) {
    const m = cfg.metrics[o.metric] ?? {};
    const f0 = facts[o.metric] ?? {};
    const showAt = m.show_at ?? f0.show_at ?? DEFAULT_SHOW_AT;
    const twoRun = firstRun || exempt.includes(o.metric) ? undefined : { pending: typeof pendings[o.metric] === 'string' ? pendings[o.metric] : undefined };
    const f = evaluateFlip(o, showAt, flips[o.metric], today, twoRun);
    if (f.flipped_at) nextFlips[o.metric] = f.flipped_at;
    if (f.pending) nextPending[o.metric] = f.pending;
    else delete nextPending[o.metric];
    entries.push({
      metric: o.metric, label: m.label ?? f0.label ?? defaultLabel(o.metric), kind: o.kind, display: f.display, exact: f.shown && o.bound === 'exact',
      ...(f.shown && { value: f.value }), ...(o.kind === 'count' && { show_at: showAt }), ...(f.flipped_at && { flipped_at: f.flipped_at }),
      as_of: o.as_of, stale_after_days: m.stale_after_days ?? DEFAULT_STALE_AFTER_DAYS, bound: o.bound, owner_excluded: o.owner_excluded, scope: o.scope, source,
    });
  }
  return { entries, nextFlips, nextPending };
}

// A first run: there is no State, or State holds no flips and no pending dates and no readable numbers file exists.
// A writer without readNumbers has no previous file to offer.
async function isFirstRun(state, writer, branch) {
  if (state == null) return true;
  if (Object.keys(state.flips).length > 0 || Object.keys(state.pending).length > 0) return false;
  return !(await writer.readNumbers?.(branch));
}

export async function run(opts = {}) {
  // `adapters` maps the built-in ids to their modules, `shapes` lists the shapes, `arrange` is the display step (config to view),
  // and `detected` ({ shape, reason }) with `added` (one more source) come from the caller.
  const { env = {}, root = '.', fetch = globalThis.fetch, timeoutMs, branch, adapters = {}, shapes = [], arrange = () => PLAIN_VIEW } = opts;
  const today = opts.today ?? todayText();
  const sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const secretNames = Array.isArray(opts.config?.sources) ? opts.config.sources.flatMap((s) => Object.values(s?.secrets ?? {})) : [];
  const mask = createMasker(secretNames.map((n) => env[n]));
  const lines = [];
  const log = (line) => lines.push(line);
  const done = (exit, extra = {}) => ({ exit, published: false, statuses: [], entries: [], log: lines, ...extra });
  const stop = (code, e) => {
    lines.push(`${code}: ${mask(e.message)}`);
    return done(ERRORS[code].exit, { code });
  };

  let cfg;
  try {
    cfg = loadConfig(opts.config, { branch, shapes, adapters });
  } catch (e) {
    return stop(e.code, e);
  }
  let state;
  let writer;
  try {
    writer = typeof opts.writer === 'object' ? opts.writer : await import(opts.writer ?? DEFAULT_WRITER);
    state = await writer.readState(cfg.store_branch);
  } catch (e) {
    return stop('STORE_FAILED', e);
  }
  if (state != null && !state.version) return stop('STATE_INVALID', new Error('state version is missing, unreadable or of another major'));

  // The caller detects the shape and may add a source; the core only runs what it is given.
  const { detected = { shape: cfg.shape, reason: 'set in the config' }, added } = opts;
  cfg = { ...cfg, shape: detected.shape, sources: added ? [...cfg.sources, added] : cfg.sources };
  const view = arrange(cfg);

  const seen = new Set();
  const statuses = [];
  const observed = [];
  const facts = {};
  for (const source of cfg.sources) {
    // The added source runs last and stays out when an adapter of the config already gives package numbers.
    if (source === added && [...seen].some((m) => m.startsWith('package.'))) continue;
    const r = await runSource({ source, cfg, adapters, env, root, fetch, timeoutMs, today, sleep, log, mask }, seen);
    lines.push(`source ${r.id}: ${r.status}${r.code ? ` ${r.code}` : ''}${r.message ? ` (${r.message})` : ''}`);
    statuses.push({ id: r.id, status: r.status, ...(r.code && { code: r.code }), hard: r.hard, ...(r.message && { message: r.message }) });
    Object.assign(facts, r.facts);
    for (const o of r.observations) observed.push({ source: r.id, exempt: r.exempt, o });
  }
  lines.push(`shape ${detected.shape} (${detected.reason})`);
  const hard = statuses.some((s) => s.hard);
  if (observed.length === 0) return { ...stop('NOTHING_COLLECTED', new Error('no source gave an observation')), statuses };

  let entries;
  try {
    const firstRun = await isFirstRun(state, writer, cfg.store_branch);
    const next = toEntries(observed, cfg, facts, state, firstRun, today);
    entries = next.entries;
    const pending = Object.keys(next.nextPending).length > 0 ? { pending: next.nextPending } : {};
    // The writer returns the skipped sources that left no entry in the file it wrote; a writer that returns nothing names none.
    const emptied = new Set(((await writer.write({ date: today, config: cfg, view, statuses, entries, state: { version: STATE_VERSION, flips: next.nextFlips, ...pending } })) ?? []).map((s) => s.id));
    for (const s of statuses) if (s.status !== STATUS.OK) lines.push(`::warning::source ${s.id}: ${s.status}${s.code ? ` ${s.code}` : ''}${emptied.has(s.id) ? ', no entry left' : ''}`);
  } catch (e) {
    return { ...stop('STORE_FAILED', e), statuses };
  }
  return done(hard ? EXIT.HARD : EXIT.OK, { published: true, statuses, entries });
}
