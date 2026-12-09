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

// Dependabot bumps the Clonometer pin in the workflows only. A README or AGENTS.md left on the old commit
// sends readers to a build this repository no longer runs.
test('every Clonometer pin names the same commit', () => {
  const files = [
    'README.md',
    'AGENTS.md',
    ...fs.readdirSync(new URL('../.github/workflows/', import.meta.url))
      .filter((f) => /\.ya?ml$/.test(f))
      .map((f) => `.github/workflows/${f}`),
  ];
  const pins = [];
  for (const f of files) {
    for (const m of read(f).matchAll(/clonometer@([0-9a-f]+)/g)) pins.push(`${f}: ${m[1]}`);
  }
  assert.ok(pins.length >= 3, `expected Clonometer pins in the workflows, README.md and AGENTS.md, found ${pins.length}`);
  const commits = new Set(pins.map((p) => p.split(': ')[1]));
  assert.equal(commits.size, 1, `Clonometer pins differ:\n${pins.join('\n')}`);
});
