// Presets: the shape of the repository picks which metrics the bar shows and in what order.
// Every test goes through `run`, the loader and `render`; each fixture repository is built in a temporary folder.
import { suite, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { run } from '../../src/action.js';
import { loadConfig as load } from '../../src/core/loader.js';
import { ADAPTERS } from '../../src/adapters/index.js';
import { SHAPES, arrange, detect, loadPresets } from '../../src/presets/index.js';
const loadConfig = (raw) => load(raw, { shapes: SHAPES, adapters: ADAPTERS });
import { render } from '../../src/widget/render.js';
import { footer } from '../../src/widget/footer.js';
import { createStubWriter } from '../stubs/writer.js';
import { createFetch } from '../stubs/fetch.js';
import { makeStore } from '../stubs/store.js';

const NUMBERS = 'footfall.numbers.json';
const STATE = 'footfall.state.json';

const repo = (files = {}) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'footfall-shape-'));
  add(root, files);
  return root;
};
function add(root, files) {
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), typeof text === 'string' ? text : JSON.stringify(text));
  }
}

const FIXTURES = {
  library: { 'package.json': { name: 'tool' } },
  cli: { 'pyproject.toml': '[project]\nname = "tool"\n\n[project.scripts]\ntool = "tool:main"\n' },
  skill: { 'skills/tool/SKILL.md': '# tool\n' },
  'github-action': { 'action.yml': 'name: tool\n', 'package.json': { name: 'tool', private: true } },
  'prompt-pack': { 'prompts/review.md': 'Review this.\n' },
  template: { 'copier.yml': 'name: tool\n', 'package.json': { name: 'tool' } },
};

// A GitHub and ecosyste.ms that answer from `world`; `world.package` undefined means the package is not on its registry.
const fake = (world = {}) => createFetch((u) => {
  if (u.hostname === 'packages.ecosyste.ms') return world.package ? { body: world.package } : undefined;
  if (u.pathname === '/repos/o/r') return { body: { stargazers_count: world.stars ?? 3, subscribers_count: world.watchers ?? 1, forks_count: 0, pushed_at: '2026-11-01T00:00:00Z' } };
  if (u.pathname === '/repos/o/r/releases') return { body: world.releases ?? [] };
  if (u.pathname === '/repos/o/r/commits') return { body: [{ commit: { committer: { date: '2026-11-01T00:00:00Z' } } }] };
  if (u.pathname === '/search/code') return { body: { items: [] } };
  return { body: [] };
});
const PACKAGE = { downloads: 5000, dependent_repos_count: 2, dependent_packages_count: 1, latest_release_number: '1.0.0', repository_url: 'https://github.com/O/R.git' };
const GH = { id: 'gh', adapter: 'github' };
const config = (over = {}) => ({ version: '1.1', repository: 'o/r', sources: [GH], ...over });
const go = (root, over = {}) => run({ config: config(over.config), root, writer: over.writer ?? createStubWriter(), fetch: over.fetch ?? fake(over.world), today: over.today ?? '2026-11-02', sleep: async () => {} });
const shapeLine = (r) => r.log.find((l) => l.startsWith('shape '))?.split(' ')[1];
const numbers = (store) => JSON.parse(store.read('footfall', NUMBERS));
const shown = (store) => Object.entries(numbers(store).metrics).filter(([, m]) => !m.hidden).map(([name]) => name);

// Every test has its own temporary store, so they run side by side.
suite('presets', { concurrency: true }, () => {
  test('shape detected for six fixture repositories', async () => {
    for (const [shape, files] of Object.entries(FIXTURES)) assert.equal(shapeLine(await go(repo(files))), shape, shape);
  });

  test('shape detection: a bin entry, a root SKILL.md, a Cargo binary and a private manifest', async () => {
    const cases = [
      ['cli', { 'package.json': { name: 'tool', bin: { tool: 'cli.js' } } }],
      ['cli', { 'package.json': { private: true, name: 'tool', bin: 'cli.js' } }],
      ['cli', { 'Cargo.toml': '[package]\nname = "tool"\n', 'src/main.rs': 'fn main() {}\n' }],
      ['cli', { 'pyproject.toml': '[tool.poetry]\nname = "tool"\n[tool.poetry.scripts]\n"tool" = "tool:main"\n' }],
      ['library', { 'Cargo.toml': '[package]\nname = "tool" # the crate\n' }],
      ['skill', { 'SKILL.md': '# tool\n', 'package.json': { private: true, name: 'tool' } }],
      ['custom', {}],
      ['custom', { 'package.json': 'not json', 'pyproject.toml': '[tool.ruff]\nline-length = 100\n' }],
      ['custom', { 'Cargo.toml': '[package]\nname = "tool"\npublish = false\n' }],
      ['custom', { 'SKILL.md': '# tool\n', 'prompts/a.md': 'a\n' }],
    ];
    for (const [shape, files] of cases) assert.equal(shapeLine(await go(repo(files))), shape, JSON.stringify(files));
    const tie = await go(repo({ 'SKILL.md': '# tool\n', 'prompts/a.md': 'a\n' }));
    assert.equal(tie.log.find((l) => l.startsWith('shape ')), 'shape custom (both a skill file and a prompts folder)');
    assert.equal(tie.exit, 0);
  });

  test('a manifest with Windows line endings or a byte-order mark is read', async () => {
    const cases = [
      ['library', { 'Cargo.toml': '[package]\r\nname = "tool"\r\n' }],
      ['cli', { 'pyproject.toml': '﻿[project]\r\nname = "tool"\r\n\r\n[project.scripts]\r\ntool = "tool:main"\r\n' }],
      ['library', { 'package.json': '﻿{ "name": "tool" }' }],
    ];
    for (const [shape, files] of cases) assert.equal(shapeLine(await go(repo(files))), shape, JSON.stringify(files));
  });

  test('override wins', async () => {
    const r = await go(repo(FIXTURES['github-action']), { config: { shape: 'skill' } });
    assert.equal(r.log.find((l) => l.startsWith('shape ')), 'shape skill (set in the config)');
    for (const bad of [{ shape: 'website' }, { shape: null }, { order: 'github.stars' }, { order: ['github.stars', 'github.stars'] }, { order: [5] }]) {
      assert.throws(() => loadConfig(config(bad)), { code: 'CONFIG_INVALID' }, JSON.stringify(bad));
    }
  });

  test('a branch name that is not a non-empty string is invalid input, so no list slips past the branch guards', () => {
    for (const over of [{ store_branch: ['main'] }, { store_branch: ['badges'] }, { clonometer_branch: ['footfall'] }, { store_branch: 5 }, { store_branch: '' }, { clonometer_branch: '' }]) {
      assert.throws(() => loadConfig(config(over)), { code: 'CONFIG_INVALID' }, JSON.stringify(over));
    }
  });

  test('a metrics entry that is not an object is invalid input, not a crash', async () => {
    const json = { id: 'j', adapter: 'json', config: { file: 'n.json', path: 'n', metric: 'custom.n', kind: 'count', show_at: 100 } };
    for (const metrics of [{ 'github.stars': null }, { 'github.stars': 5 }, { 'custom.n': 5 }, { 'custom.n': 'abc' }, { 'custom.n': null }, 5, [], null]) {
      const r = await go(repo(), { config: { metrics, sources: [GH, json] } });
      assert.deepEqual([r.exit, r.code], [2, 'CONFIG_INVALID'], JSON.stringify(metrics));
    }
    assert.deepEqual(loadConfig(config({ sources: [json], metrics: { 'custom.n': { label: 'L' } } })).metrics['custom.n'], { label: 'L' });
  });

  test('a label that is not a non-empty string is invalid input, and every GitHub address form of the repository counts', async () => {
    const json = (label) => ({ id: 'j', adapter: 'json', config: { file: 'n.json', path: 'n', metric: 'custom.n', kind: 'count', label } });
    for (const over of [{ metrics: { 'github.stars': { label: 5 } } }, { metrics: { 'github.stars': { label: '' } } }, { sources: [json(5)] }, { sources: [json('')] }]) {
      assert.throws(() => loadConfig(config(over)), { code: 'CONFIG_INVALID' }, JSON.stringify(over));
    }
    for (const repository_url of ['git+https://github.com/o/r.git', 'git@github.com:o/r.git', 'ssh://git@github.com/o/r', 'https://www.github.com/o/r/tree/main/pkg', 'git://github.com/o/r']) {
      const r = await go(repo(FIXTURES.library), { world: { package: { ...PACKAGE, repository_url } } });
      assert.equal(r.statuses[1].status, 'ok', repository_url);
    }
    assert.equal(shapeLine(await go(repo({ 'package.json': { name: 'tool', bin: {} } }))), 'library', 'an empty bin entry declares no command');
  });

  test('a kept entry follows the shape of the run that keeps it', async () => {
    const store = makeStore();
    const world = { stars: 70 };
    await go(repo(), { writer: store.writer, world, config: { shape: 'skill' } });
    const ledger = { id: 'c', adapter: 'clonometer' };
    const fetch = (up) => {
      const base = fake(world);
      return createFetch(async (u, init) => {
        if (u.pathname.endsWith('clones.json')) return up ? { body: { schema: 1, last7: 1, total: 900, window: { uniques: 1 }, updated: '2026-11-02' } } : undefined;
        return { raw: await (await base(u, init)).text() };
      });
    };
    const over = (shape, up, today) => ({ writer: store.writer, today, fetch: fetch(up), config: { shape, sources: [GH, ledger] } });
    await go(repo(), over('custom', true, '2026-11-02'));
    assert.equal(numbers(store).metrics['clonometer.clones_total'].hidden, undefined);
    await go(repo(), over('skill', false, '2026-11-03'));
    assert.deepEqual([numbers(store).metrics['clonometer.clones_total'].hidden, numbers(store).metrics['clonometer.clones_total'].as_of], [true, '2026-11-02']);
  });

  test('registry metrics absent for a skill', async () => {
    const fetch = fake({ package: PACKAGE });
    const found = makeStore();
    await go(repo(FIXTURES.skill), { writer: found.writer, fetch });
    assert.equal(fetch.calls.filter((c) => c.url.includes('ecosyste.ms')).length, 0);
    assert.equal(Object.keys(numbers(found).metrics).some((m) => m.startsWith('package.')), false);
    const named = makeStore();
    await go(repo(FIXTURES.skill), { writer: named.writer, fetch, config: { sources: [GH, { id: 'pkg', adapter: 'ecosystems', config: { registry: 'npmjs.org', package: 'tool' } }] } });
    assert.equal(shown(named).some((m) => m.startsWith('package.')), false);
  });

  test('a package added later turns the registry metrics on', async () => {
    const root = repo();
    const store = makeStore();
    const world = {};
    await go(root, { writer: store.writer, world });
    assert.equal(numbers(store).sources['footfall-package'], undefined);
    add(root, { 'package.json': { name: '@o/tool' } });
    const unpublished = await go(root, { writer: store.writer, world, today: '2026-12-02' });
    assert.equal(unpublished.exit, 0);
    assert.deepEqual(numbers(store).sources['footfall-package'], { status: 'skipped', code: 'NOT_FOUND' });
    const fetch = fake({ package: PACKAGE });
    const published = await go(root, { writer: store.writer, fetch, today: '2026-12-03' });
    assert.equal(published.exit, 0);
    assert.ok(fetch.calls.some((c) => c.url === 'https://packages.ecosyste.ms/api/v1/registries/npmjs.org/packages/%40o%2Ftool'));
    assert.ok(shown(store).includes('package.downloads'));
    assert.equal(shown(store).includes('package.dependent_repos'), false, 'the preset lists one package metric');
  });

  test('an added registry source never shows a package of another repository, and numbers not there yet stay green', async () => {
    for (const body of [{ ...PACKAGE, repository_url: 'https://github.com/other/r' }, { ...PACKAGE, repository_url: 'https://github.com/o/r-two' }, { ...PACKAGE, repository_url: null }, { ...PACKAGE, downloads: null }, { ...PACKAGE, repository_url: 'https://notgithub.com/o/r' }, { ...PACKAGE, repository_url: 'https://example.com/github.com/o/r' }]) {
      const r = await go(repo(FIXTURES.library), { world: { package: body } });
      assert.deepEqual([r.exit, r.statuses[1].status, r.statuses[1].code], [0, 'skipped', 'NOT_FOUND'], JSON.stringify(body));
    }
  });

  test('no registry source is added beside one the config has', async () => {
    const named = { id: 'footfall-package', adapter: 'json', config: { file: 'n.json', path: 'n', metric: 'custom.n', kind: 'count' } };
    const eco = { id: 'pkg', adapter: 'ecosystems', config: { registry: 'pypi.org', package: 'x' } };
    const own = { id: 'own', adapter: './own.js' };
    const files = { ...FIXTURES.library, 'n.json': { n: 1 }, 'own.js': "export default { api_version: '1.0', metrics: { 'package.downloads': 'count' }, async collect(ctx) { return { status: 'ok', observations: [{ metric: 'package.downloads', value: 20, kind: 'count', as_of: ctx.today, bound: 'exact', scope: 's', owner_excluded: false }] }; } };\n" };
    for (const [source, ids] of [[named, ['gh', 'footfall-package']], [eco, ['gh', 'pkg']], [own, ['gh', 'own']]]) {
      const r = await go(repo(files), { config: { sources: [GH, source] }, world: { package: PACKAGE } });
      assert.deepEqual(r.statuses.map((s) => s.id), ids, source.id);
      assert.equal(r.exit, 0, source.id);
    }
  });

  test('release downloads turn on when releases carry files', async () => {
    const names = (r) => r.entries.map((e) => e.metric);
    const release = (assets) => ({ draft: false, prerelease: false, tag_name: 'v1', assets });
    assert.equal(names(await go(repo(), { world: { releases: [release([])] } })).includes('github.release_downloads'), false);
    assert.ok(names(await go(repo(), { world: { releases: [release([{ download_count: 0 }])] } })).includes('github.release_downloads'));
  });

  test('a crossed threshold flips and reorders', async () => {
    const root = repo(FIXTURES.skill);
    const store = makeStore();
    await go(root, { writer: store.writer, today: '2026-11-01' });
    assert.deepEqual(shown(store).slice(0, 2), ['github.stars', 'github.forks'], 'all floors: the preset order');
    const world = { watchers: 5000 };
    await go(root, { writer: store.writer, world, today: '2026-11-02' });
    assert.equal(numbers(store).metrics['github.watchers'].display, '< 10', 'the first run over the threshold only pends');
    await go(root, { writer: store.writer, world, today: '2026-11-03' });
    assert.equal(numbers(store).metrics['github.watchers'].display, '5000');
    assert.deepEqual(shown(store).slice(0, 3), ['github.watchers', 'github.stars', 'github.forks']);
  });

  test('the config order comes first, real numbers still ahead of floors', async () => {
    const store = makeStore();
    await go(repo(FIXTURES.skill), { writer: store.writer, world: { stars: 70, watchers: 20 }, config: { shape: 'skill', order: ['github.contributors', 'github.watchers', 'github.version'] } });
    assert.deepEqual(shown(store).slice(0, 4), ['github.watchers', 'github.stars', 'github.contributors', 'github.forks']);
    assert.equal(shown(store).includes('github.version'), false, 'order never adds a metric');
  });

  test('a JSON source ranks where the preset puts the json group, in config order', async () => {
    const json = (id, metric) => ({ id, adapter: 'json', config: { file: 'n.json', path: 'n', metric, kind: 'count' } });
    const store = makeStore();
    await go(repo({ 'n.json': { n: 70 } }), { writer: store.writer, world: { stars: 70 }, config: { sources: [GH, json('b', 'zzz.b'), json('a', 'zzz.a')] } });
    assert.deepEqual(shown(store).slice(0, 4), ['github.stars', 'zzz.b', 'zzz.a', 'github.last_commit']);
  });

  test('a manifest section name never reaches the object prototype', async () => {
    const r = await go(repo({ 'pyproject.toml': '[__proto__]\npolluted = "yes"\n[project]\nname = "tool"\n' }));
    assert.equal(shapeLine(r), 'library');
    assert.equal({}.polluted, undefined);
  });

  test('a flipped metric never reverts', async () => {
    const root = repo();
    const store = makeStore();
    const eco = { id: 'pkg', adapter: 'ecosystems', config: { registry: 'npmjs.org', package: 'tool' } };
    const over = (shape, today, world) => ({ writer: store.writer, today, world, config: { sources: [GH, eco], shape } });
    await go(root, over('library', '2026-11-01', { package: PACKAGE }));
    await go(root, over('skill', '2026-11-02', { package: { ...PACKAGE, downloads: 1 } }));
    assert.equal(numbers(store).metrics['package.downloads'].hidden, true);
    assert.equal(JSON.parse(store.read('footfall', STATE)).flips['package.downloads'], '2026-11-01');
    await go(root, over('library', '2026-11-03', { package: { ...PACKAGE, downloads: 1 } }));
    assert.equal(numbers(store).metrics['package.downloads'].display, '1');
    assert.equal(numbers(store).metrics['package.downloads'].hidden, undefined);
  });

  test('a metric the preset does not list is kept in the file, left off the bar and still read by the footer', async () => {
    const store = makeStore();
    const json = { id: 'j', adapter: 'json', config: { file: 'n.json', path: 'n', metric: 'custom.n', kind: 'count' } };
    const clono = { id: 'c', adapter: 'clonometer' };
    const ledger = { schema: 1, last7: 40, total: 900, window: { uniques: 30 }, updated: '2026-11-02' };
    const base = fake();
    const fetch = createFetch(async (u, init) => (u.pathname.endsWith('clones.json') ? { body: ledger } : { raw: await (await base(u, init)).text() }));
    const root = repo({ ...FIXTURES.skill, 'n.json': { n: 12 } });
    const r = await go(root, { writer: store.writer, fetch, config: { sources: [GH, clono, json] } });
    assert.equal(r.statuses[1].status, 'ok', r.statuses[1].message);
    const file = numbers(store);
    assert.equal(file.version, '1.1');
    assert.equal(file.metrics['clonometer.clones_total'].hidden, true);
    assert.equal(file.metrics['github.last_commit'].hidden, true);
    assert.ok(shown(store).includes('custom.n'), 'your own JSON is in every preset');
    const bar = render(file, '2026-11-02');
    assert.doesNotMatch(bar, /clonometer\.clones_total|github\.last_commit/);
    assert.match(bar, /<strong>12<\/strong><span>N<\/span>/, 'your own metric shows on the bar with its plain name');
    assert.match(footer(file, '2026-11-02'), />900</);
  });

  test('the custom shape hides nothing', async () => {
    const store = makeStore();
    await go(repo(), { writer: store.writer });
    assert.deepEqual(Object.keys(numbers(store).metrics).filter((m) => numbers(store).metrics[m].hidden), []);
  });

  test('the seven presets group their metrics by the six sources of the decision', async () => {
    const dir = new URL('../../src/presets/', import.meta.url);
    const names = ['cli', 'custom', 'github-action', 'library', 'prompt-pack', 'skill', 'template'];
    assert.deepEqual(fs.readdirSync(dir).filter((f) => f !== 'index.js').sort(), names.map((n) => `${n}.js`));
    const github = ['stars', 'forks', 'watchers', 'contributors', 'clones', 'page_views', 'unique_visitors'].map((m) => `github.${m}`);
    for (const name of names) {
      const preset = await import(new URL(`${name}.js`, dir).href);
      const group = Object.fromEntries(preset.groups.map((g) => [g.source, [...g.metrics].sort()]));
      const registry = name === 'library' || name === 'cli';
      assert.deepEqual(Object.keys(group).sort(), ['clonometer', 'code-search', 'github', 'json', ...(registry ? ['registry'] : []), 'releases'], name);
      assert.deepEqual(group.github, [...github].sort(), name);
      assert.deepEqual(group.releases, ['github.release_downloads', 'github.releases'], name);
      assert.deepEqual(group['code-search'], ['github.references'], name);
      assert.deepEqual(group.clonometer, ['clonometer.unique_cloners'], name);
      assert.deepEqual(group.registry, registry ? ['package.downloads'] : undefined, name);
      assert.deepEqual(Object.keys(preset).sort(), ['detect', 'groups', 'rank'], `${name}: a preset holds its groups and its detection rule, and no threshold; the defaults live in src/core/contract.js`);
      assert.equal(typeof preset.detect, 'function', name);
    }
  });
});

test('every shape but custom hides an unlisted metric of each built-in adapter but json and posthog, so a new built-in adapter is never left out', () => {
  for (const shape of SHAPES) {
    for (const adapter of Object.keys(ADAPTERS)) {
      const { hidden } = arrange({ shape, sources: [{ id: 's', adapter, config: { metric: 'own.metric' } }] });
      assert.equal(hidden('nobody.lists_this', 's'), shape !== 'custom' && !['json', 'posthog'].includes(adapter), `${shape} ${adapter}`);
    }
    assert.equal(arrange({ shape, sources: [{ id: 'p', adapter: './mine.js' }] }).hidden('nobody.lists_this', 'p'), false, `${shape} path adapter`);
  }
});

test('a preset file added alone to a folder is found by detection, with no other file changed', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'footfall-presets-'));
  for (const f of fs.readdirSync(new URL('../../src/presets/', import.meta.url))) {
    if (f !== 'index.js') fs.copyFileSync(new URL(`../../src/presets/${f}`, import.meta.url), path.join(dir, f));
  }
  const facts = { first: (names) => names.find((n) => n === 'game.cfg'), manifest: undefined, skill: false, prompts: false };
  assert.deepEqual(detect(facts, await loadPresets(dir)), { shape: 'custom', reason: 'no file names a shape' });
  fs.writeFileSync(path.join(dir, 'game.js'), "export const rank = 0;\nexport const groups = [];\nexport const detect = ({ first }) => first(['game.cfg']);\n");
  const presets = await loadPresets(dir);
  assert.ok('game' in presets);
  assert.deepEqual(detect(facts, presets), { shape: 'game', reason: 'game.cfg' });
});
