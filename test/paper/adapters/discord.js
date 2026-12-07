// Paper adapter: a Discord member count (poll with a secret). Config: { invite }.
// Version 1 carries the bearer token only, so the secret travels as one; Discord's `Bot` scheme is listed as unsupported in adapter.md.
export default {
  api_version: '1.0',
  metrics: { 'discord.members': 'count' },
  needs: { hosts: ['discord.com'], files: [], secrets: [{ name: 'bot', host: 'discord.com', required: true }] },
  async collect(ctx) {
    const doc = await ctx.http.getJson(`https://discord.com/api/v10/invites/${ctx.config.invite}?with_counts=true`, { secret: 'bot' });
    return { status: 'ok', observations: [{ metric: 'discord.members', value: doc.approximate_member_count, kind: 'count', as_of: ctx.today, bound: 'lower', scope: 'server members', owner_excluded: false }] };
  },
};
