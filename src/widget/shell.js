// The widget's page shell. Put <div data-footfall data-repo="owner/name"></div> on a page and load this file as a module.
// Its one address is configurable: data-address (a full address), or data-repo with an optional data-branch (default footfall)
// which gives the raw file on the store branch. It only reads: nothing is sent and no visitor is tracked.
// The pure parts are render.js (the strip) and footer.js (the footer); this file is exempt from the changed-line rule and is load-tested with a stub document.

import { DEFAULT_STORE_BRANCH, parseNumbers, rawUrl, today as todayText } from '../core/contract.js';
import { render } from './render.js';
import { footer } from './footer.js';
import { cards, section } from './impact.js';

// Also: data-theme (light, dark or custom; none follows the page's colour scheme) and data-show-date (any value prints the dates).
// data-shape="footer" draws the footer instead, with data-name (the product name) and data-credit="off" (no credit link);
// the footer says "Numbers: could not load" when the file cannot be read, where the strip shows nothing.
// data-shape="cards" draws the few strongest impact numbers as cards (data-limit, data-order) and data-shape="section" draws every group (data-order);
// both also read the style controls data-theme, data-density, data-layout and data-align, and say "Numbers: could not load" the same way.
export async function mount(doc, fetchFn, today) {
  await Promise.all([...doc.querySelectorAll('[data-footfall]')].map((el) => draw(el, fetchFn, today)));
}

// Each element on the page is drawn on its own, so a page can carry the strip and the footer together.
async function draw(el, fetchFn, today) {
  const { address, repo, branch = DEFAULT_STORE_BRANCH, theme, showDate, shape, name, credit, density, layout, align, order, limit } = el.dataset;
  const look = { theme, density, layout, align, order };
  const url = address ?? rawUrl(repo, branch);
  const html = shape === 'footer'
    ? (numbers) => footer(numbers, today, { name, repo, credit: credit !== 'off' })
    : shape === 'cards'
      ? (numbers) => cards(numbers, today, { ...look, limit: Number(limit) })
      : shape === 'section'
        ? (numbers) => section(numbers, today, look)
        : (numbers) => (numbers ? render(numbers, today, { theme, showDate: showDate !== undefined }) : '');
  try {
    const res = await fetchFn(url);
    if (!res.ok) return fail(el, html);
    const numbers = parseNumbers(await res.text(), today);
    el.innerHTML = html(numbers);
    el.dataset.footfallFilled = numbers ? 'yes' : '';
  } catch {
    fail(el, html);
  }
}

// A failed read leaves the last good totals in place; only an element that never held totals shows the empty or failed state.
function fail(el, html) {
  if (!el.dataset.footfallFilled) el.innerHTML = html(null);
}

if (typeof document !== 'undefined') mount(document, fetch, todayText());
