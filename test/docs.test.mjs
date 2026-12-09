import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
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
