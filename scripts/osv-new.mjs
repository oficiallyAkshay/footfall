// Lists the security holes that the head scan holds and the base scan does not (osv-scanner JSON reports), and exits 1
// when there is one. A hole already on the base branch does not count. Usage: node scripts/osv-new.mjs <head.json> <base.json>
// A missing head report fails. A missing base report counts as empty only when BASE_HAS_LOCK is not "1".
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
// True when this file was started directly, also through a linked path.
const startedDirectly = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;

export function holes(report) {
  const out = new Set();
  for (const r of report.results ?? []) {
    for (const p of r.packages ?? []) {
      for (const v of p.vulnerabilities ?? []) out.add(`${v.id} ${p.package.name}@${p.package.version}`);
    }
  }
  return out;
}

export function added(head, base) {
  return [...head].filter((h) => !base.has(h)).sort();
}

if (startedDirectly) {
  const [headFile, baseFile] = process.argv.slice(2);
  if (!existsSync(headFile)) { console.error(`no scan report: ${headFile}`); process.exit(1); }
  if (!existsSync(baseFile) && process.env.BASE_HAS_LOCK === "1") { console.error(`no scan report: ${baseFile}`); process.exit(1); }
  const base = existsSync(baseFile) ? holes(JSON.parse(readFileSync(baseFile, "utf8"))) : new Set();
  const found = added(holes(JSON.parse(readFileSync(headFile, "utf8"))), base);
  console.log(found.length ? `new security holes in this pull request:\n${found.join("\n")}` : "no new security hole");
  process.exit(found.length ? 1 : 0);
}
