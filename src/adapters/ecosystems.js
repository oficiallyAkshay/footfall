// Built-in adapter: package numbers for every ecosystem from ecosyste.ms (one adapter, no per-registry adapters).
// Config: { registry: "npmjs.org", package: "name" }. Downloads cover the period ecosyste.ms reports for the registry.
// With `repository` (the source a preset adds) only a package of that repository counts, and one not there yet is NOT_FOUND.

import { AdapterError } from '../core/contract.js';
import { observe } from '../core/observation.js';

// True when a package's repository address is the GitHub repository owner/name; letter case is ignored, as GitHub does.
// The host is anchored at the start, so a look-alike host or a path that holds "github.com" does not pass.
const ADDRESS = /^(?:git\+)?(?:(?:https?|git):\/\/|ssh:\/\/git@|git@)(?:www\.)?github\.com[/:]([^/?#]+\/[^/?#]+)/i;

function samePlace(url, repository) {
  const found = ADDRESS.exec(url ?? '')?.[1];
  return found?.toLowerCase().replace(/\.git$/, '') === repository.toLowerCase();
}

export default {
  id: 'ecosystems',
  api_version: '1.0',
  metrics: { 'package.downloads': 'count', 'package.dependent_repos': 'count', 'package.dependent_packages': 'count', 'package.latest_version': 'label' },
  facts: { 'package.downloads': { label: 'Downloads' }, 'package.dependent_repos': { label: 'Dependent repositories' }, 'package.dependent_packages': { label: 'Dependent packages' }, 'package.latest_version': { label: 'Latest version' } },
  needs: { hosts: ['packages.ecosyste.ms'], files: [], secrets: [] },
  async collect(ctx) {
    const { registry, package: name, repository } = ctx.config;
    // One adapter reads package numbers from the ecosyste.ms host.
    const p = await ctx.http.getJson(`https://packages.ecosyste.ms/api/v1/registries/${encodeURIComponent(registry)}/packages/${encodeURIComponent(name)}`);
    const counts = { 'package.downloads': p.downloads, 'package.dependent_repos': p.dependent_repos_count, 'package.dependent_packages': p.dependent_packages_count };
    if (repository && !samePlace(p.repository_url, repository)) throw new AdapterError('NOT_FOUND', `package ${name} does not name ${repository}`);
    if (!Object.values(counts).every(Number.isFinite)) throw new AdapterError(repository ? 'NOT_FOUND' : 'BAD_RESPONSE', 'package numbers are not numeric');
    const scope = `${registry} package ${name}`;
    const observations = Object.entries(counts).map(([m, v]) => observe(m, v, 'count', ctx, { scope, bound: m === 'package.downloads' ? 'lower' : 'exact' }));
    if (typeof p.latest_release_number === 'string' && p.latest_release_number) observations.push(observe('package.latest_version', p.latest_release_number, 'label', ctx, { scope }));
    return { status: 'ok', observations };
  },
};
