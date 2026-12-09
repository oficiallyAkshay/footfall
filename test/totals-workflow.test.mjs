// The workflow that refreshes site/totals.json: its text is checked, and its one script step runs here
// against a temporary repository with a bare origin and a stub fetch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const root = new URL('..', import.meta.url).pathname;
const read = (file) => fs.readFileSync(`${root}${file}`, 'utf8');
const workflow = () => read('.github/workflows/totals.yml');
const code = () => workflow().split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');

test('the totals workflow runs once a week and by hand', () => {
  assert.equal(/^on:\n((?: .*\n)+)/m.exec(code())[1], '  schedule: [{cron: "47 4 * * 1"}]\n  workflow_dispatch:\n');
});

test('the consumer workflow runs once a day and is the only workflow that writes the Clonometer ledger', () => {
  const consumer = read('.github/workflows/consumer.yml').split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
  assert.match(/^on:\n((?: .*\n)+)/m.exec(consumer)[1], /^  schedule: \[\{cron: "\d+ \d+ \* \* \*"\}\]\n  workflow_dispatch:\n$/);
  const dir = `${root}.github/workflows`;
  const writers = fs.readdirSync(dir).filter((f) => /uses:\s*oficiallyAkshay\/clonometer@/.test(fs.readFileSync(`${dir}/${f}`, 'utf8')));
  assert.deepEqual(writers, ['consumer.yml']);
});

test('the totals workflow may write contents and nothing else, holds no secret and publishes nothing', () => {
  const blocks = [...code().matchAll(/^( *)permissions:(.*)\n((?:\1 .*\n)*)/gm)].map((m) => [m[1].length, m[2].trim(), m[3].trim()]);
  assert.deepEqual(blocks, [[0, '', 'contents: read'], [4, '', 'contents: write']]);
  assert.doesNotMatch(code(), /secrets\.|id-token|gh release|npm publish|deploy-pages/);
});

test('every action of the totals workflow is pinned to a full commit that ci already uses', () => {
  const uses = [...code().matchAll(/uses:\s*(\S+)/g)].map((m) => m[1]);
  assert.ok(uses.length > 0);
  for (const u of uses) {
    assert.match(u, /@[0-9a-f]{40}$/);
    assert.ok(read('.github/workflows/ci.yml').includes(u), u);
  }
  assert.match(code(), /^ +ref: main$/m, 'a run by hand from another branch still builds on main');
});

// The script of the one `run: |` step.
const script = () => /^( +)run: \|\n((?:\1 .*\n|\n)+)/m.exec(workflow())[2];

function repository() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'footfall-totals-wf-'));
  const work = path.join(dir, 'work');
  const env = { PATH: process.env.PATH, HOME: dir, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
  const git = (...args) => {
    const r = spawnSync('git', args, { cwd: work, env, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  fs.mkdirSync(work);
  for (const f of ['src', 'scripts', 'totals.config.json', 'package.json']) fs.cpSync(`${root}${f}`, path.join(work, f), { recursive: true });
  // Its own starting file: the committed one may already hold what a stub run produces.
  fs.mkdirSync(path.join(work, 'site'));
  fs.writeFileSync(path.join(work, 'site/totals.json'), '{}\n');
  git('init', '-q', '-b', 'main');
  git('add', '.');
  git('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-q', '-m', 'start');
  git('init', '-q', '--bare', path.join(dir, 'origin.git'));
  git('remote', 'add', 'origin', path.join(dir, 'origin.git'));
  git('push', '-q', 'origin', 'main');
  const stub = path.join(dir, 'stub.mjs');
  fs.writeFileSync(stub, "globalThis.fetch=async()=>process.env.NUMBERS?{ok:true,status:200,text:async()=>process.env.NUMBERS}:{ok:false,status:404};\n");
  const run = (numbers, extra = {}) => {
    const summary = path.join(dir, 'summary.md');
    fs.writeFileSync(summary, '');
    const r = spawnSync('bash', ['-c', script()], {
      cwd: work,
      env: { ...env, NODE_OPTIONS: `--import=${pathToFileURL(stub)}`, NUMBERS: numbers, GITHUB_STEP_SUMMARY: summary, GITHUB_SERVER_URL: 'https://example.invalid', GITHUB_REPOSITORY: 'o/r', ...extra },
      encoding: 'utf8',
    });
    return { status: r.status, summary: fs.readFileSync(summary, 'utf8'), output: r.stdout + r.stderr };
  };
  const branches = () => git('ls-remote', '--heads', 'origin').split('\n').map((l) => l.split('refs/heads/')[1]).sort();
  return { work, git, run, branches };
}

const numbers = JSON.stringify({ version: '1.0', metrics: { 'github.releases': { kind: 'count', display: '3', as_of: new Date().toISOString().slice(0, 10), stale_after_days: 7 } } });

test('no readable repository: the step stays green, and nothing is committed or pushed', () => {
  const r = repository();
  const result = r.run('');
  assert.equal(result.status, 0, result.output);
  assert.match(result.summary, /the wall is unchanged/);
  assert.equal(r.git('rev-list', '--count', 'HEAD'), '1');
  assert.deepEqual(r.branches(), ['main']);
});

test('a changed totals file is pushed to the totals-wall branch only, and an unchanged one is not committed', () => {
  const r = repository();
  const main = r.git('rev-parse', 'main');
  const first = r.run(numbers);
  assert.equal(first.status, 0, first.output);
  assert.deepEqual(r.branches(), ['main', 'totals-wall']);
  assert.equal(r.git('rev-parse', 'origin/main'), main);
  assert.equal(r.git('diff', '--name-only', main, 'origin/totals-wall'), 'site/totals.json');
  assert.match(first.summary, /https:\/\/example\.invalid\/o\/r\/compare\/main\.\.\.totals-wall/);

  // A later run replaces the branch that an earlier run left.
  r.git('switch', '-q', 'main');
  const again = r.run(numbers.replace('"3"', '"4"'));
  assert.equal(again.status, 0, again.output);

  // Once main holds the file, a run that produces the same bytes commits nothing.
  const head = r.git('rev-parse', 'HEAD');
  const same = r.run(numbers.replace('"3"', '"4"'));
  assert.equal(same.status, 0, same.output);
  assert.match(same.summary, /did not change/);
  assert.equal(r.git('rev-parse', 'HEAD'), head);
});

test('any other failure of the totals script turns the step red, even one that also exits 1', () => {
  const invalid = repository();
  fs.writeFileSync(path.join(invalid.work, 'totals.config.json'), '{}');
  assert.equal(invalid.run(numbers).status, 2);

  const crash = repository();
  fs.writeFileSync(path.join(crash.work, 'scripts/totals.mjs'), "throw new Error('boom');\n");
  const result = crash.run(numbers);
  assert.equal(result.status, 1, result.output);
  assert.deepEqual(crash.branches(), ['main']);
});
