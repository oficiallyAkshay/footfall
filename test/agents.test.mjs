import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

// AGENTS.md is what a coding assistant follows. Each setup step the README needs must be there too,
// or the assistant builds a bar that does not load.
const STEPS = [
  'oficiallyAkshay/clonometer@',
  'needs: clonometer',
  'TRAFFIC_TOKEN',
  'Administration read and Contents write',
  '"adapter": "clonometer"',
  'src/widget/',
  'src/core/contract.js',
  'src/core/flip.js',
];

test('AGENTS.md holds every setup step of the README', () => {
  const readme = read('README.md');
  const agents = read('AGENTS.md');
  for (const s of STEPS) {
    assert.ok(readme.includes(s), `README.md lost ${s}`);
    assert.ok(agents.includes(s), `AGENTS.md misses ${s}`);
  }
});
