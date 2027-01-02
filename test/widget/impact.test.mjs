// The impact cards and the default section, drawn from a recorded numbers file: the order, the floor, the limit and the empty, stale and could-not-load states.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cards, section } from '../../src/widget/impact.js';
import { parseNumbers } from '../../src/core/contract.js';

const TODAY = '2027-01-01';
const FILE = parseNumbers(readFileSync(new URL('../fixtures/impact-numbers.json', import.meta.url), 'utf8'), TODAY);
const markup = (html) => html.replace(/<style>.*?<\/style>/s, '');
const values = (html) => [...html.matchAll(/ff-(?:card|stat)__value">(.*?)<\/p>/g)].map((m) => m[1]);
const labels = (html) => [...html.matchAll(/ff-(?:card|stat)__label">(.*?)<\/p>/g)].map((m) => m[1]);
const aged = (file, ...names) => ({ ...file, metrics: Object.fromEntries(Object.entries(file.metrics).map(([k, m]) => [k, names.some((n) => k.startsWith(n)) ? { ...m, as_of: '2026-11-01' } : m])) });

test('the cards show the four strongest numbers: impact first, then adoption, then usage, never a floor', () => {
  const html = cards(FILE, TODAY);
  assert.deepEqual(labels(html), ['Outcomes done', 'Tickets done', 'Installs reporting', 'Unique users']);
  assert.deepEqual(values(html), ['388', '2,416', '87', '142']);
  assert.doesNotMatch(html, /&lt; 100|Credit used|Stars/, 'the floor value and a metric of no group are never a card');
  assert.match(html, /^<style>.*\.ff-scope.*<\/style><div class="ff-scope"><ul class="ff-cards"/s);
});

test('the element sets the order of the groups and the number of cards; a word it does not know is ignored', () => {
  assert.deepEqual(labels(cards(FILE, TODAY, { order: 'usage, nonsense', limit: 3 })), ['Daily reports', 'Pull requests', 'Outcomes done']);
  assert.equal(values(cards(FILE, TODAY, { limit: 1 })).length, 1);
  assert.equal(values(cards(FILE, TODAY, { limit: 0 })).length, 4, 'a limit under 1 is the default');
  assert.equal(values(cards(FILE, TODAY, { limit: NaN })).length, 4);
  assert.equal(values(cards(FILE, TODAY, { limit: 99 })).length, 6, 'every number that is not a floor, and no more');
});

test('a stale number gives its place to the next one', () => {
  const html = cards(aged(FILE, 'posthog.impact.tickets_done'), TODAY);
  assert.deepEqual(labels(html), ['Outcomes done', 'Installs reporting', 'Unique users', 'Daily reports']);
});

test('the cards say so when every number is stale, when the file has none, when only floors are left, and when it cannot be read', () => {
  const stale = cards(aged(FILE, 'posthog'), TODAY);
  assert.match(stale, /<p class="ff-note" data-state="stale">Numbers not updated since <time datetime="2027-01-01">Jan 1, 2027<\/time>\.<\/p>/);
  assert.doesNotMatch(markup(stale), /ff-card/);
  assert.match(cards({ ...FILE, metrics: { 'github.stars': FILE.metrics['github.stars'] } }, TODAY), /data-state="empty">No numbers yet\./);
  assert.match(cards({ ...FILE, metrics: { 'posthog.impact.credit_used_usd': FILE.metrics['posthog.impact.credit_used_usd'] } }, TODAY), /data-state="empty"/);
  for (const bad of [null, undefined, 'text', {}, { ...FILE, version: '2.0' }]) {
    const html = cards(bad, TODAY);
    assert.match(html, /<p class="ff-note" data-state="error" role="status">Numbers: could not load<\/p>/, JSON.stringify(bad));
    assert.doesNotMatch(markup(html), /ff-card/);
  }
});

test('the section draws every group from the file, usage first as in the drawing, with the floor marked', () => {
  const html = section(FILE, TODAY);
  assert.deepEqual([...html.matchAll(/aria-label="(Impact|Adoption|Usage)"/g)].map((m) => m[1]), ['Usage', 'Adoption', 'Impact']);
  assert.deepEqual(labels(html), ['Daily reports', 'Pull requests', 'Installs reporting', 'Unique users', 'Credit used (USD)', 'Outcomes done', 'Tickets done']);
  assert.match(html, /<li class="ff-stat" data-floor><p class="ff-stat__value"><span class="ff-mark">at least<\/span>100<\/p>/);
  assert.doesNotMatch(markup(html), /&lt;/, 'the mark is a word, not the file\'s own sign');
  assert.equal((markup(html).match(/data-floor/g) ?? []).length, 1, 'only the floor is marked');
  assert.match(html, /<div class="ff-scope ff-section">/);
  assert.deepEqual([...section(FILE, TODAY, { order: 'impact' }).matchAll(/ff-group__title">(\w+)</g)].map((m) => m[1]), ['Impact', 'Usage', 'Adoption']);
});

test('the section leaves out a group with no fresh number, and says so for an empty, stale or unreadable file', () => {
  assert.doesNotMatch(markup(section(aged(FILE, 'posthog.usage'), TODAY)), /Usage/);
  assert.match(section(aged(FILE, 'posthog'), TODAY), /data-state="stale">Numbers not updated since <time datetime="2027-01-01">Jan 1, 2027<\/time>\./);
  assert.match(section({ ...aged(FILE, 'posthog'), generated: undefined }, TODAY), /data-state="stale">Numbers not updated\.<\/p>/, 'no date when the file gives none');
  assert.match(section({ ...FILE, metrics: {} }, TODAY), /data-state="empty">No numbers yet\./);
  assert.match(section(null, TODAY), /data-state="error" role="status">Numbers: could not load/);
  assert.doesNotMatch(markup(section(null, TODAY)), /ff-stat|ff-group/);
});

test('the style controls are data attributes on the root, and a value that is not one is dropped', () => {
  const html = cards(FILE, TODAY, { theme: 'dark', density: 'roomy', layout: 'list', align: 'center' });
  assert.match(html, /<div class="ff-scope" data-theme="dark" data-density="roomy" data-layout="list" data-align="center">/);
  assert.match(section(FILE, TODAY, { theme: 'custom', density: 'compact' }), /<div class="ff-scope ff-section" data-theme="custom" data-density="compact">/);
  assert.match(cards(FILE, TODAY, { theme: '"><script>', density: 'huge' }), /<div class="ff-scope">/);
});

test('the mark takes the accent colour of its number at full opacity and the section has no padding of its own', () => {
  const css = section(FILE, TODAY).match(/<style>([^]*?)<\/style>/)[1];
  assert.doesNotMatch(css, /\.ff-mark\{[^}]*color:/);
  assert.doesNotMatch(css, /\.ff-mark\{[^}]*opacity/);
  assert.match(css, /\.ff-stat\[data-floor\] \.ff-stat__value\{color:var\(--ff-accent\)/);
  assert.match(css, /\.ff-section\{[^}]*gap:calc\(var\(--ff-gap\) \* 2\)\}/);
});

test('the root paints no panel of its own: no background, no radius, no padding', () => {
  const css = /<style>(.*?)<\/style>/s.exec(section(FILE, TODAY))[1];
  const scope = /\.ff-scope\{([^}]*)\}/.exec(css)[1];
  assert.doesNotMatch(scope, /(^|;)(background|border-radius|padding)/);
});

test('the style reads the bar\'s four properties and the new size properties, each with a fallback', () => {
  const css = /<style>(.*?)<\/style>/s.exec(cards(FILE, TODAY))[1];
  for (const name of ['surface', 'ink', 'accent', 'line']) assert.match(css, new RegExp(`--footfall-${name},`), name);
  for (const name of ['gap', 'radius', 'pad', 'value-size', 'card-min']) assert.match(css, new RegExp(`--ff-${name}:var\\(--footfall-${name},`), name);
  assert.match(css, /border:1px solid var\(--ff-line\);border-radius:var\(--ff-radius\)/);
});

test('what a number says is escaped', () => {
  const file = { ...FILE, metrics: { 'posthog.impact.a': { ...FILE.metrics['posthog.impact.tickets_done'], display: '<b>1</b>', label: '<i>x</i>' } } };
  for (const html of [cards(file, TODAY), section(file, TODAY)]) {
    assert.doesNotMatch(html, /<b>|<i>/);
    assert.match(html, /&lt;b&gt;1&lt;\/b&gt;/);
  }
});
