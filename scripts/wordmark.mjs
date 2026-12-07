// Draws assets/wordmark.svg from its source, assets/wordmark.outline.json: one outline per letter, one ink.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const asset = (name) => new URL(`../assets/${name}`, import.meta.url);

export function draw({ label, ink, viewBox, glyphs }) {
  const d = glyphs.map((g) => g.d).join(' ');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" role="img" aria-label="${label}"><path fill="${ink}" d="${d}"/></svg>\n`;
}

export const source = () => JSON.parse(fs.readFileSync(asset('wordmark.outline.json'), 'utf8'));

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) fs.writeFileSync(asset('wordmark.svg'), draw(source()));
