// Feature strip-widget (enrich.json): the pure render function.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { render } from '../../src/widget/render.js';

const entry = (over = {}) => ({ display: '50', label: 'Stars', kind: 'count', exact: true, as_of: '2026-11-02', stale_after_days: 7, bound: 'exact', owner_excluded: false, source: 'gh', ...over });
const doc = (metrics, version = '1.0') => ({ version, generated: '2026-11-02', footfall_config: '1.0', sources: {}, metrics });
const TODAY = '2026-11-02';

test('widget shows floors and real numbers with their dates', () => {
  const html = render(doc({ 'github.stars': entry(), 'github.forks': entry({ display: '< 10', label: 'Forks', exact: false, as_of: '2026-11-01' }) }), TODAY, { showDate: true });
  assert.match(html, /Stars/);
  assert.match(html, /<strong>50<\/strong>/);
  assert.match(html, /datetime="2026-11-02"/);
  assert.match(html, /Forks/);
  assert.match(html, /<strong>&lt; 10<\/strong>/);
  assert.match(html, /datetime="2026-11-01"/);
});

test('widget hides stale', () => {
  const metrics = { 'a.old': entry({ label: 'Old', as_of: '2026-10-25' }), 'a.edge': entry({ label: 'Edge', as_of: '2026-10-26' }) };
  const html = render(doc(metrics), TODAY);
  assert.doesNotMatch(html, /Old/);
  assert.match(html, /Edge/);
  assert.equal(render(doc({}), TODAY), '', 'a file with no metric gives nothing');
});

test('widget shows a stale line with the generated date when every metric has aged out', () => {
  const metrics = { 'a.old': entry({ label: 'Old', as_of: '2026-10-01' }), 'a.older': entry({ label: 'Older', as_of: '2026-09-01' }), 'a.gone': entry({ hidden: true }) };
  const html = render({ ...doc(metrics), generated: '2026-10-01' }, TODAY);
  assert.match(html, /^<style>.*<\/style><ul class="footfall ff-auto"><li class="stale">Numbers not updated since 2026-10-01\.<\/li><\/ul>$/s);
  assert.doesNotMatch(html, /Old|<strong>/, 'no stale number shows');
  assert.match(render({ ...doc(metrics), generated: '<b>' }, TODAY), /since &lt;b&gt;\./, 'the date is escaped');
  assert.match(render({ ...doc(metrics), generated: undefined }, TODAY), /<li class="stale">Numbers not updated\.<\/li>/, 'no generated date: the line without one');
  assert.equal(render(doc({ 'a.gone': entry({ hidden: true, as_of: '2026-10-01' }) }), TODAY), '', 'a file of hidden metrics only gives nothing');
});

test('widget ignores unknown schema', () => {
  const metrics = { 'a.b': entry() };
  for (const version of ['2.0', '0.9', '1', '', null, 1]) assert.equal(render(doc(metrics, version), TODAY), '', String(version));
  assert.equal(render({ ...doc(metrics), version: undefined }, TODAY), '', 'a missing version');
  for (const bad of [null, undefined, 'text', 5, [], {}, { version: '1.0' }, { version: '1.0', metrics: null }]) assert.equal(render(bad, TODAY), '', JSON.stringify(bad));
  assert.match(render(doc(metrics, '1.7'), TODAY), /Stars/, 'a higher minor is accepted');
});

test('widget skips an entry it cannot show and escapes what it prints', () => {
  const metrics = { 'a.null': null, 'a.nodisplay': entry({ display: undefined }), 'a.nodate': entry({ as_of: undefined }), 'a.xss': entry({ label: '<img src=x onerror=alert(1)>', display: '"5"' }) };
  const html = render(doc(metrics), TODAY);
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(html, /&quot;5&quot;/);
  assert.equal((html.match(/<li>/g) ?? []).length, 1);
});


const strip = (html) => html.replace(/<style>.*?<\/style>/s, '').replace(/ ff-(light|dark|custom|auto)/, '');
const style = (html) => /<style>(.*?)<\/style>/s.exec(html)[1];
const SAMPLE = doc({ 'a.b': entry(), 'a.c': entry({ display: '< 10', label: 'Forks', exact: false }) });

test('the three themes render the same markup with different tokens', () => {
  const light = render(SAMPLE, TODAY, { theme: 'light' });
  const dark = render(SAMPLE, TODAY, { theme: 'dark' });
  const custom = render(SAMPLE, TODAY, { theme: 'custom' });
  assert.equal(strip(dark), strip(light));
  assert.equal(strip(custom), strip(light));
  assert.notEqual(style(dark), style(light));
  assert.notEqual(style(custom), style(light));
  assert.notEqual(style(custom), style(dark));
  assert.match(style(dark), /--ff-surface:var\(--footfall-surface,#141414\)/);
  assert.match(style(light), /--ff-surface:var\(--footfall-surface,#ffffff\)/);
});

test('with no theme the bar follows the page colour scheme', () => {
  const html = render(SAMPLE, TODAY);
  assert.equal(strip(html), strip(render(SAMPLE, TODAY, { theme: 'light' })));
  assert.match(style(html), /@media \(prefers-color-scheme:dark\)/);
  assert.doesNotMatch(style(render(SAMPLE, TODAY, { theme: 'dark' })), /prefers-color-scheme/);
});

test('the four custom properties override the defaults in every theme', () => {
  for (const theme of [undefined, 'light', 'dark', 'custom']) {
    const css = style(render(SAMPLE, TODAY, { theme }));
    for (const name of ['surface', 'ink', 'accent', 'line']) assert.match(css, new RegExp(`--ff-${name}:var\\(--footfall-${name},`), `${theme} ${name}`);
  }
});

test('a floor shows in the accent colour and a real number does not', () => {
  const html = render(SAMPLE, TODAY);
  assert.match(html, /<li class="floor"><strong>&lt; 10<\/strong>/);
  assert.match(html, /<li><strong>50<\/strong>/);
  assert.match(style(html), /\.footfall \.floor strong\{color:var\(--ff-accent\)\}/);
  assert.doesNotMatch(render(doc({ 'a.l': entry({ kind: 'label', display: '< v2' }) }), TODAY), /class="floor"/);
});

test('a metric shows its value over its label, and no date unless asked for', () => {
  assert.match(render(SAMPLE, TODAY), /<li><strong>50<\/strong><span>Stars<\/span><\/li>/);
  assert.doesNotMatch(render(SAMPLE, TODAY), /<time/);
  assert.match(render(SAMPLE, TODAY, { showDate: true }), /<span>Stars<\/span><time datetime="2026-11-02">/);
});

// Live shape: the numbers file of this repository's footfall branch, captured on 2026-12-22. Its labels are the metric names,
// so the bar names each from its metric alone: the contract holds no built-in label.
const LIVE = JSON.parse(fs.readFileSync(new URL('../fixtures/footfall-numbers.json', import.meta.url), 'utf8'));

test('the bar drawn from this repository\'s numbers file shows plain names, with no dot or underscore in any label', () => {
  const labels = [...strip(render(LIVE, LIVE.generated)).matchAll(/<span>([^<]*)<\/span>/g)].map((m) => m[1]);
  assert.equal(labels.length, Object.values(LIVE.metrics).filter((m) => !m.hidden).length);
  for (const label of labels) assert.doesNotMatch(label, /[._]/, label);
  assert.deepEqual(labels, ['Clones', 'Unique cloners', 'References', 'Page views', 'Unique visitors']);
});

test('a label the owner set shows as written; a missing one shows the plain name', () => {
  assert.match(render(doc({ 'github.stars': entry({ label: 'Stargazers' }) }), TODAY), /<span>Stargazers<\/span>/);
  assert.match(render(doc({ 'custom.weekly_signups': entry({ label: undefined }) }), TODAY), /<span>Weekly signups<\/span>/);
});
