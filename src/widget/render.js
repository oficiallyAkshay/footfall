// The bar's pure part: the numbers file in, an HTML string out. No page, no network, no clock (the date comes in).
// It shows floors (in the accent colour) and real numbers, each as a value over its label, hides a metric older than its stale_after_days at view time,
// and shows nothing for a file of an unknown schema major. When every metric it could show is stale, it shows one line,
// "Numbers not updated since <generated>.", so a stopped daily run does not make the bar vanish with no cue. Everything it prints is escaped.

import { checkVersion, defaultLabel, isFloor } from '../core/contract.js';
import { isFresh } from '../core/flip.js';
import { css, themeClass } from './themes.js';

const ENTITY = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escape = (text) => String(text).replace(/[&<>"']/g, (c) => ENTITY[c]);

// options.theme: 'light', 'dark', 'custom' or none (follow the page's colour scheme); the markup is the same for all.
// options.showDate: print each metric's date; off unless asked for.
export function render(numbers, today, { theme, showDate = false } = {}) {
  if (!checkVersion(numbers?.version) || !numbers.metrics || typeof numbers.metrics !== 'object') return '';
  const shown = Object.entries(numbers.metrics).filter(([, m]) => m && typeof m.display === 'string' && !m.hidden);
  const items = shown
    .filter(([, m]) => isFresh(m.as_of, m.stale_after_days, today))
    .map(([name, m]) => {
      const floor = m.kind !== 'label' && isFloor(m.display);
      // A label equal to its metric name is the old default (a file written before the default labels): it shows the plain name too.
      const label = m.label && m.label !== name ? m.label : defaultLabel(name);
      const date = showDate ? `<time datetime="${escape(m.as_of)}">${escape(m.as_of)}</time>` : '';
      return `<li${floor ? ' class="floor"' : ''}><strong>${escape(m.display)}</strong><span>${escape(label)}</span>${date}</li>`;
    });
  if (!items.length && shown.length) items.push(`<li class="stale">${staleLine(numbers)}</li>`);
  return items.length ? `<style>${css(theme)}</style><ul class="footfall ${themeClass(theme)}">${items.join('')}</ul>` : '';
}

// The line the bar and the footer show when every metric they could show is stale.
export const staleLine = ({ generated }) => `Numbers not updated${typeof generated === 'string' ? ` since ${escape(generated)}` : ''}.`;
