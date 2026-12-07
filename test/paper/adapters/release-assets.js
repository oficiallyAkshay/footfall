// Paper adapter: release asset downloads (a paginated list reduced to one count). Config: { repository }.
export default {
  api_version: '1.0',
  metrics: { 'release_assets.downloads': 'count' },
  needs: { hosts: ['api.github.com'], files: [], secrets: [] },
  async collect(ctx) {
    let total = 0;
    for (let page = 1; ; page++) {
      const list = await ctx.http.getJson(`https://api.github.com/repos/${ctx.config.repository}/releases?page=${page}`);
      if (list.length === 0) break;
      total += list.flatMap((r) => r.assets).reduce((sum, a) => sum + a.download_count, 0);
    }
    return { status: 'ok', observations: [{ metric: 'release_assets.downloads', value: total, kind: 'count', as_of: ctx.today, bound: 'exact', scope: 'all release assets', owner_excluded: false }] };
  },
};
