// The totals refresh of the Pages workflow: its text is checked, and its script step runs here against a temporary
// copy of the repository with a stub fetch. The deployed site/totals.json is the file that step writes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const root = new URL('..', import.meta.url).pathname;
const read = (file) => fs.readFileSync(`${root}${file}`, 'utf8');
const workflow = () => read('.github/workflows/pages.yml');
const code = () => workflow().split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');

test('the Pages workflow refreshes and deploys the totals once a week, with no pull request', () => {
  assert.match(/^on:\n((?: .*\n)+)/m.exec(code())[1], /^  schedule: \[\{cron: "47 4 \* \* 1"\}\]\n/);
  assert.equal(fs.existsSync(`${root}.github/workflows/totals.yml`), false, 'the branch-only totals workflow is back');
  const dir = `${root}.github/workflows`;
  // products.yml is the one workflow that saves product numbers to the footfall branch, so it pushes there.
  for (const f of fs.readdirSync(dir).filter((x) => x !== 'products.yml')) assert.doesNotMatch(fs.readFileSync(`${dir}/${f}`, 'utf8'), /totals-wall|git push/, f);
});

test('the deployed totals file is the one the totals step writes just before the upload of site/', () => {
  const steps = code().split(/\n(?= {6}- )/);
  const at = (re) => steps.findIndex((s) => re.test(s));
  const refresh = at(/node scripts\/totals\.mjs/);
  const upload = at(/actions\/upload-pages-artifact@/);
  assert.ok(refresh > 0, 'no totals step');
  assert.ok(refresh < upload, 'the totals step runs after the upload');
  assert.match(steps[upload], /^ +path: site$/m);
  // Nothing between the refresh and the upload checks out or fetches another copy of the file.
  for (const s of steps.slice(refresh + 1, upload)) assert.doesNotMatch(s, /checkout|totals\.json|git /, s);
  assert.match(steps[refresh], /if: hashFiles\('site\/index\.html'\) != ''/);
});

test('the consumer workflow runs once a day and is the only workflow that writes the Clonometer ledger', () => {
  const consumer = read('.github/workflows/consumer.yml').split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
  assert.match(/^on:\n((?: .*\n)+)/m.exec(consumer)[1], /^  schedule: \[\{cron: "\d+ \d+ \* \* \*"\}\]\n  workflow_dispatch:\n$/);
  const dir = `${root}.github/workflows`;
  const writers = fs.readdirSync(dir).filter((f) => /uses:\s*oficiallyAkshay\/clonometer@/.test(fs.readFileSync(`${dir}/${f}`, 'utf8')));
  assert.deepEqual(writers, ['consumer.yml']);
});

test('every use of the ledger action is a full commit with a version or commit comment', () => {
  const dir = `${root}.github/workflows`;
  for (const f of fs.readdirSync(dir)) {
    const uses = fs.readFileSync(`${dir}/${f}`, 'utf8').split('\n').filter((l) => /^\s*-?\s*uses:\s*oficiallyAkshay\/clonometer@/.test(l));
    for (const l of uses) assert.match(l, /@[0-9a-f]{40} # (v\d+\.\d+\.\d+|main commit [0-9a-f]{7}\b.*)$/, f);
  }
});

test('the Pages workflow may read contents only and holds no secret', () => {
  const blocks = [...code().matchAll(/^( *)permissions:(.*)\n((?:\1 .*\n)*)/gm)].map((m) => [m[1].length, m[2].trim(), m[3].trim()]);
  assert.deepEqual(blocks, [[0, '', 'contents: read\n  pages: write\n  id-token: write']]);
  assert.doesNotMatch(code(), /secrets\.|gh release|npm publish/);
});

// The script of the one `run: |` step.
const script = () => /^( +)run: \|\n((?:\1 .*\n|\n)+)/m.exec(workflow())[2];

function repository() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'footfall-totals-wf-'));
  const work = path.join(dir, 'work');
  fs.mkdirSync(work);
  for (const f of ['src', 'scripts', 'totals.config.json', 'package.json']) fs.cpSync(`${root}${f}`, path.join(work, f), { recursive: true });
  // Its own starting file: the committed one may already hold what a stub run produces.
  fs.mkdirSync(path.join(work, 'site'));
  fs.writeFileSync(path.join(work, 'site/totals.json'), '{}\n');
  const stub = path.join(dir, 'stub.mjs');
  fs.writeFileSync(stub, "globalThis.fetch=async()=>process.env.NUMBERS?{ok:true,status:200,text:async()=>process.env.NUMBERS}:{ok:false,status:404};\n");
  const run = (numbers) => {
    const summary = path.join(dir, 'summary.md');
    fs.writeFileSync(summary, '');
    const r = spawnSync('bash', ['-c', script()], {
      cwd: work,
      env: { PATH: process.env.PATH, HOME: dir, NODE_OPTIONS: `--import=${pathToFileURL(stub)}`, NUMBERS: numbers, GITHUB_STEP_SUMMARY: summary },
      encoding: 'utf8',
    });
    return { status: r.status, summary: fs.readFileSync(summary, 'utf8'), output: r.stdout + r.stderr };
  };
  const totals = () => fs.readFileSync(path.join(work, 'site/totals.json'), 'utf8');
  return { work, run, totals };
}

const numbers = JSON.stringify({ version: '1.0', metrics: { 'github.releases': { kind: 'count', display: '3', as_of: new Date().toISOString().slice(0, 10), stale_after_days: 7 } } });

test('no readable repository: the step stays green and the committed file ships unchanged', () => {
  const r = repository();
  const result = r.run('');
  assert.equal(result.status, 0, result.output);
  assert.match(result.summary, /the wall is unchanged/);
  assert.equal(r.totals(), '{}\n');
});

test('a readable repository: the step writes the new totals into site/, the folder the deploy uploads', () => {
  const listedCount = JSON.parse(fs.readFileSync(`${root}totals.config.json`, 'utf8')).repositories.length;
  const r = repository();
  const first = r.run(numbers);
  assert.equal(first.status, 0, first.output);
  assert.equal(JSON.parse(r.totals()).totals.releases.display, String(3 * listedCount), 'each listed repository has 3 releases');
  const again = r.run(numbers.replace('"3"', '"4"'));
  assert.equal(again.status, 0, again.output);
  assert.equal(JSON.parse(r.totals()).totals.releases.display, String(3 * listedCount + listedCount));
});

test('any other failure of the totals script turns the step red, even one that also exits 1', () => {
  const invalid = repository();
  fs.writeFileSync(path.join(invalid.work, 'totals.config.json'), '{}');
  assert.equal(invalid.run(numbers).status, 2);

  const crash = repository();
  fs.writeFileSync(path.join(crash.work, 'scripts/totals.mjs'), "throw new Error('boom');\n");
  const result = crash.run(numbers);
  assert.equal(result.status, 1, result.output);
  assert.equal(crash.totals(), '{}\n');
});
