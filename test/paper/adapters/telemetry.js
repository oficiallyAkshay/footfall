// Paper adapter: a telemetry inbox, a file another job writes (the push shape). The adapter sets the date. Config: { file }.
const obs = (ctx, metric, value) => ({ metric, value, kind: 'count', as_of: ctx.today, bound: 'exact', scope: 'telemetry inbox', owner_excluded: false });

export default {
  api_version: '1.0',
  metrics: { 'telemetry.installs': 'count', 'telemetry.runs': 'count' },
  needs: { hosts: [], files: ['telemetry inbox'], secrets: [] },
  async collect(ctx) {
    const doc = await ctx.files.readJson(ctx.config.file);
    return { status: 'ok', observations: [obs(ctx, 'telemetry.installs', doc.events.install), obs(ctx, 'telemetry.runs', doc.events.run)] };
  },
};
