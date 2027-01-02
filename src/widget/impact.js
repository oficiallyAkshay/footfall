// The impact cards and the default impact section: pure parts, the numbers file (or null when it could not be read) in, an HTML string out.
// They draw the metrics of the three groups a product file has, named <source>.<group>.<key> (posthog.impact.tickets_done): usage, adoption and impact.
// The cards show the few strongest numbers, group by group in the order the element sets (default impact, adoption, usage) and in file order inside a group
// (the file order is the config `order`); they skip a floor and a stale number. The section draws every group with its floors.
// Colours come from the bar's four properties (--footfall-surface, --footfall-ink, --footfall-accent, --footfall-line); size comes from --footfall-gap,
// --footfall-radius, --footfall-pad, --footfall-value-size and --footfall-card-min. The style controls are data attributes on the root: theme, density, layout, align.
// When the file cannot be read, has no number of a group, or every such number is stale, one line says so. Everything it prints is escaped.

import { defaultLabel, isFloor, isNumbersEntry, isNumbersFile, isShown } from '../core/contract.js';
import { escape } from './render.js';

const GROUPS = ['impact', 'adoption', 'usage'];
// The section reads like the drawing: usage, then adoption, then impact; the cards lead with impact.
const SECTION = ['usage', 'adoption', 'impact'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const TITLES = { impact: 'Impact', adoption: 'Adoption', usage: 'Usage' };
const GROUP_OF = /^[^.]+\.(usage|adoption|impact)\.[^.]+$/;
const CARDS = 4;
// The values each style control takes; any other value is ignored and leaves the default look.
const CONTROLS = { theme: ['light', 'dark', 'custom'], density: ['compact', 'roomy'], layout: ['list'], align: ['center'] };

const CSS = [
  '.ff-scope{--ff-surface:var(--footfall-surface,#fff);--ff-ink:var(--footfall-ink,#1a1a1a);--ff-accent:var(--footfall-accent,#b45309);--ff-line:var(--footfall-line,#e2e2e2);--ff-gap:var(--footfall-gap,12px);--ff-radius:var(--footfall-radius,8px);--ff-pad:var(--footfall-pad,12px 16px);--ff-value-size:var(--footfall-value-size,1.5rem);--ff-card-min:var(--footfall-card-min,8rem);box-sizing:border-box;color:var(--ff-ink);background:var(--ff-surface);border-radius:var(--ff-radius);font:14px/1.3 system-ui,sans-serif}',
  '.ff-scope *{box-sizing:inherit}',
  '@media (prefers-color-scheme:dark){.ff-scope:not([data-theme="light"]){--ff-surface:var(--footfall-surface,#141414);--ff-ink:var(--footfall-ink,#f2f2f2);--ff-accent:var(--footfall-accent,#fbbf24);--ff-line:var(--footfall-line,#2e2e2e)}}',
  '.ff-scope[data-theme="dark"]{--ff-surface:var(--footfall-surface,#141414);--ff-ink:var(--footfall-ink,#f2f2f2);--ff-accent:var(--footfall-accent,#fbbf24);--ff-line:var(--footfall-line,#2e2e2e)}',
  '.ff-scope[data-theme="custom"]{--ff-surface:var(--footfall-surface,transparent);--ff-ink:var(--footfall-ink,inherit);--ff-accent:var(--footfall-accent,inherit);--ff-line:var(--footfall-line,#8885)}',
  '.ff-scope[data-density="compact"]{--ff-gap:var(--footfall-gap,8px);--ff-pad:var(--footfall-pad,8px 12px);--ff-value-size:var(--footfall-value-size,1.25rem)}',
  '.ff-scope[data-density="roomy"]{--ff-gap:var(--footfall-gap,16px);--ff-pad:var(--footfall-pad,16px 20px);--ff-value-size:var(--footfall-value-size,1.75rem)}',
  '.ff-cards,.ff-group__list{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(var(--ff-card-min),100%),1fr));gap:var(--ff-gap);margin:0;padding:0;list-style:none}',
  '.ff-scope[data-layout="list"] .ff-cards,.ff-scope[data-layout="list"] .ff-group__list{grid-template-columns:1fr}',
  '.ff-scope[data-align="center"] .ff-card,.ff-scope[data-align="center"] .ff-stat{align-items:center;text-align:center}',
  '.ff-card,.ff-stat{display:flex;flex-direction:column;gap:2px;min-width:0;padding:var(--ff-pad);background:var(--ff-surface);border:1px solid var(--ff-line);border-radius:var(--ff-radius)}',
  '.ff-card__value,.ff-stat__value{margin:0;font-size:var(--ff-value-size);font-weight:600;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}',
  '.ff-card__label,.ff-stat__label{margin:0;font-size:.75rem;opacity:.7;overflow-wrap:anywhere}',
  '.ff-stat[data-floor] .ff-stat__value{color:var(--ff-accent)}',
  '.ff-section{display:flex;flex-direction:column;gap:calc(var(--ff-gap) * 2);padding:var(--ff-pad)}',
  '.ff-mark{margin-right:.25em;font-size:.75rem;font-weight:400;opacity:.85}',
  '.ff-group{display:flex;flex-direction:column;gap:var(--ff-gap);min-width:0}',
  '.ff-group__title{margin:0;font-size:.75rem;font-weight:600;letter-spacing:.04em;text-transform:uppercase;opacity:.7}',
  '.ff-note{margin:0;padding:var(--ff-pad);border:1px dashed var(--ff-line);border-radius:var(--ff-radius);font-size:.875rem}',
  '.ff-note[data-state="error"]{border-style:solid}',
  '@media (forced-colors:active){.ff-card,.ff-stat,.ff-note{border-color:CanvasText}}',
].join('');

// The groups in the order an element asks for ("usage,impact"); a group it leaves out follows in the default order, an unknown word is ignored.
const groupOrder = (text, fallback) => {
  const asked = String(text ?? '').split(',').map((w) => w.trim()).filter((w) => GROUPS.includes(w));
  return [...new Set([...asked, ...fallback])];
};

// The line for numbers that have all aged out: the run date as "Nov 1, 2026", or no date when the file gives none.
const staleNote = ({ generated }) => {
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(generated);
  const since = day ? ` since <time datetime="${generated}">${MONTHS[Number(day[2]) - 1]} ${Number(day[3])}, ${day[1]}</time>` : '';
  return note('stale', `Numbers not updated${since}.`);
};

const note = (state, text) => `<p class="ff-note" data-state="${state}"${state === 'error' ? ' role="status"' : ''}>${text}</p>`;

// The root element with the style controls the options carry, then the style block in front of it.
const root = (options, cls, inner) => {
  const attrs = Object.entries(CONTROLS).filter(([key, values]) => values.includes(options[key])).map(([key]) => ` data-${key}="${options[key]}"`).join('');
  return `<style>${CSS}</style><div class="ff-scope${cls}"${attrs}>${inner}</div>`;
};

// The one read: the numbers the three groups hold, with the line that stands in for them when there is none to draw.
function read(numbers, today) {
  if (!isNumbersFile(numbers)) return { line: note('error', 'Numbers: could not load') };
  const rows = Object.entries(numbers.metrics).flatMap(([name, m]) => {
    const group = GROUP_OF.exec(name)?.[1];
    if (!group || !isNumbersEntry(m)) return [];
    const label = m.label && m.label !== name ? m.label : defaultLabel(name);
    return [{ group, display: escape(m.display), number: escape(m.display.slice(2)), label: escape(label), floor: m.kind !== 'label' && isFloor(m.display), shown: isShown(m, today) }];
  });
  if (!rows.length) return { line: note('empty', 'No numbers yet.') };
  const live = rows.filter((r) => r.shown);
  return live.length ? { live } : { line: staleNote(numbers) };
}

// options.limit: how many cards, default 4. options.order: the groups, strongest first ("usage,impact"). options.theme, density, layout and align: the style controls.
export function cards(numbers, today, options = {}) {
  const { live, line } = read(numbers, today);
  const order = groupOrder(options.order, GROUPS);
  const limit = Number.isInteger(options.limit) && options.limit >= 1 ? options.limit : CARDS;
  const strong = (live ?? []).filter((r) => !r.floor).sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group)).slice(0, limit);
  const body = strong.length
    ? `<ul class="ff-cards" role="list" aria-label="Impact numbers">${strong.map((r) => `<li class="ff-card"><p class="ff-card__value">${r.display}</p><p class="ff-card__label">${r.label}</p></li>`).join('')}</ul>`
    : line ?? note('empty', 'No numbers yet.');
  return root(options, '', body);
}

// options.order: the order of the groups. A floor shows in the accent colour with the text mark "under" before its number. A group with no fresh number is left out.
export function section(numbers, today, options = {}) {
  const { live, line } = read(numbers, today);
  const group = (name) => {
    const stats = live.filter((r) => r.group === name).map((r) => `<li class="ff-stat"${r.floor ? ' data-floor' : ''}><p class="ff-stat__value">${r.floor ? `<span class="ff-mark">under</span>${r.number}` : r.display}</p><p class="ff-stat__label">${r.label}</p></li>`);
    return stats.length ? `<section class="ff-group" aria-label="${TITLES[name]}"><h3 class="ff-group__title">${TITLES[name]}</h3><ul class="ff-group__list" role="list">${stats.join('')}</ul></section>` : '';
  };
  return root(options, ' ff-section', line ?? groupOrder(options.order, SECTION).map(group).join(''));
}
