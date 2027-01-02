// The README bar is drawn from a numbers file: real values, floors in the accent colour, a fallback label for a missing metric.
import { test } from "node:test";
import assert from "node:assert/strict";
import { barSvg } from "../scripts/own-bar.mjs";

const m = (display) => ({ display });
const numbers = { metrics: { "clonometer.clones_total": m("10"), "clonometer.unique_cloners": m("4"), "github.releases": m("3"), "github.stars": m("< 50") } };

test("the bar shows four cells, and a floor in the accent colour", () => {
  const svg = barSvg(numbers);
  assert.match(svg, /aria-label="Clones, all time 10; Unique cloners, 14 days 4; Release downloads none yet; Stars &lt; 50"/);
  assert.match(svg, /fill="#b45309">&lt; 50</);
});

test("release downloads show their number when the file holds it", () => {
  const svg = barSvg({ metrics: { ...numbers.metrics, "github.release_downloads": m("640") } });
  assert.match(svg, /Release downloads 640/);
  assert.doesNotMatch(svg, /none yet/);
});

test("a file with no metric for the bar is refused", () => {
  assert.throws(() => barSvg({ metrics: {} }), /no metric/);
});
