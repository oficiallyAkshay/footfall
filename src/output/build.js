// The numbers file, built from one run's entries. Pure: no file, no network, no git.
// An entry that reaches here already carries the flip result: a floor has no `value`, and none is copied.

import { checkVersion } from '../core/contract.js';
import { isFresh } from '../core/flip.js';
import { arrange } from '../presets/index.js';

export const NUMBERS_VERSION = '1.1';

const shape = (e) => ({
  display: e.display, label: e.label, kind: e.kind, exact: e.exact, as_of: e.as_of,
  stale_after_days: e.stale_after_days, bound: e.bound, owner_excluded: e.owner_excluded, source: e.source,
});

// The previous numbers file. Absent, unreadable, or of another major means no prior entries, by design.
export function parseNumbers(text) {
  try {
    const v = JSON.parse(text);
    return checkVersion(v?.version) && v.metrics && typeof v.metrics === 'object' ? v : null;
  } catch {
    return null;
  }
}

// The State file. Anything that is not a JSON object comes back as `{}`, which has no version, so the run halts on it.
export function parseState(text) {
  try {
    const v = JSON.parse(text);
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

// Only fresh metrics appear. The previous file is read for one thing: a flipped count (State holds its flip date) or a label
// whose source was skipped, failed or partial this run keeps its last entry until its stale limit. A source that ran ok
// and no longer emits the metric, or that is no longer in the config, loses it.
const KEEPING = new Set(['skipped', 'failed', 'partial']);

// The one keep test: the previous entries this run keeps, as [name, entry] pairs.
export function keptEntries({ date, statuses, entries, flips }, prior) {
  const observed = new Set(entries.map((e) => e.metric));
  const lapsed = new Set(statuses.filter((s) => KEEPING.has(s.status)).map((s) => s.id));
  return Object.entries(prior?.metrics ?? {}).filter(([name, p]) => {
    const vouched = p?.kind === 'label' || Object.hasOwn(flips, name);
    return !observed.has(name) && vouched && lapsed.has(p?.source) && isFresh(p?.as_of, p?.stale_after_days, date);
  });
}

// The skipped sources that leave no entry in the numbers file: none kept from before, and none fresh from this run.
export function emptiedSources({ date, statuses, entries, flips }, prior) {
  const present = new Set(keptEntries({ date, statuses, entries, flips }, prior).map(([, p]) => p.source));
  for (const e of entries) if (isFresh(e.as_of, e.stale_after_days, date)) present.add(e.source);
  return statuses.filter((s) => s.status === 'skipped' && !present.has(s.id));
}

export function buildNumbers({ date, config, statuses, entries, flips }, prior) {
  const metrics = {};
  for (const e of entries) if (isFresh(e.as_of, e.stale_after_days, date)) metrics[e.metric] = shape(e);
  for (const [name, p] of keptEntries({ date, statuses, entries, flips }, prior)) metrics[name] = shape(p);
  // The preset of the run decides, for a kept entry too, what the bar leaves out and the order of the file.
  const view = arrange(config);
  for (const [name, m] of Object.entries(metrics)) if (view.hidden(name, m.source)) m.hidden = true;
  return {
    version: NUMBERS_VERSION,
    generated: date,
    footfall_config: config.version,
    sources: Object.fromEntries(statuses.map((s) => [s.id, { status: s.status, ...(s.code && { code: s.code }) }])),
    metrics: Object.fromEntries(Object.entries(metrics).sort(view.compare)),
  };
}
