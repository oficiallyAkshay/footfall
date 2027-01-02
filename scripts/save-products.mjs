// Save the product files of a store clone to the footfall branch through the store writer (src/output), which retries a moved branch once.
// Usage: node scripts/save-products.mjs <store folder> <remote address>
import fs from 'node:fs';
import path from 'node:path';
import { createWriter } from '../src/output/index.js';
import { git } from '../src/output/git.js';

const [dir, url] = process.argv.slice(2);
if (!dir || !url) {
  console.error('usage: node scripts/save-products.mjs <store folder> <remote address>');
  process.exit(2);
}
const read = (name) => (fs.existsSync(path.join(dir, name)) ? fs.readFileSync(path.join(dir, name), 'utf8') : null);
const names = (root) => (fs.existsSync(path.join(dir, root)) ? fs.readdirSync(path.join(dir, root)).map((f) => `${root}/${f}`) : []);
const had = await git(dir, ['rev-parse', '--verify', '--quiet', 'HEAD']).then(() => true, () => false);
const committed = had ? (await git(dir, ['ls-tree', '-r', '--name-only', 'HEAD', 'products', 'posthog-coverage.json', 'own-bar.svg', 'status'])).split('\n').filter(Boolean) : [];
const base = {};
for (const name of committed) base[name] = await git(dir, ['show', `HEAD:${name}`]);
const files = {};
for (const name of new Set([...names('products'), ...names('status'), 'posthog-coverage.json', 'own-bar.svg', ...committed])) files[name] = read(name);
await git(dir, ['remote', 'remove', 'origin']).catch(() => {});
await git(dir, ['remote', 'add', 'origin', url]);
try {
  const stamp = new Date().toISOString().slice(0, 16);
  const changed = await createWriter({ dir }).saveFiles(files, { branch: 'footfall', base, message: `Product numbers ${stamp}Z` });
  if (!changed) console.log('no change');
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
