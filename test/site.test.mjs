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
  const bar = [node({ 'data-value': 'clones_total', 'data-floor': '< 50' }), node({ 'data-value': 'stars', 'data-floor': '< 50' })];
  const walls = [node(), node()];
  const one = { '.failed': { ...node(), hidden: true }, '.basis': { ...node(), hidden: true }, '.empty': { ...node(), hidden: true }, '.asof': node() };
  const lists = { '[data-total]': tiles, '[data-value]': bar, '.totals': walls };
  vm.runInNewContext(script, {
    document: { querySelector: (s) => one[s], querySelectorAll: (s) => lists[s] },
    fetch: async () => ({ ok: file !== null, status: file ? 200 : 404, json: async () => file }),
  });
  await new Promise((resolve) => setImmediate(resolve));
  return { values: tiles.map((t) => t.querySelector('dd').textContent), tiles, bar, walls, one };
}

test('a totals file with no value shows one counting line in place of the wall, and floors in the example bar', async () => {
  const page = await draw(collecting);
  assert.equal(page.one['.empty'].hidden, false);
  assert.deepEqual(page.walls.map((w) => w.hidden), [true, true]);
  assert.equal(page.one['.basis'].hidden, true);
  assert.deepEqual(page.bar.map((b) => b.textContent), ['< 50', '< 50']);
  assert.deepEqual(page.tiles.map((t) => t.title), TOTALS.map((t) => t.rule));
  assert.equal(page.one['.asof'].textContent, collecting.generated);
  assert.equal(page.one['.failed'].hidden, true);
});

test('a totals file with values shows its figures and floors, and the rule line with its date', async () => {
  const file = sumTotals([{ metrics: { 'github.releases': { kind: 'count', display: '7', as_of: '2026-11-02', stale_after_days: 7 } } }], { thresholds: { contributors: 5, watchers: 10, page_views: 50, stars: 50, referenced_by: 10 } }, '2026-11-02');
  const page = await draw(file);
  assert.deepEqual(page.values, TOTALS.map((t) => file.totals[t.key].display));
  assert.equal(page.values[TOTALS.findIndex((t) => t.key === 'releases')], '7');
  assert.deepEqual(page.bar.map((b) => b.textContent), ['0', '< 50']);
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
