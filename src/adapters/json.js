// Built-in adapter: the JSON address. Config only: url or file, path to the value, metric name, kind, threshold.
// This is also how a custom metric from someone's own JSON joins the numbers file (R10).

import { AdapterError, KINDS, METRIC_NAME, isWholeNumber } from '../core/contract.js';
import { observe } from '../core/observation.js';

const at = (doc, path) => path.split('.').reduce((v, k) => v?.[k], doc);

export default {
  id: 'json',
  api_version: '1.0',
  hideable: false, // the metric is the maker's own, so no shape hides it
  metrics: (slice) => ({ [slice.metric]: slice.kind }),
  // The source's own label and threshold; a label or a threshold of the config key `metrics.<name>` wins.
  facts: (slice) => ({ [slice.metric]: { ...(slice.label !== undefined && { label: slice.label }), ...(slice.show_at !== undefined && { show_at: slice.show_at }) } }),
  // The config check: a message when the source is not usable.
  check(source) {
    const c = source.config ?? {};
    if (!METRIC_NAME.test(c.metric ?? '') || !KINDS.includes(c.kind) || typeof c.path !== 'string' || !(Boolean(c.url) !== Boolean(c.file))) return 'json needs metric, kind, path and one of url or file';
    if (c.label !== undefined && !(typeof c.label === 'string' && c.label)) return 'label must be a non-empty string';
    if (c.show_at !== undefined && !isWholeNumber(c.show_at)) return 'show_at must be a whole number of 1 or more';
    return undefined;
  },
  needs: { hosts: (slice) => (slice.url ? [new URL(slice.url).hostname] : []), files: [], secrets: [] },
  async collect(ctx) {
    const { url, file, path, metric, kind, scope } = ctx.config;
    const doc = url ? await ctx.http.getJson(url) : await ctx.files.readJson(file);
    const value = at(doc, path);
    const usable = kind === 'count' ? typeof value === 'number' : typeof value === 'string' && value !== '';
    if (!usable) throw new AdapterError('BAD_RESPONSE', `no ${kind} value at ${path}`);
    return { status: 'ok', observations: [observe(metric, value, kind, ctx, { scope: scope ?? 'json address' })] };
  },
};
