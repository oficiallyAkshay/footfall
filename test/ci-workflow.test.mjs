// The ci workflow runs each check one time: the suite once per Node version and event, and lint only
// through the suite (test/lint.test.mjs runs scripts/lint.mjs on this repository).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const workflow = fs.readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
const code = workflow.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');

// Each step of the test job as [its `if:` condition or '', its text].
function steps() {
  const job = /^  test:\n((?:    .*\n|\n)+)/m.exec(code + '\n')[1];
  return job.split(/^      - /m).slice(1).map((s) => [/^\s*if:\s*(.+)$/m.exec(s)?.[1].trim() ?? '', s]);
}

test('a pull request runs the suite one time and a push runs it one time', () => {
  const runs = steps().filter(([, s]) => /npm test/.test(s));
  const on = (event) => runs.filter(([cond]) => {
    if (!cond) return true;
    const m = /^github\.event_name (==|!=) '(\w+)'$/.exec(cond);
    assert.ok(m, `unknown condition: ${cond}`);
    return (m[1] === '==') === (m[2] === event);
  }).length;
  assert.equal(on('pull_request'), 1);
  assert.equal(on('push'), 1);
});

test('there is no separate lint job, since the suite already runs lint on this repository', () => {
  assert.doesNotMatch(code, /^  lint:/m);
  assert.doesNotMatch(code, /npm run lint/);
  assert.match(fs.readFileSync(new URL('./lint.test.mjs', import.meta.url), 'utf8'), /lint exits 0 on this repository/);
  assert.match(code, /^    needs: \[test\]$/m);
});

test('the required check runs Spillproof as one pinned step and adds no job', () => {
  const uses = code.match(/uses: oficiallyAkshay\/spillproof@\S+/g) ?? [];
  assert.equal(uses.length, 1);
  assert.match(uses[0], /@[0-9a-f]{40}$/);
  const ci = /^  ci:\n((?:    .*\n|\n)+)/m.exec(code + '\n')[1];
  assert.match(ci, /oficiallyAkshay\/spillproof@/);
  assert.deepEqual([...code.matchAll(/^  (\w+):$/gm)].map((m) => m[1]).filter((n) => ['test', 'ci'].includes(n)), ['test', 'ci']);
  assert.equal([...code.matchAll(/^  \w+:\n    (?:if|needs|runs-on)/gm)].length, 2);
  assert.doesNotMatch(code, /schedule:/);
});
