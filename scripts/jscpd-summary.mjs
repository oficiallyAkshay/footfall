// Prints the copies that jscpd found as a Markdown list for the run summary. A copy that touches a file the pull
// request changed comes first. Usage: node scripts/jscpd-summary.mjs <jscpd-report.json> [changed-files.txt]
import { readFileSync, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
// True when this file was started directly, also through a linked path.
const startedDirectly = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;

export function summarize(report, changed = []) {
  const copies = report.duplicates.map((d) => ({
    a: `${d.firstFile.name}:${d.firstFile.start}-${d.firstFile.end}`,
    b: `${d.secondFile.name}:${d.secondFile.start}-${d.secondFile.end}`,
    lines: d.lines,
    isNew: changed.includes(d.firstFile.name) || changed.includes(d.secondFile.name),
  }));
  copies.sort((x, y) => Number(y.isNew) - Number(x.isNew));
  const rows = copies.map((c) => `- ${c.isNew ? "NEW " : ""}${c.lines} lines: \`${c.a}\` and \`${c.b}\``);
  return [`jscpd: ${copies.length} copies (a warning only)`, ...rows].join("\n");
}

if (startedDirectly) {
  const changed = process.argv[3] ? readFileSync(process.argv[3], "utf8").split("\n").filter(Boolean) : [];
  console.log(summarize(JSON.parse(readFileSync(process.argv[2], "utf8")), changed));
}
