import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

// AGENTS.md links the README setup and holds no copy of its workflow, so the two cannot drift.
test('AGENTS.md links the README setup and holds no workflow copy', () => {
  const agents = read('AGENTS.md');
  assert.ok(agents.includes('(README.md#set-it-up)'), 'AGENTS.md does not link the README setup');
  assert.ok(!agents.includes('```yaml'), 'AGENTS.md holds a workflow copy');
  assert.ok(read('README.md').includes('## Set it up'), 'README.md lost its setup section');
});
