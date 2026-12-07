// The config check and the adapter loader. A source names its adapter by a built-in id or a relative file path.

import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { AdapterError, BUILT_IN, KINDS, METRIC_NAME, checkVersion } from './contract.js';
import { SHAPES } from '../presets/index.js';

const REPO = /^[\w.-]+\/[\w.-]+$/;
const METRIC = /^[\w.-]+$/;
const posInt = (v) => Number.isInteger(v) && v >= 1;

const bad = (message) => new AdapterError('CONFIG_INVALID', message);

// Returns the normalised config, or throws CONFIG_INVALID, SAME_BRANCH. `branch` is the Action input that overrides store_branch.
export function loadConfig(raw, { branch } = {}) {
  if (!raw || typeof raw !== 'object') throw bad('config is not an object');
  if (!checkVersion(raw.version)) throw bad('config version is missing, unreadable or of another major');
  if (!REPO.test(raw.repository ?? '')) throw bad('repository must be owner/name');
  const owners = raw.owner_accounts ?? [raw.repository.split('/')[0]];
  if (!Array.isArray(owners) || owners.some((o) => typeof o !== 'string')) throw bad('owner_accounts must be a list of names');
  if (raw.shape !== undefined && !SHAPES.includes(raw.shape)) throw bad(`shape must be one of ${SHAPES.join(', ')}`);
  // Checked as written, before a json source's own label and threshold are merged in: a merge would hide a bad entry.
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
    store_branch: branch ?? raw.store_branch ?? 'footfall',
    clonometer_branch: raw.clonometer_branch ?? 'badges',
    clonometer_file: raw.clonometer_file ?? 'clones.json',
    sources: raw.sources,
    metrics: { ...raw.metrics },
  };
  // A list would pass the two comparisons below and still turn into a branch name when git reads it.
  for (const key of ['store_branch', 'clonometer_branch']) if (typeof config[key] !== 'string' || !config[key]) throw bad(`${key} must be a non-empty string`);
  if (config.store_branch === 'main') throw bad('store branch must not be main');
  if (config.store_branch === config.clonometer_branch) throw new AdapterError('SAME_BRANCH', `store branch ${config.store_branch} is the Clonometer branch`);
  if (!Array.isArray(raw.sources) || raw.sources.length === 0) throw bad('sources must be a non-empty list');
  const ids = new Set();
  for (const s of raw.sources) {
    if (typeof s?.id !== 'string' || !METRIC.test(s.id) || ids.has(s.id)) throw bad('each source needs a unique id');
    ids.add(s.id);
    if (typeof s.adapter !== 'string' || !(BUILT_IN.includes(s.adapter) || /^\.\.?\//.test(s.adapter))) throw bad(`source ${s.id}: adapter must be a built-in id or a relative path`);
    if (s.secrets !== undefined && !(s.secrets && typeof s.secrets === 'object' && Object.values(s.secrets).every((v) => typeof v === 'string'))) throw bad(`source ${s.id}: secrets must map a name to an environment variable name`);
    if (s.adapter === 'json') {
      const c = s.config ?? {};
      if (!METRIC_NAME.test(c.metric ?? '') || !KINDS.includes(c.kind) || typeof c.path !== 'string' || !(Boolean(c.url) !== Boolean(c.file))) throw bad(`source ${s.id}: json needs metric, kind, path and one of url or file`);
      const entry = { ...(c.label !== undefined && { label: c.label }),...(c.show_at !== undefined && { show_at: c.show_at }) };
      config.metrics[c.metric] = { ...entry, ...config.metrics[c.metric] };
    }
  }
  for (const [name, m] of Object.entries(config.metrics)) {
    if (m.label !== undefined && !(typeof m.label === 'string' && m.label)) throw bad(`metric ${name}: label must be a non-empty string`);
    for (const key of ['show_at', 'stale_after_days']) if (m[key] !== undefined && !posInt(m[key])) throw bad(`metric ${name}: ${key} must be a whole number of 1 or more`);
  }
  return config;
}

// Loads the adapter module for a source and checks its api_version.
export async function loadAdapter(source, root) {
  let adapter;
  try {
    if (BUILT_IN.includes(source.adapter)) {
      adapter = (await import(`../adapters/${source.adapter}.js`)).default;
    } else {
      const file = path.resolve(root, source.adapter);
      if (!file.startsWith(path.resolve(root) + path.sep)) throw new Error('outside the repository');
      adapter = (await import(pathToFileURL(file).href)).default;
    }
  } catch (e) {
    throw new AdapterError('ADAPTER_LOAD', `adapter ${source.adapter} did not load: ${e.message}`);
  }
  if (!checkVersion(adapter?.api_version)) throw new AdapterError('UNSUPPORTED_VERSION', `adapter ${source.adapter} has api_version ${adapter?.api_version}`);
  return adapter;
}
