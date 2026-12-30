// The codeql workflow cancels a run that a newer push to the same ref replaces.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const text = fs.readFileSync(new URL('../.github/workflows/codeql.yml', import.meta.url), 'utf8');
const code = text.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');

test('codeql holds a concurrency group on the ref with cancel-in-progress true', () => {
  const block = /^concurrency:\n((?:  .*\n)+)/m.exec(code + '\n');
  assert.ok(block, 'top-level concurrency block');
  assert.match(block[1], /^  group: .*github\.ref/m);
  assert.match(block[1], /^  cancel-in-progress: true$/m);
});
