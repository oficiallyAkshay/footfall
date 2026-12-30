import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const read = (p) => readFileSync(join(root, p), "utf8");

const inputsMark = (text) => {
  const row = text.split("\n").find((l) => l.startsWith("|") && /`config`, `branch`, `repair`/.test(l));
  assert.ok(row, "no Action inputs row");
  return row.split("|")[2].trim();
};

test("spec marks the Action inputs as the contract does", () => {
  assert.equal(inputsMark(read("src/contract/output.md")), "Stable");
  assert.equal(inputsMark(read("docs/spec.md")), "Stable");
});

test("the old project brief is gone", () => {
  assert.equal(existsSync(join(root, "docs", "brief.md")), false);
});

test("no document says the spec marks the Action inputs Experimental", () => {
  for (const p of ["docs/spec.md", "docs/freeze.md", "docs/adoption-plan.md", "src/contract/output.md", "src/contract/adapter.md"]) {
    const text = read(p);
    assert.doesNotMatch(text, /spec\.md` marks the Action inputs Experimental/, p);
    assert.doesNotMatch(text, /Action inputs[^|\n]*\|\s*Experimental/, p);
  }
});

test("the freeze record lists every contract file with its current content id", () => {
  const listed = new Map();
  for (const line of read("docs/freeze.md").split("\n")) {
    const m = line.match(/^\|\s*`(src\/contract\/[^`]+)`\s*\|\s*`([0-9a-f]{40})`\s*\|\s*$/);
    if (m) listed.set(m[1], m[2]);
  }
  const files = readdirSync(join(root, "src", "contract")).map((f) => `src/contract/${f}`).sort();
  assert.deepEqual([...listed.keys()].sort(), files, "every contract file is listed once in docs/freeze.md");
  for (const [file, id] of listed) {
    const body = readFileSync(join(root, file));
    const blobId = createHash("sha1").update(`blob ${body.length}\0`).update(body).digest("hex");
    assert.equal(blobId, id, `${file} differs from its id in docs/freeze.md: update the record by the freeze rule in src/contract/adapter.md`);
  }
});

test("no contract row waits for the first release", () => {
  for (const f of readdirSync(join(root, "src", "contract"))) {
    assert.doesNotMatch(read(`src/contract/${f}`), /Experimental until the first release/, f);
  }
});

test("the contributor guide names every tool the repo-checks workflow runs", () => {
  const guide = read("CONTRIBUTING.md");
  for (const tool of ["zizmor", "actionlint", "Spillproof", "osv-scanner", "lychee", "jscpd", "knip", "agnix"]) {
    assert.match(guide, new RegExp(tool, "i"), tool);
  }
});

test("the spec says when the Pages workflow runs", () => {
  const spec = read("docs/spec.md");
  assert.match(spec, /once a week, after each release, and on a merge to main/);
  const pages = read(".github/workflows/pages.yml");
  assert.match(pages, /schedule:/);
  assert.match(pages, /branches: \[main\]/);
});

test("products doc reads spillproof totals from the newest day that holds the event", () => {
  const text = read("docs/products.md");
  assert.doesNotMatch(text, /last full day/);
  assert.equal(text.match(/newest day that holds the event/g).length, 3);
});
