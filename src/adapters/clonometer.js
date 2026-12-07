// Built-in adapter: reads the Clonometer ledger (last7, total, window uniques). It never writes.

import { observe } from '../core/observation.js';

export default {
  id: 'clonometer',
  api_version: '1.0',
  metrics: { 'clonometer.clones_7d': 'count', 'clonometer.clones_total': 'count', 'clonometer.unique_cloners': 'count' },
  needs: { hosts: ['raw.githubusercontent.com'], files: [], secrets: [] },
  async collect(ctx) {
    const l = await ctx.ledger.read();
    const at = { as_of: l.updated, scope: 'clones, all visitors' };
    return {
      status: 'ok',
      observations: [
        observe('clonometer.clones_7d', l.last7, 'count', ctx, at),
        observe('clonometer.clones_total', l.total, 'count', ctx, at),
        observe('clonometer.unique_cloners', l.uniques, 'count', ctx, at),
      ],
    };
  },
};
