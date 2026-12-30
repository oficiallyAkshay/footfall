// The totals script: adds the numbers files of the listed public repositories into site/totals.json (Option A of the totals decision).
// Reads each numbers file from the public store branch over https; sends nothing anywhere. Only a listed repository counts.
// A floor adds zero, so a total with a floored input is a lower bound: its display ends in "+" and it carries bound "lower". A total with no counted input shows the floor text of its inputs, or a bare cell, with no value. A total under its threshold is written as the floor only, with no value. Tests run it with a stub fetch.

import fs from 'node:fs';
import path from 'node:path';
import { FACTS } from './adapters/index.js';
import { DEFAULT_LEDGER_BRANCH, DEFAULT_STORE_BRANCH, EXIT, REPO_PATTERN, checkVersion, floorText, isFloor, isShown, isWholeNumber, parseNumbers, refusedStoreBranch, today as todayText } from './core/contract.js';
import { rawUrl } from './raw-url.js';
import { createClient } from './core/client.js';
import { createFileWriter } from './core/files.js';
import { escape } from './widget/render.js';

const TOTALS_VERSION = '1.0';
const COLLECTING = 'collecting';

// One row per total: its metric in the numbers file, its label, window and rule. `threshold` is the config key (a floor total).
export const TOTALS = Object.freeze([
  { key: 'repositories', label: 'Repositories', window: 'now', rule: 'repositories read with a fresh count, of {listed} listed in the totals config' },
  { key: 'clones_total', metric: 'clonometer.clones_total', label: 'Clones since tracking began', window: 'from the start of each ledger', rule: "sum of each ledger's total; includes CI and bot clones" },
  { key: 'clones_7d', metric: 'clonometer.clones_7d', label: 'Clones, last 7 days', window: 'last 7 days', rule: "sum of each ledger's last 7 days; includes CI and bot clones" },
  { key: 'unique_cloners', metric: 'clonometer.unique_cloners', label: 'Unique cloners, last 14 days', window: 'last 14 days', rule: 'per-repository sum, not de-duplicated' },
  { key: 'release_downloads', metric: 'github.release_downloads', label: 'Release downloads', window: 'all time', rule: 'sum of release asset download counts' },
  { key: 'releases', metric: 'github.releases', label: 'Releases', window: 'all time', rule: 'sum of release counts' },
  { key: 'contributors', metric: 'github.contributors', threshold: true, label: 'Contributors counted', window: 'all time', rule: 'per-repository sum, not de-duplicated; the owner and bots are left out' },
  { key: 'watchers', metric: 'github.watchers', threshold: true, label: 'Watchers counted', window: 'now', rule: 'sum of watchers; a repository under its own floor adds zero' },
  { key: 'page_views', metric: 'github.page_views', threshold: true, label: 'Page views counted, last 14 days', window: 'last 14 days', rule: 'sum of GitHub traffic page views; a repository under its own floor adds zero' },
  { key: 'stars', metric: 'github.stars', threshold: true, label: 'Stars counted', window: 'now', rule: 'sum of stars; a repository under its own floor adds zero' },
  { key: 'referenced_by', metric: 'github.references', threshold: true, label: 'Referenced by, counted', window: 'now', rule: 'code search hits outside the owner accounts; a lower bound; a repository under its own floor adds zero' },
]);

// A rule as the totals file states it: `{listed}` becomes the number of repositories the config lists.
export const ruleFor = (t, config) => t.rule.replace('{listed}', String(config.repositories.length));

// Returns { repositories, store_branch, thresholds } or throws an Error that says what is wrong.
export function loadTotalsConfig(raw) {
  if (!raw || typeof raw !== 'object' || !checkVersion(raw.version)) throw new Error('totals config version is missing, unreadable or of another major');
  const repos = raw.repositories;
  if (!Array.isArray(repos) || repos.length === 0 || repos.some((r) => !REPO_PATTERN.test(r)) || new Set(repos).size !== repos.length) {
    throw new Error('repositories must be a non-empty list of unique owner/name');
  }
  const thresholds = Object.fromEntries(TOTALS.filter((t) => t.threshold).map((t) => [t.key, FACTS[t.metric].show_at]));
  for (const [key, v] of Object.entries(raw.thresholds ?? {})) {
    if (!Object.hasOwn(thresholds, key) || !isWholeNumber(v)) throw new Error(`threshold ${key} must be a whole number of 1 or more, for a total that has one`);
    thresholds[key] = v;
  }
  const store_branch = raw.store_branch ?? DEFAULT_STORE_BRANCH;
  if (refusedStoreBranch(store_branch, raw.clonometer_branch ?? DEFAULT_LEDGER_BRANCH)) throw new Error(`store_branch must not be ${store_branch}: main and the Clonometer branch are never a store branch`);
  return { repositories: repos, store_branch, thresholds };
}

const compact = (n) => (n >= 1e6 ? `${(Math.floor(n / 1e5) / 10).toFixed(1)}M` : n >= 1000 ? `${(Math.floor(n / 100) / 10).toFixed(1)}k` : String(n));

// An entry counts while it is a fresh count. A stale entry, or one with no usable date, is dropped.
const fresh = (file, metric, today) => {
  const e = file.metrics[metric];
  return e?.kind === 'count' && isShown(e, today) ? e : null;
};

// `files`: the parsed numbers files that were read. Returns the totals file.
export function sumTotals(files, config, today) {
  const totals = {};
  for (const t of TOTALS) {
    let sum = 0;
    let exact = true;
    let counted = 0; // inputs that gave a real number
    const floors = []; // floor texts of floored inputs
    if (!t.metric) {
      sum = files.filter((f) => TOTALS.some((x) => x.metric && fresh(f, x.metric, today))).length;
      counted = files.length;
    } else {
      for (const f of files) {
        const e = fresh(f, t.metric, today);
        if (!e) continue;
        if (/^\d+$/.test(e.display)) {
          sum += Number(e.display);
          counted += 1;
          if (e.bound === 'lower') exact = false;
        } else {
          floors.push(e.display); // a floor adds zero
          exact = false;
        }
      }
    }
    if (counted === 0 && t.metric) {
      // Nothing was counted: the floor text of the inputs, or a bare cell (label, window and rule only) when no input had the metric. Never exact, never a value.
      const bare = { label: t.label, window: t.window, rule: ruleFor(t, config) };
      totals[t.key] = floors.length ? { ...bare, display: floors[0], exact: false } : bare;
      continue;
    }
    const floor = t.threshold ? config.thresholds[t.key] : 0;
    const shown = sum >= floor; // a total with no threshold has floor 0 and always shows
    totals[t.key] = {
      label: t.label, window: t.window, rule: ruleFor(t, config),
      display: shown ? `${compact(sum)}${exact ? '' : '+'}` : floorText(floor), // a "+" marks a lower bound
      exact: shown && exact,
      ...(shown && !exact && { bound: 'lower' }),
      ...(shown && { value: sum }),
    };
  }
  return { version: TOTALS_VERSION, generated: today, totals };
}

// Writes each total's label, value and rule into its cells of the page, so they show with scripts off.
// The page script writes the same text again when it runs. A total with no value shows "collecting", as the script does.
export function fillPage(html, file) {
  const collecting = !Object.values(file.totals).some((x) => 'value' in x);
  let out = html.replace(/<div class="t" data-total="(\w+)"><dt><span><\/span> <span class="end"><span><\/span>(.*?)<\/dd><dd class="rule"><\/dd><\/div>/g, (whole, key, rest) => {
    const x = file.totals[key];
    if (!x || typeof x.label !== 'string' || typeof x.rule !== 'string') return whole;
    const words = x.label.split(' ');
    const last = words.pop();
    const svg = /<svg.*<\/svg>/.exec(rest)?.[0];
    if (svg === undefined) return whole; // no inline icon: keep the cell as it is
    const fl = collecting || x.display === undefined || isFloor(x.display);
    return `<div class="t" data-total="${key}"><dt><span>${escape(words.join(' '))}</span> <span class="end"><span>${escape(last)}</span> ${svg}</span></dt><dd${fl ? ' class="fl"' : ''}>${escape(collecting || x.display === undefined ? COLLECTING : x.display)}</dd><dd class="rule">${escape(x.rule)}</dd></div>`;
  });
  if (!collecting) out = out.replace(/(<p class="note basis") hidden>(.*?<span class="asof">)<\/span>/, `$1>$2${escape(file.generated)}</span>`);
  return out;
}

// A totals file as the page and the deploy read it: every total has a text label and rule, and a text display when it has a value.
// Returns the file, or null when it is not one.
export function parseTotals(raw) {
  const t = raw && typeof raw === 'object' ? raw.totals : null;
  if (!t || typeof t !== 'object' || typeof raw.generated !== 'string') return null;
  const ok = Object.values(t).every((x) => x && typeof x.label === 'string' && typeof x.rule === 'string' && (!('value' in x) || typeof x.display === 'string'));
  return ok ? raw : null;
}

async function readNumbers(repo, branch, http, today) {
  const res = await http.get(rawUrl(repo, branch));
  if (!res.ok) throw new Error(`answered ${res.status}`);
  const numbers = parseNumbers(await res.text(), today);
  if (!numbers) throw new Error('not a numbers file of this major');
  return numbers;
}

// Reads every listed repository; one that cannot be read is skipped and named in the log.
async function collectTotals(config, today, http, out) {
  const files = [];
  for (const repo of config.repositories) {
    try {
      files.push(await readNumbers(repo, config.store_branch, http, today));
    } catch (e) {
      out.log(`skipped ${repo}: ${e.message}`);
    }
  }
  return { files, totals: sumTotals(files, config, today) };
}

// Exit 0 written, 1 no repository could be read (nothing written, the last file stays), 2 the config is not valid.
// On exit 1 the job summary named by env.GITHUB_STEP_SUMMARY says the wall is unchanged and why.
export async function main({ cwd = process.cwd(), out = console, fetch: fetchFn = fetch, today = todayText(), env = {} } = {}) {
  let config;
  try {
    config = loadTotalsConfig(JSON.parse(fs.readFileSync(path.resolve(cwd, 'totals.config.json'), 'utf8')));
  } catch (e) {
    out.error(`::error::totals config: ${e.message}`);
    return EXIT.INVALID;
  }
  const writer = createFileWriter(cwd);
  const { files, totals } = await collectTotals(config, today, createClient({ hosts: ['raw.githubusercontent.com'], fetch: fetchFn, log: () => {} }), out);
  const page = path.resolve(cwd, 'site/index.html');
  if (files.length === 0) {
    // The committed totals file ships; its numbers still go into the built page.
    const kept = path.resolve(cwd, 'site/totals.json');
    if (fs.existsSync(page) && fs.existsSync(kept)) {
      let file = null;
      try {
        file = parseTotals(JSON.parse(fs.readFileSync(kept, 'utf8')));
      } catch { /* unreadable: the same as not a totals file */ }
      if (!file) {
        out.error('::error::site/totals.json is not a totals file; fix it or run the totals again');
        return EXIT.INVALID;
      }
      writer.writeText('site/index.html', fillPage(fs.readFileSync(page, 'utf8'), file));
      out.log('totals: no numbers file could be read (see the skipped lines above); site/index.html keeps the last filled totals of site/totals.json');
    }
    out.error('::error::no listed repository could be read; site/totals.json is unchanged');
    if (env.GITHUB_STEP_SUMMARY) {
      fs.appendFileSync(env.GITHUB_STEP_SUMMARY, `Totals: the wall is unchanged, because none of the ${config.repositories.length} listed repositories had a readable numbers file.\n`);
    }
    return EXIT.NOTHING;
  }
  writer.writeJson('site/totals.json', totals);
  if (fs.existsSync(page)) writer.writeText('site/index.html', fillPage(fs.readFileSync(page, 'utf8'), totals));
  out.log(`totals: ${files.length} of ${config.repositories.length} repositories read`);
  return EXIT.OK;
}
