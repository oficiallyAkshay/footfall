import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FACTS } from '../../src/adapters/index.js';
import { DEFAULT_SHOW_AT, ERRORS, defaultLabel, EXIT, STATE_VERSION, STATUS } from '../../src/core/contract.js';

const doc = fs.readFileSync(new URL('../../src/contract/output.md', import.meta.url), 'utf8');
const rows = doc.split('\n');

test('output.md has one row per error code with its exit code and whether files are written', () => {
  for (const [code, e] of Object.entries(ERRORS)) {
    const line = rows.find((l) => l.startsWith(`| \`${code}\` |`));
    assert.ok(line, `${code} has no row`);
    const cells = line.split('|').map((c) => c.trim()).slice(2, -1);
    assert.equal(cells[0], String(e.exit), `${code} exit`);
    const written = e.exit === 0 || e.exit === 4 ? 'yes' : 'no';
    assert.equal(cells[1], written, `${code} written`);
  }
  assert.equal(rows.filter((l) => /^\| `[A-Z_]+` \|/.test(l)).length, Object.keys(ERRORS).length, 'no row for a code the table lacks');
});

test('output.md has a row for every result status and every exit code', () => {
  for (const s of Object.values(STATUS)) assert.ok(rows.some((l) => l.startsWith(`| \`${s}\` |`)), s);
  for (const n of Object.values(EXIT)) assert.ok(rows.some((l) => l.startsWith(`| ${n} |`)), `exit ${n}`);
});

test('output.md types the write input, the run result, the entries and the statuses, and marks each member Stable or Experimental', () => {
  for (const type of ['State', 'WriteInput', 'Status', 'Entry', 'RunResult']) assert.ok(rows.some((l) => l.startsWith(`| \`${type}\` |`)), type);
  const stability = doc.slice(doc.indexOf('## Stability'));
  const table = stability.split('\n\n')[1].split('\n').slice(2);
  assert.ok(table.length > 0);
  for (const row of table) assert.match(row, /\| (Stable|Experimental) \|$/, row);
  assert.match(stability, /freeze rule/);
  assert.match(doc, /defaults to `footfall`, never to the config's `store_branch`/);
});

test('output.md names the store operations, the files and the default thresholds', () => {
  for (const name of ['readState', 'write', 'forgetFlip', 'resetState', 'footfall.numbers.json', 'footfall.state.json', 'render', 'FOOTFALL_STORE_DIR']) assert.match(doc, new RegExp(name));
  for (const [metric, { show_at: n }] of Object.entries(FACTS).filter(([, f]) => f.show_at)) assert.match(doc, new RegExp(`\`${metric}\` ${n}[,\\s]`), metric);
  assert.match(doc, new RegExp(`any other count ${DEFAULT_SHOW_AT}`));
});

test('every built-in metric has a plain default label, with no dot or underscore, and output.md lists each one', async () => {
  const builtIn = [];
  for (const id of ['github', 'clonometer', 'ecosystems']) builtIn.push(...Object.keys((await import(`../../src/adapters/${id}.js`)).default.metrics));
  assert.deepEqual(Object.keys(FACTS).sort(), builtIn.sort());
  for (const [metric, label] of Object.entries(FACTS).map(([m, f]) => [m, f.label])) {
    assert.doesNotMatch(label, /[._]/, metric);
    assert.ok(doc.includes(`\`${metric}\` ${label};`) || doc.includes(`\`${metric}\` ${label}.`), metric);
  }
  assert.equal(defaultLabel('custom.weekly_signups'), 'Weekly signups');
});

test('each default is defined one time: STATE_VERSION, the thresholds, the store branch, the numbers file, the floor text, the repository pattern, the whole-number check and the adapter list live only in contract.js', () => {
  const src = new URL('../../src/', import.meta.url);
  const files = fs.readdirSync(src, { recursive: true }).filter((f) => /\.(js|json)$/.test(f) && f !== 'core/contract.js');
  for (const f of files) {
    const text = fs.readFileSync(new URL(f, src), 'utf8');
    assert.doesNotMatch(text, /\bconst STATE_VERSION\s*=/, `${f} defines its own STATE_VERSION`);
    assert.doesNotMatch(text, /"show_at"\s*:\s*\{/, `${f} repeats the default thresholds`);
    assert.doesNotMatch(text, /(\?\?|branch\w*\s*=)\s*'footfall'/i, `${f} spells the default store branch`);
    assert.doesNotMatch(text, /footfall\.numbers\.json/, `${f} spells the numbers file name`);
    assert.doesNotMatch(text, /`< \$\{|startsWith\('< '\)/, `${f} writes or reads the floor text`);
    assert.doesNotMatch(text, /\[\\w\.-\]\+\\\/\[\\w\.-\]\+/, `${f} has its own repository pattern`);
    assert.doesNotMatch(text, /Number\.isInteger\(v\) && v >= 1/, `${f} has its own whole-number check`);
    assert.doesNotMatch(text, /\['github', 'clonometer'/, `${f} keeps its own adapter list`);
  }
  assert.equal(STATE_VERSION, '1.0');
});
