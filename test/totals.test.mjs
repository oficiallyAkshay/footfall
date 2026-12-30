// Feature totals. The first fixture is the concept-page figures, counted by hand on 2026-11-02 over the owner's eight public repositories.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { TOTALS, loadTotalsConfig, ruleFor, sumTotals, main } from '../src/totals.js';
import { escape } from '../src/widget/render.js';

const root = new URL('..', import.meta.url).pathname;
const TODAY = '2026-11-02';
const NAMES = ['clonometer', 'ensemble', 'figurehead', 'readmerlin', 'ossemble', 'boomerang', 'osstrich', 'pierless'];
const REPOS = NAMES.map((n) => `oficiallyAkshay/${n}`);

const entry = (display, over = {}) => ({ display, label: 'x', kind: 'count', exact: /^\d+$/.test(display), as_of: TODAY, stale_after_days: 7, bound: 'exact', owner_excluded: false, source: 's', ...over });
const file = (metrics) => JSON.stringify({ version: '1.0', generated: TODAY, footfall_config: '1.0', sources: {}, metrics });

// Per repository: clones since tracking began, last 7 days, unique cloners, release downloads, releases. The rest are floors.
const FIXTURE = [
  [4000, 500, 200, 0, 1], [5000, 400, 200, 124, 50], [3000, 300, 150, 0, 1], [2000, 300, 150, 0, 1],
  [1500, 200, 100, 0, 1], [1200, 200, 100, 0, 1], [1000, 150, 50, 1288, 1], [600, 150, 50, 0, 1],
];
const fixtureFile = ([total, d7, uniq, dl, rel]) => file({
  'clonometer.clones_total': entry(String(total)), 'clonometer.clones_7d': entry(String(d7)), 'clonometer.unique_cloners': entry(String(uniq)),
  'github.release_downloads': entry(String(dl)), 'github.releases': entry(String(rel)),
  'github.contributors': entry('< 5', { owner_excluded: true }), 'github.watchers': entry('< 10'), 'github.page_views': entry('< 50'),
  'github.stars': entry('< 50'), 'github.references': entry('< 10', { bound: 'lower' }),
});

const config = (over = {}) => loadTotalsConfig({ version: '1.0', repositories: REPOS, ...over });
const sum = (files, cfg = config()) => sumTotals(files.map((f) => JSON.parse(f)), cfg, TODAY).totals;

function stubFetch(byRepo) {
  const calls = [];
  const fetch = async (url) => {
    calls.push(url);
    const repo = /^https:\/\/raw\.githubusercontent\.com\/([^/]+\/[^/]+)\/footfall\/footfall\.numbers\.json$/.exec(url)?.[1];
    const v = byRepo[repo];
    if (v instanceof Error) throw v;
    return v === undefined ? { ok: false, status: 404, text: async () => '' } : { ok: true, status: 200, text: async () => v };
  };
  return { fetch, calls };
}

const quiet = () => ({ lines: [], log(l) { this.lines.push(l); }, error(l) { this.lines.push(l); } });
const tmp = (cfg) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'footfall-totals-'));
  fs.writeFileSync(path.join(dir, 'totals.config.json'), JSON.stringify(cfg));
  return dir;
};
const listed = (over = {}) => ({ version: '1.0', repositories: REPOS, ...over });

const shipped = () => JSON.parse(fs.readFileSync(`${root}totals.config.json`, 'utf8'));
const committed = () => fs.readFileSync(`${root}site/totals.json`, 'utf8');

test('the concept-page figures are the first fixture, and their run writes to a temporary folder only', async () => {
  const before = committed();
  const { fetch, calls } = stubFetch(Object.fromEntries(REPOS.map((r, i) => [r, fixtureFile(FIXTURE[i])])));
  const dir = tmp(listed());
  const out = quiet();
  assert.equal(await main({ cwd: dir, out, fetch, today: TODAY }), 0);
  const written = JSON.parse(fs.readFileSync(path.join(dir, 'site/totals.json'), 'utf8'));
  const shown = Object.fromEntries(Object.entries(written.totals).map(([k, t]) => [k, t.display]));
  assert.deepEqual(shown, {
    repositories: '8', clones_total: '18.3k', clones_7d: '2.2k', unique_cloners: '1.0k', release_downloads: '1.4k', releases: '57',
    contributors: '< 5', watchers: '< 10', page_views: '< 50', stars: '< 50', referenced_by: '< 10',
  });
  assert.equal(committed(), before);
  assert.equal(calls.length, REPOS.length, 'one read per listed repository');
});

// The committed file ships when the totals step of .github/workflows/pages.yml reads no repository: the collecting
// shape until a run has read a repository, then the output of a run. It never holds the fixture figures.
const collecting = () => Object.fromEntries(TOTALS.map((t) => [t.key, { label: t.label, window: t.window, rule: ruleFor(t, shipped()) }]));
function assertCommittable(file) {
  assert.deepEqual(Object.keys(file), ['version', 'generated', 'totals']);
  assert.equal(file.version, '1.0');
  assert.match(file.generated, /^\d{4}-\d{2}-\d{2}$/);
  if (Object.values(file.totals).every((t) => t.display === undefined && t.value === undefined)) {
    assert.deepEqual(file.totals, collecting());
    return;
  }
  assert.notDeepEqual(file.totals, sum(FIXTURE.map(fixtureFile), loadTotalsConfig(shipped())), 'the fixture figures');
  assert.deepEqual(Object.keys(file.totals), TOTALS.map((t) => t.key));
  const { thresholds } = loadTotalsConfig(shipped());
  for (const t of TOTALS) {
    const { key, label, window, threshold } = t;
    const { display, exact, value, bound, ...rest } = file.totals[key];
    assert.deepEqual(rest, { label, window, rule: ruleFor(t, shipped()) }, key);
    assert.equal(typeof exact, 'boolean', key);
    if (value === undefined) {
      assert.ok(threshold || display === 'collecting' || /^< \d+$/.test(display), `${key} has no value`);
      if (threshold && display !== 'collecting') assert.match(display, /^< \d+$/, key);
      assert.equal(exact, false, key);
    } else {
      assert.ok(Number.isInteger(value) && value >= (threshold ? thresholds[key] : 0), `${key} shows a value under its floor`);
      assert.match(display, value < 1000 ? new RegExp(`^${value}\\+?$`) : /^\d+\.\dk\+?$/, key);
      assert.equal(display.endsWith('+'), bound === 'lower', key);
    }
  }
}

test('the committed site/totals.json is the collecting shape or the shape a run writes, never the fixture figures', () => {
  assertCommittable(JSON.parse(committed()));
});

test('the check of the committed file passes a run and refuses the fixture figures, a part file and a value under its floor', () => {
  const wrap = (totals) => ({ version: '1.0', generated: TODAY, totals });
  const run = () => sum([fixtureFile(FIXTURE[0])], loadTotalsConfig(shipped()));
  assertCommittable(wrap(collecting()));
  assertCommittable(wrap(run()));
  assert.throws(() => assertCommittable(wrap(sum(FIXTURE.map(fixtureFile), loadTotalsConfig(shipped())))), /fixture figures/);
  assert.throws(() => assertCommittable(wrap({ ...collecting(), releases: run().releases })));
  assert.throws(() => assertCommittable(wrap({ ...run(), stars: { ...run().stars, display: '3', value: 3 } })), /under its floor/);
});

test('404 for every listed repository: exit 1, a job summary line, and the committed file unchanged', async () => {
  const dir = tmp(listed());
  fs.mkdirSync(path.join(dir, 'site'));
  fs.writeFileSync(path.join(dir, 'site/totals.json'), committed());
  const summary = path.join(dir, 'summary.md');
  const { fetch, calls } = stubFetch({});
  assert.equal(await main({ cwd: dir, out: quiet(), fetch, today: TODAY, env: { GITHUB_STEP_SUMMARY: summary } }), 1);
  assert.equal(calls.length, REPOS.length);
  assert.equal(fs.readFileSync(summary, 'utf8'), `Totals: the wall is unchanged, because none of the ${REPOS.length} listed repositories had a readable numbers file.\n`);
  assert.equal(fs.readFileSync(path.join(dir, 'site/totals.json'), 'utf8'), committed());
});

test('the totals script hands the job summary of its environment to main', () => {
  const dir = tmp(listed());
  const summary = path.join(dir, 'summary.md');
  const stub = 'data:text/javascript,globalThis.fetch=async()=>({ok:false,status:404})';
  const run = spawnSync(process.execPath, ['--import', stub, `${root}scripts/totals.mjs`], { cwd: dir, env: { ...process.env, GITHUB_STEP_SUMMARY: summary }, encoding: 'utf8' });
  assert.equal(run.status, 1, run.stderr);
  assert.match(fs.readFileSync(summary, 'utf8'), /the wall is unchanged/);
});

test('the Repositories rule says how many are read of how many listed, and the committed value fits it', () => {
  const rule = JSON.parse(committed()).totals.repositories;
  const listedN = shipped().repositories.length;
  assert.match(rule.rule, new RegExp(`^repositories read with a fresh count, of ${listedN} listed in the totals config$`));
  if (rule.value !== undefined) assert.equal(rule.value, listedN, 'the Repositories total differs from the number listed in the totals config');
  const two = sumTotals([fixtureFile(FIXTURE[0]), fixtureFile(FIXTURE[1])].map((f) => JSON.parse(f)), config(), TODAY).totals.repositories;
  assert.deepEqual([two.value, two.rule], [2, 'repositories read with a fresh count, of 8 listed in the totals config']);
});

test('every total states its window and its rule; the floor-prone ones say counted', () => {
  const totals = sum(FIXTURE.map(fixtureFile));
  for (const t of Object.values(totals)) assert.ok(t.label && t.window && t.rule);
  for (const k of ['contributors', 'watchers', 'page_views', 'stars', 'referenced_by']) assert.match(totals[k].label, /counted/);
  assert.match(totals.contributors.rule, /per-repository sum, not de-duplicated/);
  assert.match(totals.unique_cloners.label, /last 14 days/);
  assert.match(totals.clones_total.rule, /CI and bot clones/);
});

test('floors: a total under its threshold is the floor with no value, at or over it shows the sum', () => {
  const w = (n) => file({ 'github.watchers': entry(String(n)) });
  const under = sum([w(4), w(5)]).watchers; // 9, threshold 10
  assert.deepEqual([under.display, under.exact, Object.hasOwn(under, 'value')], ['< 10', false, false]);
  assert.deepEqual([sum([w(5), w(5)]).watchers.display, sum([w(5), w(5)]).watchers.value], ['10', 10]);
  assert.equal(Object.hasOwn(sum([w(40), w(9)]).stars, 'display'), false, 'a total with no metric in any file is a bare cell');
});

test('a floor adds zero, and a sum that has a floor in it is not exact', () => {
  const f = file({ 'github.stars': entry('< 50') });
  const big = file({ 'github.stars': entry('60') });
  const s = sum([f, big]).stars;
  assert.deepEqual([s.display, s.value, s.exact, s.bound], ['60+', 60, false, 'lower']);
  const counted = sum([big, file({ 'github.stars': entry('70') })]).stars;
  assert.deepEqual([counted.display, counted.exact, Object.hasOwn(counted, 'bound')], ['130', true, false], 'counted inputs only stay exact');
});

test('a total with nothing counted shows the floor text or collecting, never an exact zero', () => {
  const floored = sum([file({ 'github.releases': entry('< 10') })]).releases;
  assert.deepEqual([floored.display, floored.exact, Object.hasOwn(floored, 'value')], ['< 10', false, false]);
  const missing = sum([file({ 'github.stars': entry('60') })]);
  assert.deepEqual(Object.keys(missing.release_downloads), ['label', 'window', 'rule'], 'a bare cell');
  const stale = sum([file({ 'github.releases': entry('5', { as_of: '2026-10-20' }) })]).releases;
  assert.deepEqual(Object.keys(stale), ['label', 'window', 'rule']);
  const mixed = sum([file({ 'github.releases': entry('< 10') }), file({ 'github.releases': entry('3') })]).releases;
  assert.deepEqual([mixed.display, mixed.value, mixed.exact], ['3+', 3, false]);
  const real = sum([file({ 'github.releases': entry('0') })]).releases;
  assert.deepEqual([real.display, real.value, real.exact], ['0', 0, true], 'a counted zero stays exact');
});

test('a changed threshold in the config changes what the wall shows', () => {
  const files = [file({ 'github.watchers': entry('12') })];
  assert.equal(sum(files).watchers.display, '12');
  assert.equal(sum(files, config({ thresholds: { watchers: 20 } })).watchers.display, '< 20');
  assert.equal(sum(files, config({ thresholds: { watchers: 12 } })).watchers.display, '12');
});

test('contributors are a per-repository sum', () => {
  const c = (d) => file({ 'github.contributors': entry(d, { owner_excluded: true }) });
  assert.equal(sum([c('3'), c('3')]).contributors.display, '6');
  assert.equal(sum([c('3'), c('< 5')]).contributors.display, '< 5');
  assert.equal(sum([c('7+'), c('< 5')]).contributors.display, '7');
});

test('stale entries are dropped, and a repository with no fresh entry is not counted', () => {
  const old = (m, d) => ({ [m]: entry(d, { as_of: '2026-10-20' }) });
  const files = [file({ 'clonometer.clones_7d': entry('100') }), file({ ...old('clonometer.clones_7d', '900'), ...old('github.releases', '5') }), file({ 'clonometer.clones_7d': entry('50', { as_of: '2026-10-26' }) })];
  const t = sum(files);
  assert.equal(t.clones_7d.value, 150, 'the 7-day-old entry stays (at the limit), the 13-day-old entry goes');
  assert.equal(t.repositories.value, 2);
  assert.equal(Object.hasOwn(t.releases, 'display'), false);
  assert.equal(Object.hasOwn(t.releases, 'value'), false);
});

test('a missing, unreadable or foreign-major repository is skipped and the run does not fail', async () => {
  const ok = fixtureFile(FIXTURE[0]);
  const { fetch } = stubFetch({ [REPOS[0]]: ok, [REPOS[2]]: new Error('network down'), [REPOS[3]]: 'not json', [REPOS[4]]: JSON.stringify({ version: '2.0', metrics: {} }) });
  const dir = tmp(listed());
  const out = quiet();
  assert.equal(await main({ cwd: dir, out, fetch, today: TODAY }), 0);
  const written = JSON.parse(fs.readFileSync(path.join(dir, 'site/totals.json'), 'utf8'));
  assert.equal(written.totals.repositories.value, 1);
  assert.equal(written.totals.clones_total.value, 4000);
  assert.equal(out.lines.filter((l) => l.startsWith('skipped ')).length, 7);
});

test('when no listed repository can be read nothing is written and the run exits 1', async () => {
  const dir = tmp(listed());
  const out = quiet();
  assert.equal(await main({ cwd: dir, out, fetch: stubFetch({}).fetch, today: TODAY }), 1);
  assert.equal(fs.existsSync(path.join(dir, 'site/totals.json')), false);
});

test('only listed repositories are read', async () => {
  const { fetch, calls } = stubFetch({ 'someone/else': fixtureFile(FIXTURE[0]), [REPOS[0]]: fixtureFile(FIXTURE[0]) });
  await main({ cwd: tmp(listed({ repositories: [REPOS[0]] })), out: quiet(), fetch, today: TODAY });
  assert.deepEqual(calls, [`https://raw.githubusercontent.com/${REPOS[0]}/footfall/footfall.numbers.json`]);
});

test('the totals file holds no login and no value under a threshold', () => {
  const text = JSON.stringify(sum(FIXTURE.map(fixtureFile)));
  assert.doesNotMatch(text, /login|oficiallyAkshay/);
  for (const k of ['contributors', 'watchers', 'page_views', 'stars', 'referenced_by']) assert.equal(Object.hasOwn(JSON.parse(text)[k], 'value'), false, k);
});

test('a config that is not valid exits 2: bad repository, unknown threshold, threshold under 1, wrong version', async () => {
  const bad = [{ repositories: ['no-slash'] }, { thresholds: { stars: 5, repositories: 3 } }, { thresholds: { stars: 0 } }, { version: '2.0' }, { repositories: [] }, { repositories: [REPOS[0], REPOS[0]] }];
  for (const over of bad) {
    const out = quiet();
    assert.equal(await main({ cwd: tmp(listed(over)), out, fetch: stubFetch({}).fetch, today: TODAY }), 2, JSON.stringify(over));
  }
  assert.equal(await main({ cwd: fs.mkdtempSync(path.join(os.tmpdir(), 'footfall-totals-')), out: quiet() }), 2, 'no config file');
});

test('the totals config refuses main and the Clonometer branch as the store branch', () => {
  for (const store_branch of ['main', 'badges']) assert.throws(() => config({ store_branch }), /store_branch must not be/);
  assert.equal(config({ store_branch: 'numbers' }).store_branch, 'numbers');
  assert.throws(() => config({ store_branch: 'numbers', clonometer_branch: 'numbers' }), /store_branch must not be/);
  assert.equal(config({ store_branch: 'badges', clonometer_branch: 'other' }).store_branch, 'badges');
});

test('the shipped config lists only repositories that publish numbers, and repeats no default threshold', () => {
  const raw = JSON.parse(fs.readFileSync(`${root}totals.config.json`, 'utf8'));
  const cfg = loadTotalsConfig(raw);
  assert.ok(cfg.repositories.length > 0, 'the list is not empty');
  assert.equal(new Set(cfg.repositories).size, cfg.repositories.length, 'the list has no duplicates');
  assert.deepEqual(cfg.thresholds, { contributors: 5, watchers: 10, page_views: 50, stars: 50, referenced_by: 10 });
  const defaults = loadTotalsConfig({ ...raw, thresholds: undefined }).thresholds;
  for (const [key, v] of Object.entries(raw.thresholds ?? {})) assert.notEqual(v, defaults[key], `${key} repeats its default`);
});

test('the totals step writes every total, label and rule into the cells of the built index.html, and leaves the committed page alone', async () => {
  const page = fs.readFileSync(`${root}site/index.html`, 'utf8');
  const { fetch } = stubFetch(Object.fromEntries(REPOS.map((r, i) => [r, fixtureFile(FIXTURE[i])])));
  const dir = tmp(listed());
  fs.mkdirSync(path.join(dir, 'site'));
  fs.writeFileSync(path.join(dir, 'site/index.html'), page);
  assert.equal(await main({ cwd: dir, out: quiet(), fetch, today: TODAY }), 0);
  const built = fs.readFileSync(path.join(dir, 'site/index.html'), 'utf8');
  const written = JSON.parse(fs.readFileSync(path.join(dir, 'site/totals.json'), 'utf8'));
  for (const t of TOTALS) {
    const cell = new RegExp(`<div class="t" data-total="${t.key}">.*?</div>`).exec(built)[0];
    assert.ok(cell.includes(`<dd`) && cell.includes(`>${written.totals[t.key].display.replace('<', '&lt;')}</dd>`), `${t.key} value`);
    assert.ok(cell.includes(`<dd class="rule">${escape(written.totals[t.key].rule)}</dd>`), `${t.key} rule`);
    assert.ok(cell.includes(`<span>${t.label.split(' ').slice(0, -1).join(' ')}</span>`), `${t.key} label`);
  }
  assert.match(built, new RegExp(`<p class="note basis">.*Generated <span class="asof">${TODAY}</span>`));
  assert.equal(fs.readFileSync(`${root}site/index.html`, 'utf8'), page);
});

test('with every fetch failing, the built index.html keeps the filled totals of the kept file and the log names each reason', async () => {
  const page = fs.readFileSync(`${root}site/index.html`, 'utf8');
  const dir = tmp(listed());
  fs.mkdirSync(path.join(dir, 'site'));
  fs.writeFileSync(path.join(dir, 'site/index.html'), page);
  fs.writeFileSync(path.join(dir, 'site/totals.json'), committed());
  const out = quiet();
  const down = Object.fromEntries(REPOS.map((r) => [r, new Error('network down')]));
  assert.equal(await main({ cwd: dir, out, fetch: stubFetch(down).fetch, today: TODAY }), 1);
  const built = fs.readFileSync(path.join(dir, 'site/index.html'), 'utf8');
  const kept = JSON.parse(committed());
  for (const t of TOTALS) {
    const cell = new RegExp(`<div class="t" data-total="${t.key}">.*?</div>`).exec(built)[0];
    assert.ok(cell.includes(`>${escape(kept.totals[t.key].display)}</dd>`), `${t.key} keeps its kept value`);
  }
  assert.equal(out.lines.filter((l) => l.includes('could not reach raw.githubusercontent.com')).length, REPOS.length, 'each reason is named');
  assert.ok(out.lines.some((l) => /keeps the last filled totals/.test(l)), 'the log says the page keeps its totals');
});

test('a million shows as 1.0M and a thousand as 1.0k', () => {
  const m = (d) => sum([file({ 'github.releases': entry(d) })]).releases;
  assert.deepEqual([m('1000000').display, m('2543210').display, m('1500').display, m('999999').display], ['1.0M', '2.5M', '1.5k', '999.9k']);
});

test('the file a run writes holds the million text, bare cells and the contract fields', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-totals-'));
  fs.writeFileSync(path.join(dir, 'totals.config.json'), JSON.stringify({ version: '1.0', repositories: [REPOS[0]] }));
  const raw = file({ 'github.releases': entry('1200000') });
  const { fetch } = stubFetch({ [REPOS[0]]: raw });
  const code = await main({ cwd: dir, out: { log() {}, error() {} }, fetch, today: TODAY });
  assert.equal(code, 0);
  const written = JSON.parse(fs.readFileSync(path.join(dir, 'site/totals.json'), 'utf8'));
  assert.equal(written.version, '1.0');
  assert.deepEqual(Object.keys(written.totals.releases), ['label', 'window', 'rule', 'display', 'exact', 'value']);
  assert.equal(written.totals.releases.display, '1.2M');
  assert.deepEqual(Object.keys(written.totals.stars), ['label', 'window', 'rule'], 'a total with no input is a bare cell');
});
