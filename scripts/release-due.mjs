// Decides whether a release is due: it is when a file the action loads (action.yml, src/action.js, src/run.js, src/products.js and five src/ folders) changed since the newest release tag.
// Prints `due=`, `tag=` and `next=` lines for $GITHUB_OUTPUT. Usage: node scripts/release-due.mjs [ref] (default HEAD).
// FORCE_VERSION (a start by hand) makes a release due at that version. The next version is the newest tag with its patch raised.
import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
// True when this file was started directly, also through a linked path.
const startedDirectly = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;

const TAG = /^v(\d+)\.(\d+)\.(\d+)$/;

// Release code is what users run: what action.yml loads (src/action.js and what it imports: src/run.js, src/products.js, which the
// posthog adapter imports, and the folders below) and src/widget/, which the README tells users to load or copy.
// src/totals.js and src/contract/ are never run by users.
const LOADED_FILES = new Set(["action.yml", "src/action.js", "src/run.js", "src/products.js"]);
const LOADED_FOLDERS = ["src/adapters/", "src/core/", "src/output/", "src/presets/", "src/widget/"];
export const runsForUsers = (file) => LOADED_FILES.has(file) || LOADED_FOLDERS.some((d) => file.startsWith(d));

export function newestTag(tags) {
  const key = (t) => TAG.exec(t).slice(1).map(Number);
  const cmp = (a, b) => key(a).reduce((d, n, i) => d || n - key(b)[i], 0);
  return tags.filter((t) => TAG.test(t)).sort(cmp).pop() ?? null;
}

export function nextVersion(tag) {
  if (!tag) return "v1.0.0";
  const [major, minor, patch] = TAG.exec(tag).slice(1).map(Number);
  return `v${major}.${minor}.${patch + 1}`;
}

export function decide({ cwd = ".", ref = "HEAD", force = "" } = {}) {
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" });
  const tag = newestTag(git("tag", "--list").split("\n").filter(Boolean));
  if (force) return { due: true, tag, next: force };
  if (!tag) return { due: true, tag, next: nextVersion(tag) };
  // A tag the commit does not hold means a later release already covers it: nothing is due here.
  try { git("merge-base", "--is-ancestor", tag, ref); } catch { return { due: false, tag, next: nextVersion(tag) }; }
  const due = git("diff", "--name-only", tag, ref).split("\n").some((f) => f && runsForUsers(f));
  return { due, tag, next: nextVersion(tag) };
}

if (startedDirectly) {
  const r = decide({ ref: process.argv[2] ?? "HEAD", force: process.env.FORCE_VERSION ?? "" });
  console.log(`due=${r.due}\ntag=${r.tag ?? ""}\nnext=${r.next}`);
}
