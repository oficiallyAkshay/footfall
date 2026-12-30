// The observation an adapter returns, and its check. An adapter that returns anything else fails its source.

import { AdapterError, KINDS, METRIC_NAME, isPastDate, today as todayText } from './contract.js';

// declared: { metricName: kind } from the adapter. seen: a Set of metric names already taken by earlier sources.
export function checkObservations(list, declared, seen, today = todayText()) {
  if (!Array.isArray(list)) throw new AdapterError('BAD_OBSERVATION', 'observations are not a list');
  const names = [];
  for (const o of list) {
    if (!KINDS.includes(o?.kind)) throw new AdapterError('BAD_KIND', `observation has kind ${o?.kind}`);
    if (declared[o.metric] !== o.kind) throw new AdapterError('BAD_OBSERVATION', `metric ${o.metric} is not declared with kind ${o.kind}`);
    if (seen.has(o.metric) || names.includes(o.metric)) throw new AdapterError('BAD_OBSERVATION', `metric ${o.metric} comes from two sources`);
    names.push(o.metric);
    const valueOk = o.kind === 'count' ? Number.isFinite(o.value) && o.value >= 0 : typeof o.value === 'string' && o.value !== '';
    const ok = valueOk && METRIC_NAME.test(o.metric) && isPastDate(o.as_of, today) && ['exact', 'lower'].includes(o.bound) && typeof o.scope === 'string' && typeof o.owner_excluded === 'boolean';
    if (!ok) throw new AdapterError('BAD_OBSERVATION', `observation for ${o.metric} is malformed`);
  }
  for (const n of names) seen.add(n);
  return list;
}

export const observe = (metric, value, kind, ctx, extra = {}) => ({
  metric, value, kind, as_of: ctx.today, bound: 'exact', scope: 'repository', owner_excluded: false, ...extra,
});
