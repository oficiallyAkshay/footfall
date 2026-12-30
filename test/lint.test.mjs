import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const script = join(import.meta.dirname, "..", "scripts", "lint.mjs");
const run = (...roots) => spawnSync(process.execPath, [script, ...roots], { encoding: "utf8" });

test("lint exits 0 when every file parses and skips a missing folder", () => {
  const dir = mkdtempSync(join(tmpdir(), "lint-ok-"));
  mkdirSync(join(dir, "a"));
  writeFileSync(join(dir, "a", "x.mjs"), "export const x = 1;\n");
  const r = run(dir, join(dir, "missing"));
  assert.equal(r.status, 0);
  assert.match(r.stdout, /1 files checked, 0 failed/);
});

test("lint exits 0 on this repository with its default folders", () => {
  const r = spawnSync(process.execPath, [script], { encoding: "utf8", cwd: join(import.meta.dirname, "..") });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /, 0 failed/);
});

test("lint fails on a broken site script with its default folders", () => {
  const dir = mkdtempSync(join(tmpdir(), "lint-site-"));
  mkdirSync(join(dir, "site", "family"), { recursive: true });
  writeFileSync(join(dir, "package.json"), '{"type":"module"}\n');
  writeFileSync(join(dir, "site", "family", "family.js"), "const = ;\n");
  const r = spawnSync(process.execPath, [script], { encoding: "utf8", cwd: dir });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /1 files checked, 1 failed/);
});

test("lint exits non-zero on a file that does not parse", () => {
  const dir = mkdtempSync(join(tmpdir(), "lint-bad-"));
  mkdirSync(join(dir, "a"));
  writeFileSync(join(dir, "a", "x.js"), "const = ;\n");
  const r = run(dir);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /1 failed/);
});

test("lint fails on an unused export through knip and passes without it", () => {
  const dir = mkdtempSync(join(tmpdir(), "lint-knip-"));
  mkdirSync(join(dir, "src"));
  writeFileSync(join(dir, "package.json"), '{"type":"module"}\n');
  writeFileSync(join(dir, "knip.jsonc"), '{"entry":["src/main.js"],"project":["src/**/*.js"]}\n');
  writeFileSync(join(dir, "src", "main.js"), 'import { used } from "./lib.js";\nconsole.log(used);\n');
  writeFileSync(join(dir, "src", "lib.js"), "export const used = 1;\n");
  assert.equal(spawnSync(process.execPath, [script], { encoding: "utf8", cwd: dir }).status, 0);
  writeFileSync(join(dir, "src", "lib.js"), "export const used = 1;\nexport const unused = 2;\n");
  assert.equal(spawnSync(process.execPath, [script], { encoding: "utf8", cwd: dir }).status, 1);
});
