// Syntax lint with no dependency: runs `node --check` on every .js and .mjs file under the given folders
// (default: src, test, site). A missing folder is skipped. Exits 1 if any file fails to parse.
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const roots = process.argv.length > 2 ? process.argv.slice(2) : ["src", "test", "site"];

const files = [];
for (const root of roots) {
  if (!existsSync(root)) continue;
  for (const entry of readdirSync(root, { recursive: true })) {
    if (/\.m?js$/.test(entry)) files.push(join(root, entry));
  }
}

let failed = 0;
for (const file of files.sort()) {
  const r = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" });
  if (r.status !== 0) {
    failed++;
    console.error(r.stderr || `${file}: node --check exited ${r.status}`);
  }
}
console.log(`lint: ${files.length} files checked, ${failed} failed`);
process.exit(failed ? 1 : 0);
