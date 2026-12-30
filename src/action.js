// The Action script: runs `run` with the Action inputs, or one repair. Exempt from the changed-line rule in ci.
// Inputs (environment variables INPUT_*): config (path, default footfall.config.json), branch (overrides store_branch),
// repair (forget:<metric> or reset-state: runs once instead of the sources, exits 0 on success).
// Exit code: 0 ok, 1 nothing collected, 2 invalid input or state, 3 store failure, 4 published with hard failures.

import { readConfigFile } from './core/config-file.js';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ADAPTERS } from './adapters/index.js';
import { EXIT } from './core/contract.js';
import { createFileReader } from './core/files.js';
import { loadConfig } from './core/loader.js';
import { SHAPES, arrange, listed } from './presets/index.js';
import { createWriter } from './output/index.js';
import { run as runCore } from './run.js';

const REGISTRY_SOURCE = 'footfall-package';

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

// `run` with everything the core is not allowed to name: the adapters, the shapes, the shape of the repository and its arrange step.
export async function run(opts = {}) {
  const wired = { adapters: ADAPTERS, shapes: SHAPES, arrange, ...opts };
  try {
    const config = loadConfig(opts.config, { branch: opts.branch, shapes: SHAPES, adapters: ADAPTERS });
    const detected = await detectShape(opts.root ?? '.', config.shape);
    return runCore({ ...wired, detected, added: registrySource(detected, config.repository, config.sources) });
  } catch {
    return runCore(wired); // the core reports the bad config itself
  }
}

export async function main(env = process.env, cwd = process.cwd(), out = console) {
  const input = (name) => env[`INPUT_${name}`]?.trim() ?? '';
  const branch = input('BRANCH') || undefined;
  let raw;
  let config;
  try {
    raw = readConfigFile(cwd, input('CONFIG') || 'footfall.config.json');
    config = loadConfig(raw, { branch, shapes: SHAPES, adapters: ADAPTERS }); // the resolved store branch is checked against Clonometer's branch here
  } catch (e) {
    out.error(e.name === 'AdapterError' ? `::error::${e.code}: ${e.message}` : '::error::CONFIG_INVALID: the config file cannot be read');
    return EXIT.INVALID;
  }
  const writer = createWriter({ dir: cwd });
  const repair = input('REPAIR');
  if (repair) {
    const metric = /^forget:(.+)$/.exec(repair)?.[1];
    if (!metric && repair !== 'reset-state') {
      out.error('::error::repair must be forget:<metric> or reset-state');
      return EXIT.INVALID;
    }
    try {
      if (metric) await writer.forgetFlip(metric, { branch: config.store_branch });
      else await writer.resetState({ branch: config.store_branch });
    } catch (e) {
      out.error(`::error::${e.code ?? 'STORE_FAILED'}: ${e.message}`);
      return e.code === 'STATE_INVALID' ? EXIT.INVALID : EXIT.STORE;
    }
    out.log(`repair ${repair}: done`);
    return EXIT.OK;
  }
  const result = await run({ config: raw, branch, env, root: cwd, writer });
  for (const line of result.log) out.log(line);
  // Each warning also goes to the job summary, so a green run with a source that is not ok says so on its page.
  const warned = result.log.filter((l) => l.startsWith('::warning::')).map((l) => `- ${l.slice('::warning::'.length)}`);
  if (warned.length > 0 && env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, `Footfall: ${warned.length} source(s) not ok\n\n${warned.join('\n')}\n`);
  for (const s of result.statuses) if (s.hard) out.error(`::error::source ${s.id}: ${s.code}`);
  if (result.exit !== EXIT.OK) out.error(`::error::exit ${result.exit}`);
  return result.exit;
}

// True when this file was started directly, also through a linked path.
if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) process.exitCode = await main();
