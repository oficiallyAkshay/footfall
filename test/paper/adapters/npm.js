// Paper adapter: npm downloads (poll). Config: { package }.
const obs = (ctx, value) => ({ metric: 'npm.downloads', value, kind: 'count', as_of: ctx.today, bound: 'exact', scope: 'last 30 days', owner_excluded: false });

export default {
  api_version: '1.0',
  metrics: { 'npm.downloads': 'count' },
  needs: { hosts: ['api.npmjs.org'], files: [], secrets: [] },
  async collect(ctx) {
    const doc = await ctx.http.getJson(`https://api.npmjs.org/downloads/point/last-month/${ctx.config.package}`);
    return { status: 'ok', observations: [obs(ctx, doc.downloads)] };
  },
};
