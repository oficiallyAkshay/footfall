// The cli preset: its metrics in display order, and the rule that detects it. src/contract/adapter.md states both.
// `detect` reads the checked-out files only and returns the plain-words reason when the repository has this shape, else a falsy value.

export const rank = 3;
export const groups = [
  { source: 'registry', metrics: ['package.downloads'] },
  { source: 'releases', metrics: ['github.releases', 'github.release_downloads'] },
  { source: 'github', metrics: ['github.stars', 'github.forks', 'github.watchers', 'github.contributors', 'github.clones', 'github.page_views', 'github.unique_visitors'] },
  { source: 'clonometer', metrics: ['clonometer.unique_cloners'] },
  { source: 'code-search', metrics: ['github.references'] },
  { source: 'json', metrics: [] },
];
export const detect = ({ manifest }) => manifest?.cli && manifest.file;
