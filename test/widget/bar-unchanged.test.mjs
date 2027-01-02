// The impact cards and section add a look beside the bar and change nothing in it: the bar's themes, its markup and its four colour properties.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { render } from '../../src/widget/render.js';
import { css, themeClass } from '../../src/widget/themes.js';
import { cards, section } from '../../src/widget/impact.js';

const TODAY = '2027-01-01';
const entry = (display, over = {}) => ({ display, label: 'Stars', kind: 'count', as_of: TODAY, stale_after_days: 7, ...over });
const FILE = { version: '1.1', generated: TODAY, metrics: { 'github.stars': entry('88'), 'github.forks': entry('< 10', { label: 'Forks' }), 'posthog.impact.tickets_done': entry('5', { label: 'Tickets done' }) } };

test('the bar keeps its three themes, each reading the four colour properties first', () => {
  const palettes = { light: ['#ffffff', '#1a1a1a', '#b45309', '#e2e2e2'], dark: ['#141414', '#f2f2f2', '#fbbf24', '#2e2e2e'], custom: ['transparent', 'inherit', 'inherit', '#8885'] };
  for (const [theme, [surface, ink, accent, line]] of Object.entries(palettes)) {
    const out = css(theme);
    assert.match(out, new RegExp(`\\.footfall\\.ff-${theme}\\{--ff-surface:var\\(--footfall-surface,${surface}\\);--ff-ink:var\\(--footfall-ink,${ink}\\);--ff-accent:var\\(--footfall-accent,${accent}\\);--ff-line:var\\(--footfall-line,${line}\\)\\}`), theme);
    assert.equal(themeClass(theme), `ff-${theme}`);
  }
  assert.equal(themeClass(undefined), 'ff-auto');
  assert.match(css(undefined), /prefers-color-scheme:dark/);
});

test('the bar markup is the same with and without the new widgets: a value over its label, a floor in the accent colour', () => {
  const html = render(FILE, TODAY, { theme: 'dark' });
  assert.match(html, /<ul class="footfall ff-dark"><li><strong>88<\/strong><span>Stars<\/span><\/li><li class="floor"><strong>&lt; 10<\/strong><span>Forks<\/span><\/li><li><strong>5<\/strong><span>Tickets done<\/span><\/li><\/ul>$/);
  assert.match(html, /\.footfall \.floor strong\{color:var\(--ff-accent\)\}/);
});

test('the new style never names the bar\'s classes, and the bar style never names the new ones', () => {
  const impact = /<style>(.*?)<\/style>/s.exec(cards(FILE, TODAY))[1] + /<style>(.*?)<\/style>/s.exec(section(FILE, TODAY))[1];
  assert.doesNotMatch(impact, /\.footfall\b|\.ff-light|\.ff-dark|\.ff-auto/);
  assert.doesNotMatch(css('light') + css('dark') + css('custom') + css(), /ff-scope|ff-card|ff-stat/);
});
