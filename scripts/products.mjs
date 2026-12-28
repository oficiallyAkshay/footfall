// Product numbers job. `node scripts/products.mjs read <dir>` writes <dir>/products/<product>.json from PostHog.
// `node scripts/products.mjs check <dir>` writes <dir>/products/published.json from the files there. Logic and tests: src/products.js.
import { EXIT } from '../src/core/contract.js';
import { check, read } from '../src/products.js';

const [mode, dir] = process.argv.slice(2);
if (!dir || !['read', 'check'].includes(mode)) {
  console.error('usage: node scripts/products.mjs read|check <dir>');
  process.exitCode = EXIT.INVALID;
} else process.exitCode = mode === 'read' ? await read({ outDir: dir, env: process.env }) : check({ dir });
