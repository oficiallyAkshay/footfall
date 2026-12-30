// Copies the bar files into site/ at deploy, so the site ships the tested files of src/ and keeps no copy of its own.
// The files are src/widget/shell.js and every file it imports, found by reading the relative imports.
import fs from 'node:fs';
import { realpathSync } from "node:fs";
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pathToFileURL } from 'node:url';
// True when this file was started directly, also through a linked path.
const startedDirectly = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;

const root = fileURLToPath(new URL('..', import.meta.url));
const src = path.join(root, 'src');

// The paths under src/ of shell.js and of every file it imports, in a fixed order.
export function barFiles(entry = 'widget/shell.js') {
  const seen = new Set();
  const walk = (rel) => {
    if (seen.has(rel)) return;
    seen.add(rel);
    const text = fs.readFileSync(path.join(src, rel), 'utf8');
    for (const [, spec] of text.matchAll(/^\s*import\s[^'"]*['"](\.{1,2}\/[^'"]+)['"]/gm)) {
      walk(path.posix.join(path.posix.dirname(rel), spec));
    }
  };
  walk(entry);
  return [...seen].sort();
}

// Writes the bar files into `to`, at the same paths they have under src/.
export function copyBar(to = path.join(root, 'site')) {
  const files = barFiles();
  for (const rel of files) {
    fs.mkdirSync(path.dirname(path.join(to, rel)), { recursive: true });
    fs.copyFileSync(path.join(src, rel), path.join(to, rel));
  }
  return files;
}

if (startedDirectly) console.log(copyBar().join('\n'));
