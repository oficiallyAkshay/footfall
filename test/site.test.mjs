// The totals wall of site/index.html: its script runs here against a fake page, with a stub totals file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import os from 'node:os';
import path from 'node:path';
import { TOTALS, fillPage, main, parseTotals, sumTotals } from '../src/totals.js';
import { escape, render } from '../src/widget/render.js';
import { css as themeCss } from '../src/widget/themes.js';

const html = fs.readFileSync(new URL('../site/index.html', import.meta.url), 'utf8');
const script = /\(function\(\)\{\nvar all=[\s\S]*?\n\}\)\(\);/.exec(html)[0];
// The shape of the file before a run has read a repository. The committed file may hold a run by now.
const collecting = { version: '1.0', generated: '2026-11-02', totals: Object.fromEntries(TOTALS.map(({ key, label, window, rule }) => [key, { label, window, rule }])) };

const node = (attrs = {}) => {
  const classes = new Set();
  const parts = {};
  return {
    textContent: '', title: '', hidden: false, classes,
    classList: { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)) },
    getAttribute: (name) => attrs[name],
    querySelector: (selector) => (parts[selector] ||= node()),
  };
};

// Runs the wall script on `file` (null: the answer is a failure; 'hang': no answer comes) and returns the fake page's parts.
// The page's timers run at once and are recorded with their delay.
async function draw(file) {
  const timers = [];
  const tiles = TOTALS.map((t) => node({ 'data-total': t.key }));
  const walls = [node(), node()];
  const one = { '.failed': { ...node(), hidden: true }, '.basis': { ...node(), hidden: true }, '.empty': { ...node(), hidden: true }, '.asof': node() };
  const lists = { '[data-total]': tiles, '.totals': walls };
  vm.runInNewContext(script, {
    document: { querySelector: (s) => one[s], querySelectorAll: (s) => lists[s] },
    fetch: file === 'hang' ? () => new Promise(() => {}) : async () => ({ ok: file !== null, status: file ? 200 : 404, json: async () => file }),
    setTimeout: (fn, ms) => { timers.push(ms); if (file === 'hang') setImmediate(fn); },
  });
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  return { values: tiles.map((t) => t.querySelector('dd').textContent), rules: tiles.map((t) => t.querySelector('dd.rule').textContent), tiles, walls, one, timers };
}

test('a totals file with no value shows one counting line in place of the wall', async () => {
  const page = await draw(collecting);
  assert.equal(page.one['.empty'].hidden, false);
  assert.deepEqual(page.walls.map((w) => w.hidden), [true, true]);
  assert.equal(page.one['.basis'].hidden, true);
  assert.deepEqual(page.rules, TOTALS.map((t) => t.rule));
  assert.deepEqual(page.tiles.map((t) => t.title), TOTALS.map(() => ''));
  assert.equal(page.one['.asof'].textContent, collecting.generated);
  assert.equal(page.one['.failed'].hidden, true);
});

test('a totals file with values shows its figures and floors, and the rule line with its date', async () => {
  const file = sumTotals([{ metrics: { 'github.releases': { kind: 'count', display: '7', as_of: '2026-11-02', stale_after_days: 7 } } }], { repositories: ['example/one'], thresholds: { contributors: 5, watchers: 10, page_views: 50, stars: 50, referenced_by: 10 } }, '2026-11-02');
  const page = await draw(file);
  assert.deepEqual(page.values, TOTALS.map((t) => file.totals[t.key].display ?? 'collecting'));
  assert.equal(page.values[TOTALS.findIndex((t) => t.key === 'releases')], '7');
  assert.equal(page.one['.empty'].hidden, true);
  assert.deepEqual(page.walls.map((w) => w.hidden), [false, false]);
  assert.equal(page.one['.basis'].hidden, false);
  assert.equal(page.one['.asof'].textContent, '2026-11-02');
});

test('a totals file that cannot be read says so and shows no rule line', async () => {
  const page = await draw(null);
  assert.equal(page.one['.failed'].hidden, false);
  assert.equal(page.one['.basis'].hidden, true);
  assert.deepEqual(page.walls.map((w) => w.hidden), [true, true]);
});

test('a totals request with no answer in 8 seconds ends in the error line', async () => {
  const page = await draw('hang');
  assert.deepEqual(page.timers, [8000]);
  assert.equal(page.one['.failed'].hidden, false);
  assert.deepEqual(page.walls.map((w) => w.hidden), [true, true]);
  assert.deepEqual(page.values, TOTALS.map(() => ''));
});

test('each of the 11 totals prints its rule as text under its label, with no hover title', async () => {
  const cells = [...html.matchAll(/<div class="t" data-total="(\w+)">.*?<\/div>/g)];
  assert.equal(cells.length, 11);
  for (const [cell] of cells) assert.match(cell, /<dd>&hellip;<\/dd><dd class="rule"><\/dd><\/div>$/);
  assert.doesNotMatch(script, /\.title\s*=/);
  assert.match(css, /\.totals dd\.rule\{order:3;/);
});

test('the page has no rule that hides the totals with scripts off, and the built page holds every number and rule', async () => {
  assert.doesNotMatch(html, /<noscript>/);
  const file = sumTotals([], { repositories: ['a/b'], thresholds: {} }, '2026-11-02');
  for (const t of Object.values(file.totals)) { t.value = 1234; t.display = '1.2k'; }
  const built = fillPage(html, file);
  for (const t of TOTALS) {
    const cell = new RegExp(`<div class="t" data-total="${t.key}">.*?</div>`).exec(built)[0];
    assert.match(cell, /<dd>1\.2k<\/dd>/);
    assert.ok(cell.includes(`<dd class="rule">${escape(t.rule.replace('{listed}', '1'))}</dd>`), t.key);
    assert.doesNotMatch(cell, /&hellip;/);
  }
  assert.match(built, /<p class="note basis">.*Generated <span class="asof">2026-11-02<\/span>/);
});

test('the rule line on the page says what the counts are', () => {
  assert.match(html, /<p class="note basis" hidden>Counts are lower bounds, not de-duplicated\. CI and bot clones are included\. Generated <span class="asof"><\/span>\.<\/p>/);
});

// The example bar of the "Out of the box" block.
const barwrap = /<div class="barwrap">[\s\S]*?<\/div>\n {6}<\/div>/.exec(html)[0];
const css = /<style>([\s\S]*?)<\/style>/.exec(html)[1];

test('the example bar is the shipped bar, drawn from a sample file in each theme, with no hand-written copy of its markup', () => {
  const drawn = [...barwrap.matchAll(/<div class="exbar exbar-(\w)" data-footfall data-address="example\.numbers\.json" data-theme="(\w+)"><\/div>/g)].map((m) => m[2]);
  assert.deepEqual(drawn, ['light', 'dark', 'custom']);
  assert.doesNotMatch(barwrap, /<b[\s>]|<strong|<li|class="(bar|m|l)"/);
  assert.doesNotMatch(css, /\.bar[\s{.]/);
  assert.doesNotMatch(html, /data-value|data-floor/);
  assert.match(barwrap, /<p class="note">Sample numbers for one repository\. They are made up\.<\/p>/);
});

test('the sample file draws four made-up numbers with plain names, the floor last', () => {
  const sample = JSON.parse(fs.readFileSync(new URL('../site/example.numbers.json', import.meta.url), 'utf8'));
  const bar = render(sample, '2099-01-01').replace(/<style>.*?<\/style>/s, '');
  assert.deepEqual([...bar.matchAll(/<strong>([^<]*)<\/strong><span>([^<]*)<\/span>/g)].map((m) => [m[1], m[2]]),
    [['1840', 'Clones, all time'], ['212', 'Unique cloners, 14 days'], ['640', 'Release downloads'], ['&lt; 50', 'Stars']]);
  assert.match(bar, /<li class="floor"><strong>&lt; 50/);
});

// WCAG 2 contrast ratio of two #rrggbb colours.
const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

// The floor is the bar's 24 px semibold number, large text: WCAG asks 4.5 to 1 of the shipped themes here, and 3 to 1 of the page's own colours.
test('the floor of the example bar keeps its contrast in every theme and accent', () => {
  for (const theme of ['light', 'dark']) {
    const own = new RegExp(`^\\.footfall\\.ff-${theme}\\{([^}]*)\\}`).exec(themeCss(theme))[1];
    const prop = (name) => new RegExp(`--ff-${name}:var\\(--footfall-${name},(#[0-9a-f]{6})\\)`).exec(own)[1];
    assert.ok(ratio(prop('accent'), prop('surface')) >= 4.5, `${theme}: ${prop('accent')} on ${prop('surface')}`);
  }
  const custom = /\n\.exbar-c\{([^}]*)\}/.exec(css)[1];
  const surface = /--footfall-surface:(#[0-9a-f]{6})/.exec(custom)[1];
  const accents = [...css.matchAll(/--footfall-accent:(#[0-9a-f]{6})/g)].map((m) => m[1]);
  assert.equal(accents.length, 4);
  for (const accent of accents) assert.ok(ratio(accent, surface) >= 3, `${accent} on ${surface}`);
});

test('the accent choices leave the Tab order unless Your colours is picked, and each has a name and a focus ring', () => {
  assert.match(css, /\.barwrap>input\[name=acc\]\{visibility:hidden\}/);
  assert.match(css, /\.barwrap:has\(#th-c:checked\)>input\[name=acc\]\{visibility:visible\}/);
  for (const [id, name] of [['ac1', 'Saffron'], ['ac2', 'Coral'], ['ac3', 'Sage'], ['ac4', 'Slate']]) {
    assert.match(barwrap, new RegExp(`<input type="radio" name="acc" id="${id}"`));
    assert.match(barwrap, new RegExp(`<label for="${id}"><span class="sr">${name}</span></label>`));
    assert.match(css, new RegExp(`\\.barwrap:has\\(#${id}:focus-visible\\) label\\[for=${id}\\][,{]`));
  }
});

// The twelve-month example under the matrix.
test('the timeline example changes stage only when the reader picks one', () => {
  assert.doesNotMatch(html, /setInterval|name=stage\]/);
});

test('the four stages share one grid cell, so the section keeps the height of the tallest, and their cards wrap', () => {
  assert.match(html, /<div class="strips">(<div class="strip s\d" role="group" aria-label="Numbers shown at [^"]+">.*?<\/div><\/div>){4}<\/div>/);
  assert.match(css, /\.strips\{display:grid\}/);
  assert.match(css, /\.strip\{display:flex;flex-wrap:wrap;grid-area:1\/1;visibility:hidden;/);
  assert.match(css, /\.demo:has\(#t1:checked\) \.s1,.*?\{visibility:visible\}/);
  assert.doesNotMatch(css, /\.strip\{[^}]*(height:|overflow)/);
});

test('with forced colours on, the picked style, accent and stage are marked with Highlight', () => {
  const forced = /@media \(forced-colors:active\)\{([\s\S]*?)\n\}/.exec(css)[1];
  assert.match(forced, /label\[for=th-c\]\{forced-color-adjust:none;background:Highlight;color:HighlightText;text-decoration:underline\}/);
  assert.match(forced, /label\[for=ac4\]\{outline:3px solid Highlight;outline-offset:2px\}/);
  assert.match(forced, /label\[for=t4\] \.dot\{forced-color-adjust:none;background:Highlight;border-color:Highlight\}/);
});

test('two bars in different themes on one page each scope their rules to their own theme class', () => {
  const sample = JSON.parse(fs.readFileSync(new URL('../site/example.numbers.json', import.meta.url), 'utf8'));
  const styleOf = (theme) => /<style>(.*?)<\/style>/s.exec(render(sample, '2099-01-01', { theme }))[1];
  const tokenSelectors = (sheet) => [...sheet.matchAll(/(\.footfall\.ff-[a-z]+)\{--ff-/g)].map((m) => m[1]);
  assert.deepEqual(tokenSelectors(styleOf('light')), ['.footfall.ff-light']);
  assert.deepEqual(tokenSelectors(styleOf('dark')), ['.footfall.ff-dark']);
  assert.doesNotMatch(styleOf('dark'), /(^|[^.\w-])\.footfall\{--ff-/);
  assert.match(render(sample, '2099-01-01', { theme: 'dark' }), /<ul class="footfall ff-dark">/);
  assert.match(render(sample, '2099-01-01', { theme: 'light' }), /<ul class="footfall ff-light">/);
});

test('the timeline note is not under a display:none rule', () => {
  const rules = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter((m) => /display:\s*none/.test(m[2]));
  for (const [, selector] of rules) assert.doesNotMatch(selector, /(^|[\s,])(p\.note\.ex|\.note|\.ex)(?![\w-])/, selector);
  assert.match(html, /<p class="note ex">An example: one skill repository over twelve months\. These numbers are made up\.<\/p>/);
});

test('the totals cell of the page and the cell fillPage writes have the same markup', () => {
  const blank = (cell) => cell.replace(/<(span|dd)([^>]*)>[^<]*<\/\1>/g, '<$1$2></$1>').replace(/ class="fl"/, '');
  const built = fillPage(html, collecting);
  for (const t of TOTALS) {
    const cell = (page) => new RegExp(`<div class="t" data-total="${t.key}">.*?</div>`).exec(page)[0];
    assert.equal(blank(cell(built)), blank(cell(html)), t.key);
  }
});

test('fillPage escapes an apostrophe in a label, and marks a floor from the shared floor rule', () => {
  const file = { generated: '2026-11-02', totals: { stars: { label: "Owner's stars", rule: "it's a rule", value: 1, display: '< 50' } } };
  const cell = /<div class="t" data-total="stars">.*?<\/div>/.exec(fillPage(html, file))[0];
  assert.match(cell, /Owner&#39;s/);
  assert.match(cell, /it&#39;s a rule/);
  assert.match(cell, /<dd class="fl">&lt; 50<\/dd>/);
});

test('phone table headers hold 12 px without breaking a word, and headings balance', () => {
  const phone = /@media \(max-width:480px\)\{([\s\S]*?)\n\}/.exec(html)[1];
  const head = /thead th\{([^}]*)\}/.exec(phone)[1];
  assert.match(head, /font-size:12px/);
  assert.match(head, /white-space:nowrap/);
  assert.doesNotMatch(head, /hyphens/);
  assert.match(phone, /table\{min-width:760px\}/);
  assert.match(html, /h1,h2,h3\{text-wrap:balance\}/);
});

test('a cell with no icon is kept, and every cell of a filled page is filled', () => {
  const file = sumTotals([], { repositories: ['a/b'], thresholds: {} }, '2026-11-02');
  for (const t of Object.values(file.totals)) { t.value = 1; t.display = '1'; }
  const bare = html.replace(/(<div class="t" data-total="stars">.*?)<svg.*?<\/svg>/, '$1');
  assert.doesNotMatch(/<div class="t" data-total="stars">.*?<\/div>/.exec(bare)[0], /<svg/);
  assert.doesNotThrow(() => fillPage(bare, file));
  assert.match(/<div class="t" data-total="stars">.*?<\/div>/.exec(fillPage(bare, file))[0], /&hellip;/);
  for (const [cell] of fillPage(html, file).matchAll(/<div class="t" data-total="\w+">.*?<\/div>/g)) assert.doesNotMatch(cell, /&hellip;/);
});

test('a totals file with label 5 is refused by parseTotals, by the page and by main with exit 2, and never throws', async () => {
  const bad = { version: '1.0', generated: '2026-11-02', totals: { stars: { label: 5, rule: 'r', display: '1', value: 1 } } };
  assert.equal(parseTotals(bad), null);
  assert.equal(parseTotals(collecting), collecting);
  const page = await draw(bad);
  assert.equal(page.one['.failed'].hidden, false);
  assert.deepEqual(page.walls.map((w) => w.hidden), [true, true]);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-'));
  fs.mkdirSync(path.join(dir, 'site'));
  fs.copyFileSync(new URL('../totals.config.json', import.meta.url), path.join(dir, 'totals.config.json'));
  fs.writeFileSync(path.join(dir, 'site/index.html'), html);
  fs.writeFileSync(path.join(dir, 'site/totals.json'), JSON.stringify(bad));
  const quiet = { log() {}, error() {} };
  const down = async () => ({ ok: false, status: 404 });
  assert.equal(await main({ cwd: dir, out: quiet, fetch: down }), 2);
  assert.equal(fs.readFileSync(path.join(dir, 'site/index.html'), 'utf8'), html);
  fs.writeFileSync(path.join(dir, 'site/totals.json'), JSON.stringify(collecting));
  assert.equal(await main({ cwd: dir, out: quiet, fetch: down }), 1);
});
