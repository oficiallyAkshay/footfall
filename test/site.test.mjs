// The totals wall of site/index.html: its script runs here against a fake page, with a stub totals file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { TOTALS, sumTotals } from '../src/totals.js';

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

// Runs the wall script on `file` (null: the answer is a failure) and returns the fake page's parts.
async function draw(file) {
  const tiles = TOTALS.map((t) => node({ 'data-total': t.key }));
  const walls = [node(), node()];
  const one = { '.failed': { ...node(), hidden: true }, '.basis': { ...node(), hidden: true }, '.empty': { ...node(), hidden: true }, '.asof': node() };
  const lists = { '[data-total]': tiles, '.totals': walls };
  vm.runInNewContext(script, {
    document: { querySelector: (s) => one[s], querySelectorAll: (s) => lists[s] },
    fetch: async () => ({ ok: file !== null, status: file ? 200 : 404, json: async () => file }),
  });
  await new Promise((resolve) => setImmediate(resolve));
  return { values: tiles.map((t) => t.querySelector('dd').textContent), tiles, walls, one };
}

test('a totals file with no value shows one counting line in place of the wall', async () => {
  const page = await draw(collecting);
  assert.equal(page.one['.empty'].hidden, false);
  assert.deepEqual(page.walls.map((w) => w.hidden), [true, true]);
  assert.equal(page.one['.basis'].hidden, true);
  assert.deepEqual(page.tiles.map((t) => t.title), TOTALS.map((t) => t.rule));
  assert.equal(page.one['.asof'].textContent, collecting.generated);
  assert.equal(page.one['.failed'].hidden, true);
});

test('a totals file with values shows its figures and floors, and the rule line with its date', async () => {
  const file = sumTotals([{ metrics: { 'github.releases': { kind: 'count', display: '7', as_of: '2026-11-02', stale_after_days: 7 } } }], { repositories: ['example/one'], thresholds: { contributors: 5, watchers: 10, page_views: 50, stars: 50, referenced_by: 10 } }, '2026-11-02');
  const page = await draw(file);
  assert.deepEqual(page.values, TOTALS.map((t) => file.totals[t.key].display));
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

test('the rule line on the page says what the counts are', () => {
  assert.match(html, /<p class="note basis" hidden>Counts are lower bounds, not de-duplicated\. CI and bot clones are included\. Generated <span class="asof"><\/span>\.<\/p>/);
});

// The example bar of the "Out of the box" block.
const barwrap = /<div class="barwrap">[\s\S]*?<\/div>\n {6}<\/div>/.exec(html)[0];
const css = /<style>([\s\S]*?)<\/style>/.exec(html)[1];

test('the example bar shows fixed sample numbers that say they are made up, and reads no totals file', () => {
  const bar = /<div class="bar"[\s\S]*?\n {10}<\/div>/.exec(barwrap)[0];
  assert.deepEqual([...bar.matchAll(/<b[^>]*>([^<]*)<\/b>/g)].map((m) => m[1]), ['1,840', '212', '640', '&lt; 50']);
  assert.doesNotMatch(html, /data-value|data-floor/);
  assert.match(barwrap, /<p class="note">Sample numbers for one repository\. They are made up\.<\/p>/);
});

// WCAG 2 contrast ratio of two #rrggbb colours.
const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

test('the floor in the light example bar has a contrast of at least 4.5 to 1 against its background', () => {
  assert.match(css, /\.bar b\.fl\{color:var\(--dot\)\}/);
  const light = /\.barwrap\{([^}]*)\}/.exec(css)[1];
  const prop = (name) => new RegExp(`${name}:(#[0-9a-f]{6})`).exec(light)[1];
  assert.equal(prop('--bg'), '#fffdf8');
  assert.ok(ratio(prop('--dot'), prop('--bg')) >= 4.5, `${prop('--dot')} on ${prop('--bg')} is ${ratio(prop('--dot'), prop('--bg')).toFixed(2)} to 1`);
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
