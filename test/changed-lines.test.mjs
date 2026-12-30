import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changedLines, coverage, faults } from '../scripts/changed-lines.mjs';

const diff = ['+++ b/src/a.js', '@@ -1,0 +2,2 @@', '@@ -5 +9 @@', '+++ /dev/null', '@@ -1 +1 @@'].join('\n');

test('changedLines lists the added lines of each file and ignores deleted files', () => {
  const c = changedLines(diff);
  assert.deepEqual([...c['src/a.js']], [2, 3, 9]);
  assert.deepEqual(Object.keys(c), ['src/a.js']);
});

test('coverage reads hit counts with paths relative to the root', () => {
  assert.deepEqual(coverage('SF:/r/src/a.js\nDA:2,1\nDA:3,0\nend_of_record', '/r'), { 'src/a.js': { 2: 1, 3: 0 } });
});

test('faults fails a changed line no test runs and a file no test loads, and skips exempt files', () => {
  const changed = { 'src/a.js': new Set([2, 3]), 'src/b.js': new Set([1]), 'src/action.js': new Set([1]), 'README.md': new Set([1]) };
  assert.deepEqual(faults(changed, { 'src/a.js': { 2: 1, 3: 0 } }), ['src/a.js: changed lines no test runs: 3', 'src/b.js: changed and never loaded by a test']);
  assert.deepEqual(faults({ 'src/a.js': new Set([2]) }, { 'src/a.js': { 2: 1 } }), []);
});
