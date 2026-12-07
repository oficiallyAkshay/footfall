// Presets: the shape of the repository picks which metrics the bar shows and in what order. The seven preset files sit
// beside this module. Detection reads the checked-out files only, never the network. src/contract/adapter.md states the rules.

import fs from 'node:fs';
import path from 'node:path';
import { createFileReader } from '../core/files.js';

export const SHAPES = Object.freeze(['library', 'skill', 'github-action', 'prompt-pack', 'template', 'cli', 'custom']);
export const REGISTRY_SOURCE = 'footfall-package';
const PRESETS = Object.fromEntries(SHAPES.map((s) => [s, JSON.parse(fs.readFileSync(new URL(`./${s}.json`, import.meta.url), 'utf8'))]));

const listed = (shape) => PRESETS[shape].groups.flatMap((g) => g.metrics);

export const presetShowAt = (shape, metric) => PRESETS[shape].show_at[metric];

// The sections of a TOML file with the raw text of each key: enough to read a name and to see a scripts table.
function toml(text) {
  // No prototype: a section or key named __proto__ is an ordinary name.
  const out = Object.create(null);
  let section = '';
  out[section] = Object.create(null);
  for (const line of text.split('\n')) {
    const head = /^\s*\[\[?\s*([^\]]+?)\s*\]\]?\s*(#.*)?$/.exec(line);
    if (head) {
      section = head[1];
      out[section] ??= Object.create(null);
      continue;
    }
    const pair = /^\s*["']?([\w.-]+)["']?\s*=\s*(.*)$/.exec(line);
    if (pair) out[section][pair[1]] ??= pair[2];
  }
  return out;
}
const quoted = (raw) => /^(["'])([^"']+)\1/.exec(raw ?? '')?.[2];

// One reader per manifest kind: the registry it publishes to, and what the manifest says.
const MANIFESTS = [
  ['package.json', 'npmjs.org', (text) => {
    const p = JSON.parse(text);
    return { name: p.name, private: p.private === true, cli: Object.keys(p.bin ?? {}).length > 0 };
  }],
  ['pyproject.toml', 'pypi.org', (text) => {
    const t = toml(text);
    const scripts = ['project.scripts', 'project.gui-scripts', 'tool.poetry.scripts'].some((s) => Object.keys(t[s] ?? {}).length > 0);
    return { name: quoted(t.project?.name) ?? quoted(t['tool.poetry']?.name), private: false, cli: scripts };
  }],
  ['Cargo.toml', 'crates.io', (text, exists) => {
    const t = toml(text);
    return { name: quoted(t.package?.name), private: t.package?.publish?.startsWith('false') === true, cli: Boolean(t.bin) || exists('src/main.rs') };
  }],
];

// The manifests that name a package. A file that cannot be read or parsed names none.
async function manifests(root) {
  const files = createFileReader(root);
  const exists = (rel) => fs.existsSync(path.join(root, rel));
  const out = [];
  for (const [file, registry, read] of MANIFESTS) {
    try {
      // A byte-order mark and Windows line endings are how some editors save the same manifest.
      const m = read((await files.readText(file)).replace(/^﻿/, '').replaceAll('\r\n', '\n'), exists);
      if (typeof m.name === 'string' && m.name) out.push({ file, registry, ...m });
    } catch {
      // absent, outside the repository or not parseable: no package from this file
    }
  }
  return out;
}

const dirEntries = (dir) => {
  try {
    return fs.readdirSync(dir);
  } catch {
    return [];
  }
};

// { shape, reason, pkg }: `pkg` is the published package ({ registry, name }) or undefined. `override` is the config key `shape`.
export async function detectShape(root, override) {
  const found = await manifests(root);
  const published = found.find((m) => !m.private);
  const pkg = published && { registry: published.registry, name: published.name };
  const is = (shape, reason) => ({ shape, reason, pkg });
  if (override) return is(override, 'set in the config');
  const has = (rel) => fs.existsSync(path.join(root, rel));
  const first = (names) => names.find(has);
  const action = first(['action.yml', 'action.yaml']);
  if (action) return is('github-action', action);
  const marker = first(['cookiecutter.json', 'copier.yml', 'copier.yaml']);
  if (marker) return is('template', marker);
  // A private manifest counts only when it declares a command: a private one without is tooling or a website.
  const manifest = published ?? found.find((m) => m.cli);
  if (manifest) return is(manifest.cli ? 'cli' : 'library', manifest.file);
  const skill = has('SKILL.md') || dirEntries(path.join(root, 'skills')).some((d) => has(path.join('skills', d, 'SKILL.md')));
  const prompts = dirEntries(path.join(root, 'prompts')).length > 0;
  if (skill && prompts) return is('custom', 'both a skill file and a prompts folder');
  if (skill) return is('skill', 'a skill file');
  if (prompts) return is('prompt-pack', 'a prompts folder');
  return is('custom', 'no file names a shape');
}

// The ecosyste.ms source a published package adds to a library or command-line tool, unless the config has its own.
export function registrySource({ shape, pkg }, repository, sources) {
  if (!pkg || !listed(shape).includes('package.downloads')) return undefined;
  if (sources.some((s) => s.adapter === 'ecosystems' || s.id === REGISTRY_SOURCE)) return undefined;
  return { id: REGISTRY_SOURCE, adapter: 'ecosystems', config: { registry: pkg.registry, package: pkg.name, repository } };
}

// The display order and the bar's filter for one run's numbers. A JSON source and an adapter loaded by path are the
// maker's own, so their metrics are always on the bar; the custom shape hides nothing.
export function arrange({ shape = 'custom', order = [], sources = [] }) {
  // The json group stands for the metrics of the config's json sources, in config order.
  const own = sources.filter((s) => s.adapter === 'json').map((s) => s.config.metric);
  const ranked = [...new Set([...order, ...PRESETS[shape].groups.flatMap((g) => (g.source === 'json' ? own : g.metrics))])];
  const adapters = new Map(sources.map((s) => [s.id, s.adapter]));
  const known = new Set(listed(shape));
  return {
    hidden: (metric, source) => shape !== 'custom' && !known.has(metric) && ['github', 'clonometer', 'ecosystems'].includes(adapters.get(source)),
    // Real numbers (and labels) first, then floors; each part in the display order, then by name.
    compare([a, x], [b, y]) {
      const floor = (e) => Number(e.kind !== 'label' && e.display.startsWith('< '));
      const rank = (name) => (ranked.includes(name) ? ranked.indexOf(name) : ranked.length);
      return floor(x) - floor(y) || rank(a) - rank(b) || (a < b ? -1 : 1);
    },
  };
}
