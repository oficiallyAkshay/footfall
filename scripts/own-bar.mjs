// Writes assets/own-bar.svg: Footfall's own bar for the README, from a numbers file (a path or an address).
// GitHub strips style and script from a README, so the bar is an image. Colours are the light theme of src/widget/themes.js.
// Usage: node scripts/own-bar.mjs [numbers file or address] [output file]
import { readFileSync, writeFileSync } from "node:fs";

const SOURCE = "https://raw.githubusercontent.com/oficiallyAkshay/footfall/footfall/footfall.numbers.json";
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// The bar ignores the widget's hidden flag: the drawn bar shows clones, and the README has no widget.
// A cell with no fresh metric falls back to the next key, so the bar never shows a number that is not in the file.
const CELLS = [
  { keys: ["clonometer.clones_total"], label: "Clones, all time" },
  { keys: ["clonometer.unique_cloners"], label: "Unique cloners, 14 days" },
  { keys: ["github.release_downloads", "github.releases"], labels: ["Release downloads", "Releases"] },
  { keys: ["github.stars"], label: "Stars" },
];

export function barSvg(numbers) {
  const cells = CELLS.flatMap((c) => {
    const i = c.keys.findIndex((k) => numbers.metrics?.[k]);
    if (i < 0) return [];
    return [{ value: numbers.metrics[c.keys[i]].display, label: c.labels ? c.labels[i] : c.label }];
  });
  if (!cells.length) throw new Error("the numbers file holds no metric for the bar");
  const w = 560, h = 88, cw = w / cells.length;
  const parts = cells.map((c, i) => {
    const x = i * cw + 16, floor = String(c.value).startsWith("<");
    return (i ? `<path d="M${i * cw} 0V${h}" stroke="#e2e2e2"/>` : "") +
      `<text x="${x}" y="42" font-size="28" font-weight="600" fill="${floor ? "#b45309" : "#1a1a1a"}">${esc(c.value)}</text>` +
      `<text x="${x}" y="66" font-size="13" fill="#595959">${esc(c.label)}</text>`;
  });
  const text = cells.map((c) => `${c.label} ${c.value}`).join(", ");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(text)}" font-family="system-ui, sans-serif">` +
    `<rect x=".5" y=".5" width="${w - 1}" height="${h - 1}" rx="8" fill="#fff" stroke="#e2e2e2"/>${parts.join("")}</svg>\n`;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  const src = process.argv[2] ?? SOURCE;
  const raw = /^https:/.test(src) ? await (await fetch(src)).text() : readFileSync(src, "utf8");
  writeFileSync(process.argv[3] ?? "assets/own-bar.svg", barSvg(JSON.parse(raw)));
}
