// Syntax lint with no dependency: runs `node --check` on every .js and .mjs file under the given folders
// (default: src, test, site, scripts). A missing folder is skipped. Exits 1 if any file fails to parse.
// The checks run side by side, as many at once as the machine has cores.
import { existsSync, readdirSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";

const roots = process.argv.length > 2 ? process.argv.slice(2) : ["src", "test", "site", "scripts"];

const files = [];
for (const root of roots) {
  if (!existsSync(root)) continue;
  for (const entry of readdirSync(root, { recursive: true })) {
    if (/\.m?js$/.test(entry)) files.push(join(root, entry));
  }
}

const check = (file) => new Promise((resolve) => execFile(process.execPath, ["--check", file], { encoding: "utf8" }, (error, _, stderr) => resolve(error && (stderr || `${file}: node --check exited ${error.code}`))));
const queue = files.sort();
const errors = new Array(queue.length);
let next = 0;
const worker = async () => {
  while (next < queue.length) {
    const i = next++;
    errors[i] = await check(queue[i]);
  }
};
await Promise.all(Array.from({ length: availableParallelism() }, worker));
const failed = errors.filter(Boolean);
for (const e of failed) console.error(e);
console.log(`lint: ${files.length} files checked, ${failed.length} failed`);
// With the default folders, knip then reports an unused file or export, as the repo-checks workflow does.
let knipFailed = false;
if (process.argv.length <= 2 && existsSync("knip.jsonc")) {
  const knip = join(import.meta.dirname, "..", "node_modules", ".bin", "knip");
  knipFailed = await new Promise((resolve) => execFile(knip, { encoding: "utf8" }, (error, out, err) => {
    if (error) console.error(out + err);
    resolve(Boolean(error));
  }));
}
process.exit(failed.length || knipFailed ? 1 : 0);
