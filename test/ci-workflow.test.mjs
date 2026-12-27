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

test('the ci workflow has only the test job and the aggregate job, and Spillproof runs in repo-checks', () => {
  assert.doesNotMatch(code, /spillproof/);
  assert.deepEqual([...code.matchAll(/^  (\w+):\n    (?:if|needs|runs-on)/gm)].map((m) => m[1]), ['test', 'ci']);
  assert.doesNotMatch(code, /schedule:/);
  const checks = fs.readFileSync(new URL('../.github/workflows/repo-checks.yml', import.meta.url), 'utf8').split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
  const uses = checks.match(/uses: oficiallyAkshay\/spillproof@\S+/g) ?? [];
  assert.equal(uses.length, 1);
  assert.match(uses[0], /@[0-9a-f]{40}$/);
});

test('repo-checks runs on every pull request, in one read-only job with a step for each tool and no secret', () => {
  const checks = fs.readFileSync(new URL('../.github/workflows/repo-checks.yml', import.meta.url), 'utf8').split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
  assert.match(checks, /^on:\n  pull_request:\n/m);
  assert.doesNotMatch(checks, /paths|secrets\./);
  assert.match(checks, /^permissions:\n  contents: read\n/m);
  assert.deepEqual([...checks.matchAll(/^  (\S+):\n    runs-on/gm)].map((m) => m[1]), ['repo-checks']);
  const names = [...checks.matchAll(/^      - name: (.+)$/gm)].map((m) => m[1]);
  for (const tool of ['zizmor', 'actionlint', 'spillproof', 'osv-scanner', 'lychee', 'lychee-outside', 'jscpd', 'knip', 'agnix']) assert.ok(names.includes(tool), tool);
  const agnix = /- name: agnix\n(?:        .*\n|\n)+/.exec(checks + '\n')[0];
  assert.match(agnix, /continue-on-error: true/);
  assert.match(agnix, /GITHUB_STEP_SUMMARY/);
  assert.match(checks, /npm rebuild @avifen\/agnix/);
  assert.match(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'), /"@avifen\/agnix": "\d+\.\d+\.\d+"/);
  for (const u of checks.match(/uses: \S+@\S+/g)) assert.match(u, /@[0-9a-f]{40}$/, u);
});
