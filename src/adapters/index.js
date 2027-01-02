// The built-in adapters, by id. The core knows no adapter by name: a caller hands this table to the loader and to `run`.
// An adapter module carries its id, its metrics, its `facts` (a label and a threshold for each metric) and, for a source
// that has a config of its own, a `check`.

import clonometer from './clonometer.js';
import ecosystems from './ecosystems.js';
import github from './github.js';
import json from './json.js';
import posthog from './posthog.js';

export const ADAPTERS = Object.freeze({ github, clonometer, json, ecosystems, posthog });
// The ids whose metrics a shape may hide: every built-in adapter but those that say `hideable: false`.
export const HIDEABLE = Object.freeze(Object.values(ADAPTERS).filter((a) => a.hideable !== false).map((a) => a.id));
// The facts of every built-in metric that has a fixed name.
export const FACTS = Object.freeze(Object.assign({}, ...Object.values(ADAPTERS).map((a) => (typeof a.facts === 'function' ? {} : a.facts))));
