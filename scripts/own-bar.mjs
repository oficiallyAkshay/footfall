// Writes assets/own-bar.svg: Footfall's own bar for the README, from a numbers file (a path or an address).
// GitHub strips style and script from a README, so the bar is an image. Colours are the light theme of src/widget/themes.js.
// Usage: node scripts/own-bar.mjs [numbers file or address] [output file]
import { readFileSync, writeFileSync } from "node:fs";

const SOURCE = "https://raw.githubusercontent.com/oficiallyAkshay/footfall/footfall/footfall.numbers.json";
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// The bar ignores the widget's hidden flag: the drawn bar shows clones, and the README has no widget.
const CELLS = [
  { keys: ["clonometer.clones_total"], lines: ["Clones,", "all time"] },
  { keys: ["clonometer.unique_cloners"], lines: ["Unique", "cloners,", "14 days"] },
  { keys: ["github.release_downloads"], lines: ["Release", "downloads"], empty: "–" },
  { keys: ["github.stars"], lines: ["Stars"] },
];

export function barSvg(numbers) {
  const cells = CELLS.flatMap((c) => {
    const key = c.keys.find((k) => numbers.metrics?.[k]);
    // A metric the file does not hold shows a dash, never a made-up number: release downloads show once a release carries files.
    if (!key) return c.empty ? [{ value: c.empty, lines: c.lines, none: true }] : [];
    return [{ value: numbers.metrics[key].display, lines: c.lines }];
  });
  if (cells.every((c) => c.none)) throw new Error("the numbers file holds no metric for the bar");
  // 560 units wide and shown at 560 px: on a 390 px phone the scale is about 0.64, so the 17.5 px labels stay over 11 px.
  const w = 560, h = 128, cw = w / cells.length;
  const parts = cells.map((c, i) => {
    const x = i * cw + 14, floor = String(c.value).startsWith("<");
    const lines = c.lines.map((l, j) => `<text x="${x}" y="${78 + j * 21}" font-size="17.5" fill="#595959">${esc(l)}</text>`).join("");
    return (i ? `<path d="M${i * cw} 0V${h}" stroke="#e2e2e2"/>` : "") +
      `<text x="${x}" y="46" font-size="34" font-weight="600" fill="${floor ? "#b45309" : c.none ? "#595959" : "#1a1a1a"}">${esc(c.value)}</text>${lines}`;
  });
  const text = cells.map((c) => `${c.lines.join(" ")} ${c.none ? "none yet" : c.value}`).join("; ");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(text)}" font-family="system-ui, sans-serif">` +
    `<rect x=".5" y=".5" width="${w - 1}" height="${h - 1}" rx="8" fill="#fff" stroke="#e2e2e2"/>${parts.join("")}</svg>\n`;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  const src = process.argv[2] ?? SOURCE;
  const raw = /^https:/.test(src) ? await (await fetch(src)).text() : readFileSync(src, "utf8");
  writeFileSync(process.argv[3] ?? "assets/own-bar.svg", barSvg(JSON.parse(raw)));
}
