// Built-in adapter: the JSON address. Config only: url or file, path to the value, metric name, kind, threshold.
// This is also how a custom metric from someone's own JSON joins the numbers file (R10).

import { AdapterError } from '../core/contract.js';
import { observe } from '../core/observation.js';

const at = (doc, path) => path.split('.').reduce((v, k) => v?.[k], doc);

export default {
  id: 'json',
  api_version: '1.0',
  metrics: (slice) => ({ [slice.metric]: slice.kind }),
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
