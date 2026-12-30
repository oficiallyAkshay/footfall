// Presets: the shape of the repository picks which metrics the bar shows and in what order. The seven preset files sit
// beside this module. Detection (in src/action.js) reads the checked-out files only, never the network. src/contract/adapter.md states the rules.

import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isFloor } from '../core/contract.js';
import { HIDEABLE } from '../adapters/index.js';

const HERE = fileURLToPath(new URL('./', import.meta.url));

// Every preset file of a folder: { shape: { groups, rank, detect } }. A new preset is one new file; nothing else names it.
export async function loadPresets(dir = HERE) {
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.js') && f !== 'index.js').sort();
  const loaded = await Promise.all(files.map(async (f) => [f.slice(0, -3), await import(pathToFileURL(`${dir}/${f}`).href)]));
  return Object.fromEntries(loaded);
}

const PRESETS = await loadPresets();
export const SHAPES = Object.freeze(Object.keys(PRESETS));

// { shape, reason } from the first preset (lowest rank, then name) whose own rule holds for `facts` (what the checked-out files show).
export function detect(facts, presets = PRESETS) {
  const ordered = Object.entries(presets).sort(([a, x], [b, y]) => x.rank - y.rank || (a < b ? -1 : 1));
  for (const [shape, preset] of ordered) {
    const reason = preset.detect(facts);
    if (reason) return { shape, reason };
  }
  return undefined;
}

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
