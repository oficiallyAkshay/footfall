// The page shell is load-tested with a stub DOM object. Only the pure render function is tested in depth.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mount } from '../../src/widget/shell.js';

const numbers = { version: '1.0', metrics: { 'a.b': { display: '50', label: 'Stars', as_of: '2026-11-02', stale_after_days: 7 } } };
const stubDoc = (dataset) => {
  const el = { dataset, innerHTML: '' };
  return { el, doc: { querySelectorAll: (sel) => (sel === '[data-footfall]' && dataset ? [el] : []) } };
};
const stubFetch = (body, ok = true) => {
  const urls = [];
  const fetch = async (url) => {
    urls.push(url);
    return { ok, text: async () => JSON.stringify(body) };
  };
  fetch.urls = urls;
  return fetch;
};

test('the shell loads in node without a page and mounts on a stub document', async () => {
  const { el, doc } = stubDoc({ repo: 'o/r' });
  const fetch = stubFetch(numbers);
  await mount(doc, fetch, '2026-11-02');
  assert.deepEqual(fetch.urls, ['https://raw.githubusercontent.com/o/r/footfall/footfall.numbers.json']);
  assert.match(el.innerHTML, /Stars/);
});

test('the address is configurable: a full address, or a repository and a branch', async () => {
  const full = stubDoc({ address: 'https://example.com/n.json' });
  const f1 = stubFetch(numbers);
  await mount(full.doc, f1, '2026-11-02');
  assert.deepEqual(f1.urls, ['https://example.com/n.json']);
  const other = stubDoc({ repo: 'o/r', branch: 'numbers' });
  const f2 = stubFetch(numbers);
  await mount(other.doc, f2, '2026-11-02');
  assert.deepEqual(f2.urls, ['https://raw.githubusercontent.com/o/r/numbers/footfall.numbers.json']);
});

test('the shell passes the theme and the date switch to the bar', async () => {
  const plain = stubDoc({ repo: 'o/r' });
  await mount(plain.doc, stubFetch(numbers), '2026-11-02');
  assert.doesNotMatch(plain.el.innerHTML, /<time/);
  assert.match(plain.el.innerHTML, /prefers-color-scheme/);
  const dressed = stubDoc({ repo: 'o/r', theme: 'dark', showDate: '' });
  await mount(dressed.doc, stubFetch(numbers), '2026-11-02');
  assert.match(dressed.el.innerHTML, /<time datetime="2026-11-02">/);
  assert.match(dressed.el.innerHTML, /#141414/);
  assert.doesNotMatch(dressed.el.innerHTML, /prefers-color-scheme/);
});

test('the shell shows nothing on an unknown schema, a failed answer or a network failure, and does nothing without its element', async () => {
  const a = stubDoc({ repo: 'o/r' });
  await mount(a.doc, stubFetch({ ...numbers, version: '2.0' }), '2026-11-02');
  assert.equal(a.el.innerHTML, '');
  const b = stubDoc({ repo: 'o/r' });
  await mount(b.doc, stubFetch(numbers, false), '2026-11-02');
  assert.equal(b.el.innerHTML, '');
  const c = stubDoc({ repo: 'o/r' });
  await mount(c.doc, async () => { throw new Error('offline'); }, '2026-11-02');
  assert.equal(c.el.innerHTML, '');
  const none = stubFetch(numbers);
  await mount(stubDoc(null).doc, none, '2026-11-02');
  assert.deepEqual(none.urls, []);
});

test('data-shape="footer" draws the footer with the real numbers, and "could not load" when the file cannot be read', async () => {
  const real = stubDoc({ repo: 'o/r', shape: 'footer', name: 'Example' });
  await mount(real.doc, stubFetch({ version: '1.0', metrics: { 'github.forks': { display: '12', as_of: '2026-11-02', stale_after_days: 7 } } }), '2026-11-02');
  assert.match(real.el.innerHTML, /<div class="footfall-footer">/);
  assert.match(real.el.innerHTML, /<span class="k-n">Example<\/span>/);
  assert.match(real.el.innerHTML, /<dt>Forks<\/dt><dd>12<\/dd>/);
  assert.doesNotMatch(real.el.innerHTML, /<dt>Clones<\/dt>/, 'a metric the file left out shows no floor');
  for (const fetch of [stubFetch(numbers, false), async () => { throw new Error('offline'); }]) {
    const down = stubDoc({ repo: 'o/r', shape: 'footer' });
    await mount(down.doc, fetch, '2026-11-02');
    assert.match(down.el.innerHTML, /Numbers: could not load/);
    assert.doesNotMatch(down.el.innerHTML, /&lt; 50|&lt; 3|<dd>/);
  }
});

test('the footer shows the credit by default and data-credit="off" hides it', async () => {
  const on = stubDoc({ repo: 'o/r', shape: 'footer' });
  await mount(on.doc, stubFetch(numbers), '2026-11-02');
  assert.match(on.el.innerHTML, /Powered by/);
  const off = stubDoc({ repo: 'o/r', shape: 'footer', credit: 'off' });
  await mount(off.doc, stubFetch(numbers), '2026-11-02');
  assert.doesNotMatch(off.el.innerHTML, /Powered by/);
  assert.match(off.el.innerHTML, /k-star/);
});

test('every footfall element on the page draws: a strip and a footer together', async () => {
  const bar = { dataset: { repo: 'o/r' }, innerHTML: '' };
  const foot = { dataset: { repo: 'o/r', shape: 'footer', name: 'Example' }, innerHTML: '' };
  const doc = { querySelector: () => bar, querySelectorAll: (sel) => (sel === '[data-footfall]' ? [bar, foot] : []) };
  const fetch = stubFetch(numbers);
  await mount(doc, fetch, '2026-11-02');
  assert.match(bar.innerHTML, /Stars/);
  assert.match(foot.innerHTML, /<div class="footfall-footer">/);
  assert.equal(fetch.urls.length, 2);
});

test('a failed refetch leaves the previous totals in place', async () => {
  const { el, doc } = stubDoc({ repo: 'o/r' });
  await mount(doc, stubFetch(numbers), '2026-11-02');
  const filled = el.innerHTML;
  assert.match(filled, /Stars/);
  await mount(doc, stubFetch(numbers, false), '2026-11-02');
  assert.equal(el.innerHTML, filled);
  await mount(doc, async () => { throw new Error('offline'); }, '2026-11-02');
  assert.equal(el.innerHTML, filled);
});

const impact = { version: '1.0', metrics: {
  'posthog.usage.runs': { display: '9', label: 'Runs', as_of: '2026-11-02', stale_after_days: 7 },
  'posthog.impact.done': { display: '5', label: 'Done', as_of: '2026-11-02', stale_after_days: 7 },
} };

test('data-shape="cards" draws the impact cards with the style controls, the order and the limit', async () => {
  const { el, doc } = stubDoc({ repo: 'o/r', shape: 'cards', theme: 'dark', density: 'roomy', order: 'usage', limit: '1' });
  await mount(doc, stubFetch(impact), '2026-11-02');
  assert.match(el.innerHTML, /<div class="ff-scope" data-theme="dark" data-density="roomy">/);
  assert.match(el.innerHTML, /ff-card__label">Runs</);
  assert.doesNotMatch(el.innerHTML, /ff-card__label">Done</, 'the limit is one card');
  const plain = stubDoc({ repo: 'o/r', shape: 'cards' });
  await mount(plain.doc, stubFetch(impact), '2026-11-02');
  assert.match(plain.el.innerHTML, /ff-card__label">Done<.*ff-card__label">Runs</s, 'no limit and no order: impact first');
});

test('data-shape="section" draws every group, and both say "could not load" when the file cannot be read', async () => {
  const { el, doc } = stubDoc({ repo: 'o/r', shape: 'section', layout: 'list', align: 'center' });
  await mount(doc, stubFetch(impact), '2026-11-02');
  assert.match(el.innerHTML, /<div class="ff-scope ff-section" data-layout="list" data-align="center">/);
  assert.match(el.innerHTML, /aria-label="Usage".*aria-label="Impact"/s);
  for (const shape of ['cards', 'section']) {
    for (const fetch of [stubFetch(impact, false), async () => { throw new Error('offline'); }]) {
      const down = stubDoc({ repo: 'o/r', shape });
      await mount(down.doc, fetch, '2026-11-02');
      assert.match(down.el.innerHTML, /Numbers: could not load/, shape);
    }
  }
});
