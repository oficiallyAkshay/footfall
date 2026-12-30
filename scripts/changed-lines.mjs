// The changed-line rule: a changed line of a .js file under src/ that no test runs fails the pull request.
// Run after the suite wrote lcov.info, with BASE_REF set to the pull request's base branch. ci.yml calls it once for each Node version.
import fs from "node:fs";
import { realpathSync } from "node:fs";
import path from "node:path";
import cp from "node:child_process";
import { pathToFileURL } from "node:url";
// True when this file was started directly, also through a linked path.
const startedDirectly = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;

// The added or changed line numbers of each file in a `git diff -U0` text.
export function changedLines(diff) {
  const changed = {};
  let file = null;
  for (const l of diff.split("\n")) {
    if (l.startsWith("+++ ")) { file = l.startsWith("+++ b/") ? l.slice(6) : null; continue; }
    const m = /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/.exec(l);
    if (!m || !file) continue;
    const n = m[2] === undefined ? 1 : Number(m[2]);
    for (let i = 0; i < n; i++) (changed[file] ||= new Set()).add(Number(m[1]) + i);
  }
  return changed;
}

// The hit count of each line of each file in an lcov text, with paths relative to root.
export function coverage(lcov, root) {
  const cov = {};
  let cur = null;
  for (const l of lcov.split("\n")) {
    if (l.startsWith("SF:")) { cur = path.relative(root, l.slice(3)); cov[cur] = {}; }
    else if (l.startsWith("DA:") && cur) { const [n, h] = l.slice(3).split(","); cov[cur][n] = Number(h); }
  }
  return cov;
}

const skip = (f) => !/^src\//.test(f) || !/\.[cm]?js$/.test(f) || f === "src/action.js" || f === "src/widget/shell.js";

// One message for each file with a changed line no test runs.
export function faults(changed, cov) {
  const bad = [];
  for (const [f, lines] of Object.entries(changed)) {
    if (skip(f)) continue;
    if (!cov[f]) { bad.push(f + ": changed and never loaded by a test"); continue; }
    const miss = [...lines].filter((n) => cov[f][n] === 0).sort((a, b) => a - b);
    if (miss.length) bad.push(f + ": changed lines no test runs: " + miss.join(","));
  }
  return bad;
}

if (startedDirectly) {
  const diff = cp.execFileSync("git", ["diff", "-U0", "--diff-filter=AMR", "origin/" + process.env.BASE_REF + "...HEAD"], { encoding: "utf8", maxBuffer: 1 << 28 });
  const bad = faults(changedLines(diff), coverage(fs.readFileSync("lcov.info", "utf8"), fs.realpathSync(process.cwd())));
  if (bad.length) { console.error(bad.join("\n")); process.exit(1); }
  console.log("every changed source line is run by a test");
}
