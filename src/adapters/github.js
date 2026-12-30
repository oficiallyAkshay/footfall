// Built-in adapter: GitHub. Stars, forks, watchers, contributors, version, licence, last commit, release count,
// release asset downloads (one count), outside references from code search, and traffic when a token is given.
// Owner accounts are left out of references, forks and contributors. Traffic counts include the owner's own visits.

import { AdapterError, ERRORS, isHard } from '../core/contract.js';
import { observe } from '../core/observation.js';
import { retryOnce } from '../core/retry.js';

// Host allowed by the ticket: the GitHub adapter reads stars, forks, watchers and the rest from the GitHub API.
const API = 'https://api.github.com';
const PAGE_LIMIT = 10;
const SEARCH_PAUSE_MS = 65000;

// The token goes on every call when one is set: anonymous calls share 60 an hour with every job on the runner's address.
const auth = (ctx) => (ctx.secrets.token ? { secret: 'token' } : undefined);

async function pages(ctx, path) {
  const opts = auth(ctx);
  const all = [];
  for (let page = 1; page <= PAGE_LIMIT; page++) {
    const batch = await ctx.http.getJson(`${API}${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`, opts);
    all.push(...batch);
    if (batch.length < 100) return { items: all, complete: true };
  }
  return { items: all, complete: false };
}

async function repository(ctx) {
  const r = await ctx.http.getJson(`${API}/repos/${ctx.repository}`, auth(ctx));
  const out = [
    observe('github.stars', r.stargazers_count, 'count', ctx),
    observe('github.watchers', r.subscribers_count, 'count', ctx),
  ];
  if (r.license?.spdx_id) out.push(observe('github.licence', r.license.spdx_id, 'label', ctx));
  return { out, forksCount: r.forks_count };
}

// The last commit comes from the default branch: pushed_at moves on a push to any branch, the store branch included.
async function lastCommit(ctx) {
  let list;
  try {
    list = await ctx.http.getJson(`${API}/repos/${ctx.repository}/commits?per_page=1`, auth(ctx));
  } catch (e) {
    // GitHub answers 409 for a repository with no commits; that loses the last commit only.
    if (e.code === 'BAD_RESPONSE' && /status 409 /.test(e.message)) throw new AdapterError('NOT_FOUND', 'the repository has no commits');
    throw e;
  }
  if (Array.isArray(list) && list.length === 0) throw new AdapterError('NOT_FOUND', 'the default branch has no commits');
  const date = list?.[0]?.commit?.committer?.date;
  if (typeof date !== 'string') throw new AdapterError('BAD_RESPONSE', 'the last commit carries no date');
  return { out: [observe('github.last_commit', date.slice(0, 10), 'label', ctx)] };
}

async function releases(ctx) {
  const { items, complete } = await pages(ctx, `/repos/${ctx.repository}/releases`);
  const published = items.filter((x) => !x.draft);
  const bound = complete ? 'exact' : 'lower';
  const downloads = published.flatMap((x) => x.assets ?? []).reduce((sum, a) => sum + a.download_count, 0);
  const out = [observe('github.releases', published.length, 'count', ctx, { bound })];
  // Release downloads turn on when a release carries files.
  if (published.some((x) => x.assets?.length)) out.push(observe('github.release_downloads', downloads, 'count', ctx, { bound, scope: 'release assets, all releases' }));
  const latest = published.find((x) => !x.prerelease);
  if (latest) out.push(observe('github.version', latest.tag_name, 'label', ctx));
  return { out };
}

async function forks(ctx, forksCount) {
  const { items } = await pages(ctx, `/repos/${ctx.repository}/forks`);
  const own = items.filter((f) => ctx.isOwner(f.owner.login)).length;
  return { out: [observe('github.forks', forksCount - own, 'count', ctx, { owner_excluded: true, scope: 'forks by other accounts' })] };
}

async function contributors(ctx) {
  let page;
  try {
    page = await pages(ctx, `/repos/${ctx.repository}/contributors`);
  } catch (e) {
    // GitHub answers 204 or an empty body when it has no contributor list to give; that loses this number only, so it is soft.
    if (e.code === 'BAD_RESPONSE' && /status 204 |unreadable body/.test(e.message)) throw new AdapterError('NOT_FOUND', 'empty contributors answer');
    throw e;
  }
  const { items, complete } = page;
  const others = items.filter((c) => c.type !== 'Bot' && !ctx.isOwner(c.login)).length;
  return { out: [observe('github.contributors', others, 'count', ctx, { owner_excluded: true, bound: complete ? 'exact' : 'lower', scope: 'contributors other than the owner and bots' })] };
}

// Code search answers 429 when called twice in quick succession: pause 65 seconds and retry once.
async function references(ctx) {
  const q = encodeURIComponent(`"${ctx.repository}" path:.github/workflows`);
  const url = `${API}/search/code?q=${q}&per_page=100`;
  const opts = auth(ctx);
  let res;
  try {
    res = await retryOnce(() => ctx.http.getJson(url, opts), { sleep: ctx.sleep, delayFor: ({ error }) => (error?.code === 'RATE_LIMITED' ? SEARCH_PAUSE_MS : null) });
  } catch (e) {
    // GitHub refuses code search without a token (401 or 403); that loses the references number only, so it is soft.
    if (!opts && e.code === 'BAD_RESPONSE' && /status 40[13] /.test(e.message)) throw new AdapterError('NOT_FOUND', 'code search needs a token');
    throw e;
  }
  const outside = new Set(res.items.filter((i) => !ctx.isOwner(i.repository.owner.login)).map((i) => i.repository.full_name));
  return { out: [observe('github.references', outside.size, 'count', ctx, { bound: 'lower', owner_excluded: true, scope: 'repositories of other accounts that name this one in workflow files' })] };
}

async function traffic(ctx) {
  const opts = { secret: 'token' };
  const [clones, views] = await Promise.all([ctx.http.getJson(`${API}/repos/${ctx.repository}/traffic/clones`, opts), ctx.http.getJson(`${API}/repos/${ctx.repository}/traffic/views`, opts)]);
  const scope = '14 days, owner visits included';
  const nums = [clones.count, views.count, views.uniques];
  if (!nums.every(Number.isFinite)) throw new AdapterError('BAD_RESPONSE', 'traffic numbers are not numeric');
  return { out: [observe('github.clones', clones.count, 'count', ctx, { scope }), observe('github.page_views', views.count, 'count', ctx, { scope }), observe('github.unique_visitors', views.uniques, 'count', ctx, { scope })] };
}

export default {
  id: 'github',
  api_version: '1.0',
  metrics: {
    'github.stars': 'count', 'github.forks': 'count', 'github.watchers': 'count', 'github.contributors': 'count', 'github.clones': 'count',
    'github.page_views': 'count', 'github.unique_visitors': 'count', 'github.releases': 'count', 'github.release_downloads': 'count', 'github.references': 'count',
    'github.version': 'label', 'github.licence': 'label', 'github.last_commit': 'label',
  },
  // The plain label of each metric and, where a count has one, its default threshold; the config key `metrics.<name>` overrides each.
  facts: {
    'github.stars': { label: 'Stars', show_at: 50 }, 'github.forks': { label: 'Forks' }, 'github.watchers': { label: 'Watchers', show_at: 10 },
    'github.contributors': { label: 'Contributors', show_at: 5 }, 'github.releases': { label: 'Releases' }, 'github.release_downloads': { label: 'Release downloads' },
    'github.references': { label: 'Referenced by', show_at: 10 }, 'github.clones': { label: 'Clones, 14 days' }, 'github.page_views': { label: 'Page views, 14 days', show_at: 50 },
    'github.unique_visitors': { label: 'Unique visitors, 14 days' }, 'github.version': { label: 'Version' }, 'github.licence': { label: 'Licence' }, 'github.last_commit': { label: 'Last commit' },
  },
  needs: { hosts: ['api.github.com'], files: [], secrets: [{ name: 'token', host: 'api.github.com', required: false }] },
  async collect(ctx) {
    const observations = [];
    const notes = [];
    // A group that fails softly (rate limit, timeout, not found) makes the source partial; a hard failure ends it.
    const group = async (fn) => {
      try {
        const r = await fn();
        observations.push(...r.out);
        return r;
      } catch (e) {
        if (!ERRORS[e.code] || isHard(e.code)) throw e;
        notes.push(e.code);
        return undefined;
      }
    };
    const repo = await group(() => repository(ctx));
    if (repo) await group(() => forks(ctx, repo.forksCount));
    await group(() => lastCommit(ctx));
    await group(() => releases(ctx));
    await group(() => contributors(ctx));
    await group(() => references(ctx));
    if (ctx.secrets.token) await group(() => traffic(ctx));
    if (observations.length === 0) throw new AdapterError(notes[0] ?? 'BAD_RESPONSE');
    return { status: notes.length ? 'partial' : 'ok', code: notes[0], observations };
  },
};
