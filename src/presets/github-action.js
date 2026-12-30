// The github-action preset: its metrics in display order, and the rule that detects it. src/contract/adapter.md states both.
// `detect` reads the checked-out files only and returns the plain-words reason when the repository has this shape, else a falsy value.

export const rank = 1;
export const groups = [
  { source: 'code-search', metrics: ['github.references'] },
  { source: 'github', metrics: ['github.stars', 'github.forks', 'github.watchers', 'github.contributors', 'github.clones', 'github.page_views', 'github.unique_visitors'] },
  { source: 'clonometer', metrics: ['clonometer.unique_cloners'] },
  { source: 'releases', metrics: ['github.releases', 'github.release_downloads'] },
  { source: 'json', metrics: [] },
];
export const detect = ({ first }) => first(['action.yml', 'action.yaml']);
