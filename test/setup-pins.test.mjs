import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

// The setup text (README.md) must match the workflow this repository runs for itself
// (.github/workflows/consumer.yml): same pins, same schedule, same jobs and steps. Only the two commit
// placeholders and the local action path may differ.
const workflow = read('.github/workflows/consumer.yml');

const setupBlock = (text) => {
  const m = text.match(/```yaml\n(name: footfall\n[\s\S]*?)```/);
  assert.ok(m, 'no setup workflow block found');
  return m[1];
};

const uses = (text) => [...text.matchAll(/^\s*- uses: (\S+)/gm)].map((m) => m[1]);
const cron = (text) => text.match(/cron: "([^"]+)"/)?.[1];
const inputs = (text) => [...text.matchAll(/^\s+(token|runs-per-day): (.+?)\s*$/gm)].map((m) => `${m[1]}=${m[2]}`);
const jobs = (text) => [...text.slice(text.indexOf('\njobs:')).matchAll(/^ {2}([a-z]+):\s*$/gm)].map((m) => m[1]);
const checkout = (list) => list.find((u) => u.startsWith('actions/checkout@'));

const docs = { 'README.md': setupBlock(read('README.md')) };

test('the consumer workflow pins Clonometer and the checkout to a full commit', () => {
  const list = uses(workflow);
  const clono = list.find((u) => u.startsWith('oficiallyAkshay/clonometer@'));
  assert.match(clono, /@[0-9a-f]{40}$/);
  assert.match(checkout(list), /@[0-9a-f]{40}$/);
});

for (const [file, block] of Object.entries(docs)) {
  test(`${file} setup block matches the consumer workflow`, () => {
    const real = uses(workflow);
    const doc = uses(block);
    assert.equal(checkout(doc), checkout(real), 'checkout pin differs');
    assert.deepEqual(
      doc.map((u) => u.replace(/^oficiallyAkshay\/clonometer@.*/, 'clonometer').replace(/^oficiallyAkshay\/footfall@RELEASE_COMMIT$/, 'footfall')),
      real.map((u) => u.replace(/^oficiallyAkshay\/clonometer@.*/, 'clonometer').replace(/^\.\/$/, 'footfall')),
      'steps differ',
    );
    assert.ok(doc.includes('oficiallyAkshay/clonometer@CLONOMETER_COMMIT'), 'Clonometer placeholder missing');
    assert.equal(cron(block), cron(workflow), 'schedule differs');
    assert.deepEqual(inputs(block), inputs(workflow), 'clonometer inputs differ');
    assert.deepEqual(jobs(block), jobs(workflow), 'jobs differ');
    for (const line of ['needs: clonometer', 'group: footfall-consumer', 'cancel-in-progress: false', 'TRAFFIC_TOKEN: ${{ secrets.TRAFFIC_TOKEN }}']) {
      assert.ok(block.includes(line) && workflow.includes(line), `${line} differs`);
    }
  });
}

test('the setup text pins no commit or version of its own, so it cannot go stale', () => {
  for (const [file, block] of Object.entries(docs)) {
    const stray = [...block.matchAll(/@([0-9a-f]{40})/g)].map((m) => m[1]).filter((h) => !checkout(uses(workflow))?.endsWith(h));
    assert.deepEqual(stray, [], `${file} holds a commit that is not the checkout pin`);
    assert.doesNotMatch(block, /@v\d+\.\d+\.\d+/, `${file} pins a tag name`);
  }
});

test('any release tag the setup text names is the newest release tag', () => {
  let tags = [];
  try {
    tags = execFileSync('git', ['tag', '--list', 'v*.*.*'], { encoding: 'utf8' }).split('\n').filter((t) => /^v\d+\.\d+\.\d+$/.test(t));
  } catch {
    return;
  }
  if (tags.length === 0) return; // a checkout with no tags has nothing to compare
  const key = (t) => t.slice(1).split('.').map(Number);
  const newest = tags.sort((a, b) => { const x = key(a), y = key(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; }).at(-1);
  for (const f of ['README.md', 'AGENTS.md']) {
    for (const m of read(f).matchAll(/footfall(?:@|\/releases\/tag\/)(v\d+\.\d+\.\d+)/g)) {
      assert.equal(m[1], newest, `${f} names ${m[1]}, the newest release is ${newest}`);
    }
  }
});

test('the contributor guide says a pin change shows the old commit inside the new', () => {
  assert.match(read('CONTRIBUTING.md'), /^.*pin.*git merge-base --is-ancestor.*$/m);
});
