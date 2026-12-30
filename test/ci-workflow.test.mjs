// The ci workflow runs each check one time: the suite once per Node version and event, both versions in one job, and lint only
// through the suite (test/lint.test.mjs runs scripts/lint.mjs on this repository).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const workflow = fs.readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
const code = workflow.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');

// Each step of the ci job as [its `if:` condition or '', its text].
function steps() {
  const job = /^  ci:\n((?:    .*\n|\n)+)/m.exec(code + '\n')[1];
  return job.split(/^      - /m).slice(1).map((s) => [/^\s*if:\s*(.+)$/m.exec(s)?.[1].trim() ?? '', s]);
}

test('Node 22 runs the suite with coverage once on a pull request, Node 24 runs it plain, and both run it once on a push, in the one job', () => {
  const all = steps();
  assert.deepEqual(all.filter(([, t]) => /node-version:/.test(t)).map(([, t]) => /node-version: (\d+)/.exec(t)[1]), ['22', '24']);
  assert.equal(all.filter(([, t]) => /npm ci --ignore-scripts --no-audit$/m.test(t)).length, 2);
  const runs = all.filter(([, t]) => /npm test/.test(t));
  const on = (event) => runs.filter(([cond]) => {
    if (!cond || cond === '${{ !cancelled() }}') return true;
    const m = /^(?:\$\{\{ !cancelled\(\) && )?github\.event_name (==|!=) '(\w+)'(?: \}\})?$/.exec(cond);
    assert.ok(m, `unknown condition: ${cond}`);
    return (m[1] === '==') === (m[2] === event);
  }).length;
  assert.equal(on('pull_request'), 2);
  assert.equal(on('push'), 2);
  assert.match(all.find(([, t]) => /node-version: 24/.test(t))[0], /^\$\{\{ !cancelled\(\) \}\}$/);
});

test('there is no separate lint job, since the suite already runs lint on this repository', () => {
  assert.doesNotMatch(code, /^  lint:/m);
  assert.doesNotMatch(code, /npm run lint/);
  assert.match(fs.readFileSync(new URL('./lint.test.mjs', import.meta.url), 'utf8'), /lint exits 0 on this repository/);
  assert.doesNotMatch(code, /needs:|matrix/);
});

test('the ci workflow has only the one ci job, and Spillproof runs in repo-checks', () => {
  assert.doesNotMatch(code, /spillproof/);
  assert.deepEqual([...code.matchAll(/^  (\w+):\n    (?:if|needs|runs-on)/gm)].map((m) => m[1]), ['ci']);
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

test('the changed-line rule is one script that one step calls, never a copy in ci.yml', () => {
  assert.equal(code.match(/node scripts\/changed-lines\.mjs$/gm).length, 1);
  assert.equal(code.match(/Coverage and the changed-line rule/g).length, 1);
  assert.doesNotMatch(workflow, /billed|bills/);
  assert.doesNotMatch(code, /node - <<|lcov\.info", "utf8"/);
});
