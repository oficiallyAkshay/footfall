// Presets: the shape of the repository picks which metrics the bar shows and in what order. The seven preset files sit
// beside this module. Detection (in src/action.js) reads the checked-out files only, never the network. src/contract/adapter.md states the rules.

import fs from 'node:fs';
import { isFloor } from '../core/contract.js';
import { HIDEABLE } from '../adapters/index.js';

export const SHAPES = Object.freeze(['library', 'skill', 'github-action', 'prompt-pack', 'template', 'cli', 'custom']);
const PRESETS = Object.fromEntries(SHAPES.map((s) => [s, JSON.parse(fs.readFileSync(new URL(`./${s}.json`, import.meta.url), 'utf8'))]));

export const listed = (shape) => PRESETS[shape].groups.flatMap((g) => g.metrics);

// The display order and the bar's filter for one run's numbers. A JSON source and an adapter loaded by path are the
// maker's own, so their metrics are always on the bar; the custom shape hides nothing.
// `presets` maps a shape to its groups; the shipped files by default.
export function arrange({ shape = 'custom', order = [], sources = [] }, presets = PRESETS) {
  // The json group stands for the metrics of the config's json sources, in config order.
  const own = sources.filter((s) => s.adapter === 'json').map((s) => s.config.metric);
  const ranked = [...new Set([...order, ...presets[shape].groups.flatMap((g) => (g.source === 'json' ? own : g.metrics))])];
  const adapters = new Map(sources.map((s) => [s.id, s.adapter]));
  const known = new Set(presets[shape].groups.flatMap((g) => g.metrics));
  return {
    hidden: (metric, source) => shape !== 'custom' && !known.has(metric) && HIDEABLE.includes(adapters.get(source)),
    // Real numbers (and labels) first, then floors; each part in the display order, then by name.
    compare([a, x], [b, y]) {
      const floor = (e) => Number(e.kind !== 'label' && isFloor(e.display));
      const rank = (name) => (ranked.includes(name) ? ranked.indexOf(name) : ranked.length);
      return floor(x) - floor(y) || rank(a) - rank(b) || (a < b ? -1 : 1);
    },
  };
}
