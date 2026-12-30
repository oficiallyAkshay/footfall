// The fixed names of the adapter contract: kinds, statuses, exit codes, error codes and the version rule.
// src/contract/adapter.md documents each of them; a test keeps the two in step.

import { isFresh } from './flip.js';

const SUPPORTED_MAJOR = '1';
export const KINDS = Object.freeze(['count', 'label']);
export const STATUS = Object.freeze({ OK: 'ok', PARTIAL: 'partial', SKIPPED: 'skipped', FAILED: 'failed' });
export const EXIT = Object.freeze({ OK: 0, NOTHING: 1, INVALID: 2, STORE: 3, HARD: 4 });
export const METRIC_NAME = /^\w[\w-]*\.[\w.-]+$/; // namespaced: "github.stars"; a bare word such as "constructor" is not a metric
export const DEFAULT_SHOW_AT = 10;
// Default thresholds, used by every shape and by the summed totals; the config key `metrics.<name>.show_at` overrides each. Any other count uses DEFAULT_SHOW_AT.
export const DEFAULT_SHOW_AT_BY_METRIC = Object.freeze({ 'github.contributors': 5, 'github.watchers': 10, 'github.page_views': 50, 'github.stars': 50, 'github.references': 10 });
export const DEFAULT_STALE_AFTER_DAYS = 7;
// Default labels: the plain name of each built-in metric; the config key `metrics.<name>.label` overrides each.
export const DEFAULT_LABELS = Object.freeze({
  'github.stars': 'Stars', 'github.forks': 'Forks', 'github.watchers': 'Watchers', 'github.contributors': 'Contributors',
  'github.releases': 'Releases', 'github.release_downloads': 'Release downloads', 'github.references': 'Referenced by',
  'github.clones': 'Clones, 14 days', 'github.page_views': 'Page views, 14 days', 'github.unique_visitors': 'Unique visitors, 14 days',
  'github.version': 'Version', 'github.licence': 'Licence', 'github.last_commit': 'Last commit',
  'clonometer.clones_7d': 'Clones, 7 days', 'clonometer.clones_total': 'Clones, all time', 'clonometer.unique_cloners': 'Unique cloners, 14 days',
  'package.downloads': 'Downloads', 'package.dependent_repos': 'Dependent repositories', 'package.dependent_packages': 'Dependent packages',
  'package.latest_version': 'Latest version',
});
// Any other metric: the part after its last dot, with spaces for underscores and a capital first letter ("custom.weekly_signups": "Weekly signups").
export function defaultLabel(metric) {
  const word = metric.slice(metric.lastIndexOf('.') + 1).replaceAll('_', ' ');
  return DEFAULT_LABELS[metric] ?? word.charAt(0).toUpperCase() + word.slice(1);
}
// The State file version: `run` writes it and the writer's resetState writes it.
export const STATE_VERSION = '1.0';
export const BUILT_IN = Object.freeze(['github', 'clonometer', 'json', 'ecosystems']);
// The built-in adapters whose metrics a shape may hide: every one but `json`, whose metric is the maker's own.
export const HIDEABLE = Object.freeze(BUILT_IN.filter((id) => id !== 'json'));
// The store branch a config, the widget and the totals script use when they name none.
export const DEFAULT_STORE_BRANCH = 'footfall';
// The numbers file on the store branch: the writer writes it, the widget and the totals script read it.
export const NUMBERS_FILE = 'footfall.numbers.json';
// A repository as `owner/name`, in the config and the totals config.
export const REPO_PATTERN = /^[\w.-]+\/[\w.-]+$/;
// A threshold, a stale age: a whole number of 1 or more.
export const isWholeNumber = (v) => Number.isInteger(v) && v >= 1;
// The floor text of a count under its threshold, and the test that a display is one.
export const floorText = (showAt) => `< ${showAt}`;
export const isFloor = (display) => display.startsWith('< ');

// `log` is info for a code that leaves the run green and error for every other; `scope` is run for the codes that end the
// whole run (exit 1, 2, 3) and source for the codes that end one source only (exit 0 and 4).
// `attempts` is the tries the core makes: 1 for a code read from an answer, 0 where no request is sent. A retry inside an
// adapter (code search) or inside the writer (a push that is not a fast-forward) is not counted here.
const row = (status, exit, action, report, attempts = 1) => Object.freeze({ status, exit, action, report, attempts, log: exit === 0 ? 'info' : 'error', scope: [1, 2, 3].includes(exit) ? 'run' : 'source' });

// One row per error code. `exit` 4 marks a hard failure; 0 means the run still ends green.
export const ERRORS = Object.freeze({
  RATE_LIMITED: row('skipped', 0, 'skip the source', 'source status line'),
  TIMEOUT: row('skipped', 0, 'skip the source', 'source status line'),
  NOT_FOUND: row('skipped', 0, 'skip the source', 'source status line'),
  LEDGER_ABSENT: row('skipped', 0, 'skip the source (no ledger yet)', 'source status line'),
  FILE_ABSENT: row('skipped', 0, 'skip the source', 'source status line'),
  SECRET_MISSING: row('skipped', 4, 'skip the source', 'source status line and job annotation', 0),
  SECRET_REJECTED: row('skipped', 4, 'skip the source, no retry', 'source status line and job annotation'),
  UNSUPPORTED_VERSION: row('skipped', 4, 'skip the source', 'source status line and job annotation', 0),
  SCHEMA_CHANGED: row('failed', 4, 'fail the source', 'source status line and job annotation'),
  BAD_RESPONSE: row('failed', 4, 'fail the source', 'source status line and job annotation'),
  BAD_KIND: row('failed', 4, 'fail the source', 'source status line and job annotation'),
  BAD_OBSERVATION: row('failed', 4, 'fail the source', 'source status line and job annotation'),
  HOST_NOT_DECLARED: row('failed', 4, 'refuse the request, fail the source', 'source status line and job annotation', 0),
  INSECURE_URL: row('failed', 4, 'refuse the request, fail the source', 'source status line and job annotation', 0),
  REDIRECT_FOREIGN: row('failed', 4, 'refuse the redirect, fail the source', 'source status line and job annotation'),
  PATH_ESCAPE: row('failed', 4, 'refuse the file, fail the source', 'source status line and job annotation'),
  ADAPTER_LOAD: row('failed', 4, 'fail the source', 'source status line and job annotation', 0),
  ADAPTER_ERROR: row('failed', 4, 'fail the source', 'source status line and job annotation'),
  CONFIG_INVALID: row('failed', 2, 'halt before any call', 'job annotation', 0),
  SAME_BRANCH: row('failed', 2, 'halt before any call', 'job annotation', 0),
  STATE_INVALID: row('failed', 2, 'halt before any call', 'job annotation', 0),
  STORE_FAILED: row('failed', 3, 'end the run, publish nothing more', 'job annotation'),
  NOTHING_COLLECTED: row('failed', 1, 'publish nothing', 'job annotation', 0),
});

export class AdapterError extends Error {
  constructor(code, message = code) {
    super(message);
    this.name = 'AdapterError';
    this.code = code;
  }
}

// The one numbers-file test: a supported version and a metrics object.
export const isNumbersFile = (v) => checkVersion(v?.version) && Boolean(v.metrics) && typeof v.metrics === 'object';

// The one entry test: an object with a display text. Every reader of a numbers entry starts here.
export const isNumbersEntry = (m) => Boolean(m) && typeof m === 'object' && typeof m.display === 'string';

// The one fresh test of an entry: a readable entry still inside its stale limit on `today`. `hidden` is the bar's own cut.
export const isShown = (m, today) => isNumbersEntry(m) && isFresh(m.as_of, m.stale_after_days, today);

// The one raw address of a file of a repository's branch: the numbers file, the Clonometer ledger.
export const rawUrl = (repo, branch, file = NUMBERS_FILE) => `https://raw.githubusercontent.com/${repo}/${branch}/${file}`;

// The one date: `YYYY-MM-DD`, a real calendar day. `today` is the UTC day as that text.
export const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const isDate = (s) => typeof s === 'string' && DATE.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);
export const today = () => new Date().toISOString().slice(0, 10);
// A date an observation or an entry may carry: a real day, not after `now`.
export const isPastDate = (s, now = today()) => isDate(s) && s <= now;

// The one reader of a numbers file's text: a supported file whose entries each have a display and a real as_of not after `now`.
// An entry that fails is left out; a file that cannot be read, or is of another major, is null.
export function parseNumbers(text, now = today()) {
  try {
    const v = JSON.parse(text);
    if (!isNumbersFile(v)) return null;
    return { ...v, metrics: Object.fromEntries(Object.entries(v.metrics).filter(([, m]) => isNumbersEntry(m) && isPastDate(m.as_of, now))) };
  } catch {
    return null;
  }
}

export const isHard = (code) => ERRORS[code].exit === 4;

// `major.minor` as a string. A higher or lower minor is accepted; any other major, a missing or an unreadable version is not.
export function checkVersion(version, major = SUPPORTED_MAJOR) {
  const m = typeof version === 'string' ? /^(\d+)\.(\d+)$/.exec(version) : null;
  return Boolean(m) && m[1] === major;
}
