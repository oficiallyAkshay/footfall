// The footer shape's pure function: the four fields, their floors, the credit switch and the escaping.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { footer, FLOORS } from '../../src/widget/footer.js';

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

test('the footer shows the fixed floor for a missing, stale or unshowable metric', () => {
  const html = footer(doc({ 'github.page_views': entry('640'), 'github.forks': entry('12', { as_of: '2026-10-01' }), 'github.stars': entry(undefined) }), TODAY, { repo: 'o/r' });
  assert.equal(field(html, 'Clones'), '&lt; 50');
  assert.equal(field(html, 'Views'), '640');
  assert.equal(field(html, 'Forks'), '&lt; 3', 'a stale metric falls back');
  assert.equal(stars(html), '&lt; 50', 'a metric with no display falls back');
});

test('the footer shows every floor for an unreadable file, never an empty footer', () => {
  assert.deepEqual(FLOORS, { clones: '< 50', views: '< 50', forks: '< 3', stars: '< 50' });
  for (const bad of [null, undefined, 'text', {}, doc(FULL.metrics, '2.0'), { version: '1.0', metrics: null }]) {
    const html = footer(bad, TODAY, { name: 'Example', repo: 'o/r' });
    assert.deepEqual([field(html, 'Clones'), field(html, 'Views'), field(html, 'Forks'), stars(html)], ['&lt; 50', '&lt; 50', '&lt; 3', '&lt; 50'], JSON.stringify(bad));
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
