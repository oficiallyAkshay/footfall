// Paper adapter: a licence label (label only; no threshold). Config: { file }.
export default {
  api_version: '1.0',
  metrics: { 'licence.name': 'label' },
  needs: { hosts: [], files: ['licence file'], secrets: [] },
  async collect(ctx) {
    const first = (await ctx.files.readText(ctx.config.file)).split('\n')[0].trim();
    return { status: 'ok', observations: [{ metric: 'licence.name', value: first, kind: 'label', as_of: ctx.today, bound: 'exact', scope: 'licence file', owner_excluded: false }] };
  },
};
