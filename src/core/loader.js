// The config check and the adapter loader. A source names its adapter by a built-in id or a relative file path.

import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { AdapterError, DEFAULT_LEDGER_BRANCH, DEFAULT_STORE_BRANCH, METRIC_NAME, REPO_PATTERN, checkVersion, isWholeNumber, refusedStoreBranch } from './contract.js';

const METRIC = /^[\w.-]+$/;

const bad = (message) => new AdapterError('CONFIG_INVALID', message);

// Returns the normalised config, or throws CONFIG_INVALID, SAME_BRANCH. `branch` is the Action input that overrides store_branch;
// `shapes` lists the shapes a config may name and `adapters` maps each built-in adapter id to its module.
export function loadConfig(raw, { branch, shapes = [], adapters = {} } = {}) {
  if (!raw || typeof raw !== 'object') throw bad('config is not an object');
  if (!checkVersion(raw.version)) throw bad('config version is missing, unreadable or of another major');
  if (!REPO_PATTERN.test(raw.repository ?? '')) throw bad('repository must be owner/name');
  const owners = raw.owner_accounts ?? [raw.repository.split('/')[0]];
  if (!Array.isArray(owners) || owners.some((o) => typeof o !== 'string')) throw bad('owner_accounts must be a list of names');
  if (raw.shape !== undefined && !shapes.includes(raw.shape)) throw bad(`shape must be one of ${shapes.join(', ')}`);
  const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
  if (raw.metrics !== undefined && !(isObject(raw.metrics) && Object.values(raw.metrics).every(isObject))) throw bad('metrics must be an object of objects');
  const order = raw.order === undefined ? [] : raw.order;
  if (!Array.isArray(order) || order.some((m) => typeof m !== 'string' || !METRIC_NAME.test(m)) || new Set(order).size !== order.length) throw bad('order must be a list of metric names, each once');
  const config = {
    version: raw.version,
    shape: raw.shape,
    order,
    repository: raw.repository,
    owner_accounts: owners,
    store_branch: branch ?? raw.store_branch ?? DEFAULT_STORE_BRANCH,
    sources: raw.sources,
    metrics: { ...raw.metrics },
  };
  // Each adapter declares the config keys it reads, with their defaults; the core only copies them.
  const declared = Object.values(adapters).filter((a) => a.settings);
  for (const a of declared) for (const [key, dflt] of Object.entries(a.settings)) config[key] = raw[key] ?? dflt;
  const ledgerKeys = declared.map((a) => a.ledger_branch).filter(Boolean);
  config.settings = Object.fromEntries(declared.flatMap((a) => Object.keys(a.settings)).map((k) => [k, config[k]]));
  // A list would pass the two comparisons below and still turn into a branch name when git reads it.
  for (const key of ['store_branch', ...ledgerKeys]) if (typeof config[key] !== 'string' || !config[key]) throw bad(`${key} must be a non-empty string`);
  for (const key of ledgerKeys.length ? ledgerKeys : [undefined]) {
    const refused = refusedStoreBranch(config.store_branch, key ? config[key] : DEFAULT_LEDGER_BRANCH);
    if (refused === 'main') throw bad('store branch must not be main');
    if (refused === 'ledger') throw new AdapterError('SAME_BRANCH', `store branch ${config.store_branch} is the ledger branch`);
  }
  if (!Array.isArray(raw.sources) || raw.sources.length === 0) throw bad('sources must be a non-empty list');
  const ids = new Set();
  for (const s of raw.sources) {
    if (typeof s?.id !== 'string' || !METRIC.test(s.id) || ids.has(s.id)) throw bad('each source needs a unique id');
    ids.add(s.id);
    const builtIn = typeof s.adapter === 'string' && Object.hasOwn(adapters, s.adapter);
    if (typeof s.adapter !== 'string' || !(builtIn || /^\.\.?\//.test(s.adapter))) throw bad(`source ${s.id}: adapter must be a built-in id or a relative path`);
    if (s.secrets !== undefined && !(s.secrets && typeof s.secrets === 'object' && Object.values(s.secrets).every((v) => typeof v === 'string'))) throw bad(`source ${s.id}: secrets must map a name to an environment variable name`);
    const fault = builtIn ? adapters[s.adapter].check?.(s) : undefined;
    if (fault) throw bad(`source ${s.id}: ${fault}`);
  }
  for (const [name, m] of Object.entries(config.metrics)) {
    if (m.label !== undefined && !(typeof m.label === 'string' && m.label)) throw bad(`metric ${name}: label must be a non-empty string`);
    for (const key of ['show_at', 'stale_after_days']) if (m[key] !== undefined && !isWholeNumber(m[key])) throw bad(`metric ${name}: ${key} must be a whole number of 1 or more`);
  }
  return config;
}

const checked = new WeakSet(); // adapters whose api_version passed: each is checked once, at load

// Loads the adapter module for a source and checks its api_version once.
export async function loadAdapter(source, root, adapters = {}) {
  let adapter;
  try {
    if (Object.hasOwn(adapters, source.adapter)) {
      adapter = adapters[source.adapter];
    } else {
      const file = path.resolve(root, source.adapter);
      if (!file.startsWith(path.resolve(root) + path.sep)) throw new Error('outside the repository');
      adapter = (await import(pathToFileURL(file).href)).default;
    }
  } catch (e) {
    throw new AdapterError('ADAPTER_LOAD', `adapter ${source.adapter} did not load: ${e.message}`);
  }
  if (checked.has(adapter)) return adapter;
  if (!checkVersion(adapter?.api_version)) throw new AdapterError('UNSUPPORTED_VERSION', `adapter ${source.adapter} has api_version ${adapter?.api_version}`);
  checked.add(adapter);
  return adapter;
}
