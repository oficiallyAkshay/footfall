// The writer: reads and writes the numbers file and State on the store branch, and repairs State.
// `run` loads this module (or any object with readState and write) and calls readState(branch) then write(input).
// Store operations: readState, write, forgetFlip, resetState. The numbers file and State always go in one commit.
// Git is the store: the branch is read from `origin`, a commit is built without touching the working tree, and the push is
// never forced. The tip is fetched once per run (readState, forgetFlip and resetState fetch it; readNumbers and write reuse it)
// and again only after a refused push. A push that is not a fast-forward is retried once on the new tip; any other refusal,
// or a second one, fails the write (exit 3) with the first line git gave as the reason.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AdapterError, DEFAULT_STORE_BRANCH, NUMBERS_FILE, STATE_VERSION, parseNumbers } from '../core/contract.js';
import { buildNumbers, emptiedSources, parseState } from './build.js';
import { git as realGit } from './git.js';

export const STATE_FILE = 'footfall.state.json';
const BOT = 'footfall';
const IDENTITY = { GIT_AUTHOR_NAME: BOT, GIT_AUTHOR_EMAIL: `${BOT}@users.noreply.github.com`, GIT_COMMITTER_NAME: BOT, GIT_COMMITTER_EMAIL: `${BOT}@users.noreply.github.com` };
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
// The pending key is written only while it holds an entry, so a State with none stays { version, flips }.
const stateOf = ({ version, flips, pending }) => ({ version, flips, ...(pending && Object.keys(pending).length > 0 && { pending }) });
// A refusal git gives when the branch moved under the push: only this one is worth a retry on the new tip.
const RACE = /\((fetch first|non-fast-forward)\)/;
// The first line of git's error text that says why, with the credentials of any URL in it masked.
const reason = (e) => {
  const lines = String(e.stderr || e.message).split('\n').map((l) => l.trim()).filter((l) => l && !/^(To |Command failed)/.test(l));
  return (lines[0] ?? 'git gave no reason').replace(/:\/\/[^/@\s]+@/g, '://***@');
};

export function createWriter({ dir, git = realGit }) {
  const sh = (args, opts) => git(dir, args, opts);

  // The tip of each store branch as last fetched or pushed; null while the branch does not exist.
  const tips = new Map();
  async function tip(branch, fresh = false) {
    if (!fresh && tips.has(branch)) return tips.get(branch);
    let sha = null;
    if ((await sh(['ls-remote', '--heads', 'origin', `refs/heads/${branch}`])).trim()) {
      await sh(['fetch', '--quiet', '--no-tags', 'origin', `refs/heads/${branch}`]);
      sha = (await sh(['rev-parse', 'FETCH_HEAD'])).trim();
    }
    tips.set(branch, sha);
    return sha;
  }

  const file = async (commit, name) => (commit && (await sh(['ls-tree', '--name-only', commit, name])).trim() ? sh(['show', `${commit}:${name}`]) : null);

  // One commit that sets the files `filesOf(parent)` gives and keeps every other file of the branch.
  async function commit(branch, filesOf, message) {
    for (let attempt = 1; ; attempt++) {
      const parent = await tip(branch, attempt > 1);
      const files = await filesOf(parent);
      // The tree is built in a throwaway index, so the working tree and the real index stay untouched and a path may sit in a folder.
      const indexDir = fs.mkdtempSync(path.join(os.tmpdir(), 'footfall-index-'));
      const env = { GIT_INDEX_FILE: path.join(indexDir, 'index') };
      let tree;
      try {
        if (parent) await sh(['read-tree', parent], { env });
        const lines = [];
        for (const [name, text] of Object.entries(files)) lines.push(text === null ? `0 ${'0'.repeat(40)}\t${name}` : `100644 ${(await sh(['hash-object', '-w', '--stdin'], { input: text })).trim()}\t${name}`);
        await sh(['update-index', '--index-info'], { env, input: `${lines.join('\n')}\n` });
        tree = (await sh(['write-tree'], { env })).trim();
      } finally {
        fs.rmSync(indexDir, { recursive: true, force: true });
      }
      const sha = (await sh(['commit-tree', tree, ...(parent ? ['-p', parent] : []), '-m', message], { env: IDENTITY })).trim();
      try {
        await sh(['push', '--quiet', 'origin', `${sha}:refs/heads/${branch}`]);
        tips.set(branch, sha);
        return;
      } catch (e) {
        const race = RACE.test(String(e.stderr || e.message));
        if (attempt === 2 || !race) throw new Error(`the push to the store branch ${branch} was refused${race ? ' twice' : ''}: ${reason(e)}`);
      }
    }
  }

  return {
    // The previous State, or null on a first run. A State that cannot be read comes back without a version, so the run halts.
    async readState(branch = DEFAULT_STORE_BRANCH) {
      const text = await file(await tip(branch, true), STATE_FILE);
      return text === null ? null : parseState(text);
    },

    // The previous numbers file, or null when none can be read. `run` uses it to tell a first run from a later one.
    async readNumbers(branch = DEFAULT_STORE_BRANCH) {
      return parseNumbers(await file(await tip(branch), NUMBERS_FILE));
    },

    // Keeps from the previous numbers file of the commit's parent what State vouches for, and returns the skipped
    // sources that left no entry in the file it wrote.
    async write({ date, config, view, statuses, entries, state }) {
      const input = { date, config, view, statuses, entries, flips: state.flips };
      let emptied;
      await commit(config.store_branch, async (parent) => {
        const prior = parseNumbers(await file(parent, NUMBERS_FILE), date);
        emptied = emptiedSources(input, prior);
        return { [NUMBERS_FILE]: json(buildNumbers(input, prior)), [STATE_FILE]: json(stateOf(state)) };
      }, `Footfall numbers ${date}`);
      return emptied;
    },

    // Saves product files (a null text deletes the file) in one commit. `base` holds the text each file had in the clone
    // the files come from; a file the branch changed since then to a text other than the new one is a conflict and nothing is pushed.
    // Returns false when the branch already holds every file as given.
    async saveFiles(files, { branch, base = {}, message }) {
      let changed = false;
      await commit(branch, async (parent) => {
        const out = {};
        for (const [name, text] of Object.entries(files)) {
          const now = await file(parent, name);
          if (now === text) continue;
          if (now !== (base[name] ?? null)) throw new Error(`the commit conflicts with the moved branch: ${name}`);
          out[name] = text;
        }
        changed = Object.keys(out).length > 0;
        if (!changed) throw Object.assign(new Error('no change'), { noChange: true });
        return out;
      }, message).catch((e) => { if (!e.noChange) throw e; });
      return changed;
    },

    // Deletes the flip key of one metric. The next run drops its entry while the value is under its threshold.
    async forgetFlip(metric, { branch = DEFAULT_STORE_BRANCH } = {}) {
      const text = await file(await tip(branch, true), STATE_FILE);
      if (text === null) return { changed: false };
      const state = parseState(text);
      if (!state.version) throw new AdapterError('STATE_INVALID', 'State is unreadable or of another major; use resetState');
      if (!Object.hasOwn(state.flips, metric)) return { changed: false };
      const flips = { ...state.flips };
      delete flips[metric];
      await commit(branch, async () => ({ [STATE_FILE]: json(stateOf({ ...state, flips })) }), `Footfall: forget the flip of ${metric}`);
      return { changed: true };
    },

    // Replaces an unreadable or wrong State with an empty one. The numbers file stays, so the next run uses the two-run rule while that file is readable.
    async resetState({ branch = DEFAULT_STORE_BRANCH } = {}) {
      await tip(branch, true);
      await commit(branch, async () => ({ [STATE_FILE]: json({ version: STATE_VERSION, flips: {} }) }), 'Footfall: reset State');
    },
  };
}

// The default writer, for `run` without a `writer` option and for the two library repair functions.
// It works in the directory named by FOOTFALL_STORE_DIR and does nothing without it: a store is chosen on purpose.
function defaults() {
  const dir = process.env.FOOTFALL_STORE_DIR;
  if (!dir) throw new Error('no store: set FOOTFALL_STORE_DIR to a checkout of the repository, or pass a writer');
  return createWriter({ dir });
}

export const readState = async (...args) => defaults().readState(...args);
export const readNumbers = async (...args) => defaults().readNumbers(...args);
export const write = async (...args) => defaults().write(...args);
export const forgetFlip = async (...args) => defaults().forgetFlip(...args);
export const resetState = async (...args) => defaults().resetState(...args);
