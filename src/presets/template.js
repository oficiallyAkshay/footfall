// The template preset: its metrics in display order, and the rule that detects it. src/contract/adapter.md states both.
// `detect` reads the checked-out files only and returns the plain-words reason when the repository has this shape, else a falsy value.

export const rank = 2;
export const groups = [
  { source: 'github', metrics: ['github.stars', 'github.forks', 'github.watchers', 'github.contributors', 'github.clones', 'github.page_views', 'github.unique_visitors'] },
  { source: 'clonometer', metrics: ['clonometer.unique_cloners'] },
  { source: 'code-search', metrics: ['github.references'] },
  { source: 'releases', metrics: ['github.releases', 'github.release_downloads'] },
  { source: 'json', metrics: [] },
];
export const detect = ({ first }) => first(['cookiecutter.json', 'copier.yml', 'copier.yaml']);
