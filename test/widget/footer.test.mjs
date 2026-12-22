// The footer shape's pure function: the four fields, the could-not-load line, the credit switch and the escaping.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { footer } from '../../src/widget/footer.js';
import { LIGHT, DARK } from '../../src/widget/themes.js';

const entry = (display, over = {}) => ({ display, label: 'x', kind: 'count', as_of: '2026-11-02', stale_after_days: 7, ...over });
const doc = (metrics, version = '1.0') => ({ version, generated: '2026-11-02', footfall_config: '1.0', sources: {}, metrics });
const TODAY = '2026-11-02';
const FULL = doc({
  'clonometer.clones_total': entry('1.2k'),
  'github.clones': entry('99'),
  'github.page_views': entry('640'),
  'github.forks': entry('12'),
  'github.stars': entry('88'),
});
const field = (html, word) => new RegExp(`<dt>${word}</dt><dd>(.*?)</dd>`).exec(html)?.[1];
const stars = (html) => /<em>.*?<\/svg>(.*?)<\/em>/s.exec(html)?.[1];

test('the footer draws its four fields from clones_total, page_views, forks and stars', () => {
  const html = footer(FULL, TODAY, { name: 'Example', repo: 'o/r' });
  assert.equal(field(html, 'Clones'), '1.2k', 'the all-time count, not the 14-day github.clones');
  assert.equal(field(html, 'Views'), '640');
  assert.equal(field(html, 'Forks'), '12');
  assert.equal(stars(html), '88');
  assert.match(html, /<span class="k-n">Example<\/span><span class="k-l">Free and open source<\/span>/);
  assert.match(html, /<a class="k-star" href="https:\/\/github\.com\/o\/r">/);
  assert.match(html, /^<style>.*\.footfall-footer.*--k-ink.*@media \(max-width:760px\).*<\/style><div class="footfall-footer">/s);
});

test('the footer shows a floor only when the file gives it, and leaves out a missing, stale or unshowable metric', () => {
  const html = footer(doc({ 'clonometer.clones_total': entry('< 50'), 'github.page_views': entry('640'), 'github.forks': entry('12', { as_of: '2026-10-01' }), 'github.stars': entry(undefined) }), TODAY, { repo: 'o/r' });
  assert.equal(field(html, 'Clones'), '&lt; 50', 'the floor the file gives');
  assert.equal(field(html, 'Views'), '640');
  assert.equal(field(html, 'Forks'), undefined, 'a stale metric is left out');
  assert.equal(stars(html), undefined, 'a metric with no display shows no star count');
  assert.match(html, /<a class="k-star" href="https:\/\/github\.com\/o\/r">/);
  assert.doesNotMatch(footer(doc({}), TODAY), /&lt; |could not load/, 'a readable file with no metric shows no floor and no error');
});

test('the footer shows "could not load" for an unreadable file, with no number and no star count', () => {
  for (const bad of [null, undefined, 'text', {}, doc(FULL.metrics, '2.0'), { version: '1.0', metrics: null }]) {
    const html = footer(bad, TODAY, { name: 'Example', repo: 'o/r' });
    assert.match(html, /Numbers: could not load/, JSON.stringify(bad));
    assert.doesNotMatch(html, /&lt; |<dd>|<em>/, JSON.stringify(bad));
    assert.match(html, /<span class="k-n">Example<\/span>/);
    assert.match(html, /<a class="k-star" href="https:\/\/github\.com\/o\/r">.*Star on GitHub<\/span><\/a>/s);
  }
});

test('the credit shows by default and credit false hides it', () => {
  assert.match(footer(FULL, TODAY, { repo: 'o/r' }), /<a class="k-pow" href="https:\/\/oficiallyakshay\.github\.io\/footfall\/">Powered by <svg class="k-wm"[^>]*aria-label="Footfall"/);
  assert.doesNotMatch(footer(FULL, TODAY, { repo: 'o/r', credit: false }), /k-pow"|Powered by/);
});

test('the footer escapes what it prints and has no star link without a repository', () => {
  const html = footer(doc({ 'github.stars': entry('<b>') }), TODAY, { name: '<img src=x>', repo: '"o/r' });
  assert.doesNotMatch(html, /<img|<b>/);
  assert.match(html, /&lt;img src=x&gt;/);
  assert.match(html, /href="https:\/\/github\.com\/&quot;o\/r"/);
  assert.match(footer(FULL, TODAY), /<a class="k-star">/);
  assert.match(footer(FULL, TODAY), /<span class="k-n"><\/span>/, 'no name gives an empty name, not "undefined"');
});

test('the footer shows a stale line with the generated date when every field has aged out', () => {
  const old = { as_of: '2026-10-01' };
  const stale = { ...doc({ 'clonometer.clones_total': entry('1.2k', old), 'github.page_views': entry('640', old), 'github.stars': entry('88', old) }), generated: '2026-10-01' };
  const html = footer(stale, TODAY, { name: 'Example', repo: 'o/r' });
  assert.match(html, /<p class="k-nums">Numbers not updated since 2026-10-01\.<\/p>/);
  assert.doesNotMatch(html, /<dd>|<em>|could not load/, 'no stale number and no star count');
  assert.doesNotMatch(footer(FULL, TODAY), /not updated/, 'a fresh file shows no stale line');
  assert.doesNotMatch(footer(doc({ 'github.clones': entry('99', old) }), TODAY), /not updated/, 'a stale metric the footer does not show is no stale line');
});

// WCAG relative luminance and contrast of two #rrggbb colours.
const lum = (rgb) => rgb.map((c) => (c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, share) => a.map((c, i) => c * share + b[i] * (1 - share));
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test('the credit text reads at 4.5:1 or more on the light and dark themes', () => {
  const css = /<style>(.*?)<\/style>/s.exec(footer(FULL, TODAY))[1];
  const share = Number(/--k-mute:color-mix\(in srgb,currentColor (\d+)%,transparent\)/.exec(css)[1]) / 100;
  const pow = /\.k-pow\{([^}]*)\}/.exec(css)[1];
  const opacity = Number(/opacity:([\d.]+)/.exec(pow)?.[1] ?? 1);
  assert.equal(opacity, 1, 'the credit sets no opacity below 1');
  assert.match(pow, /color:var\(--k-mute\)/);
  for (const [theme, { ink, surface }] of Object.entries({ light: LIGHT, dark: DARK })) {
    const bg = hex(surface);
    const text = mix(mix(hex(ink), bg, share), bg, opacity);
    assert.ok(ratio(text, bg) >= 4.5, `${theme}: ${ratio(text, bg).toFixed(2)}:1`);
  }
});
