import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ADAPTERS } from '../../src/adapters/index.js';
import { ERRORS, EXIT, KINDS, STATUS, checkVersion } from '../../src/core/contract.js';
import { createLogger, createMasker } from '../../src/core/log.js';

const adaptersDir = new URL('../../src/adapters/', import.meta.url);
const doc = fs.readFileSync(new URL('../../src/contract/adapter.md', import.meta.url), 'utf8');

test('built-in adapters import no network module', () => {
  const banned = /node:(https?|http2|net|tls|dns|dgram)\b|from\s+['"](https?|net|tls|dns|dgram|undici|node-fetch|axios)['"]|\bfetch\s*\(|\bXMLHttpRequest\b|\bWebSocket\b/;
  const files = fs.readdirSync(adaptersDir).filter((f) => f.endsWith('.js') && f !== 'index.js');
  assert.deepEqual(files.map((f) => f.replace('.js', '')).sort(), Object.keys(ADAPTERS).sort());
  for (const f of files) assert.doesNotMatch(fs.readFileSync(new URL(f, adaptersDir), 'utf8'), banned, f);
});

test('the scan would catch a network import', () => {
  const banned = /node:(https?|http2|net|tls|dns|dgram)\b|\bfetch\s*\(/;
  assert.match("import https from 'node:https';", banned);
  assert.match('await fetch(url)', banned);
});

test('version rule: major.minor, any minor accepted, any other major or an unreadable version refused', () => {
  for (const ok of ['1.0', '1.7', '1.12']) assert.equal(checkVersion(ok), true, ok);
  for (const bad of ['2.0', '0.9', '1', '1.0.0', 'v1.0', '', undefined, null, 1.0]) assert.equal(checkVersion(bad), false, String(bad));
  assert.equal(checkVersion('2.3', '2'), true);
});

test('the contract names: two kinds, four statuses, five exit codes in the precedence order', () => {
  assert.deepEqual([...KINDS], ['count', 'label']);
  assert.deepEqual(Object.values(STATUS).sort(), ['failed', 'ok', 'partial', 'skipped']);
  assert.deepEqual(Object.values(EXIT).sort(), [0, 1, 2, 3, 4]);
});

test('adapter.md has one error row per code with action, status, report, exit and attempts', () => {
  for (const [code, e] of Object.entries(ERRORS)) {
    const line = doc.split('\n').find((l) => l.startsWith(`| \`${code}\` |`));
    assert.ok(line, `${code} has no row`);
    const cells = line.split('|').map((c) => c.trim()).slice(2, -1);
    assert.deepEqual(cells, [e.action, e.status, e.log, e.scope, e.report, String(e.exit), String(e.attempts)], code);
  }
  const rows = doc.split('\n').filter((l) => /^\| `[A-Z_]+` \|/.test(l));
  assert.equal(rows.length, Object.keys(ERRORS).length, 'no row for a code the table lacks');
});

test('adapter.md names the exit codes, the statuses and the version rule', () => {
  for (const s of Object.values(STATUS)) assert.match(doc, new RegExp(`\`${s}\``));
  assert.match(doc, /2, 3, 1, 4, 0/);
  assert.match(doc, /major\.minor/);
});

test('every error row has a log level and a scope that fit its exit code', () => {
  for (const [code, e] of Object.entries(ERRORS)) {
    assert.ok(['info', 'error'].includes(e.log), code);
    assert.ok(['source', 'run'].includes(e.scope), code);
    assert.equal(e.log === 'error', e.exit !== 0, `${code}: only a code that gives exit 0 logs at info`);
    assert.equal(e.scope === 'run', [1, 2, 3].includes(e.exit), `${code}: a code ends the run only with exit 1, 2 or 3`);
  }
  for (const code of ['SECRET_MISSING', 'UNSUPPORTED_VERSION', 'ADAPTER_LOAD', 'HOST_NOT_DECLARED', 'INSECURE_URL']) assert.equal(ERRORS[code].attempts, 0, `${code}: no request is sent`);
  for (const code of ['RATE_LIMITED', 'STORE_FAILED', 'TIMEOUT']) assert.equal(ERRORS[code].attempts, 1, `${code}: the core tries once`);
});

test('adapter.md marks each member Stable or Experimental and states the freeze rule', () => {
  assert.match(doc, /^## Stability$/m);
  const table = doc.slice(doc.indexOf('## Stability')).split('\n\n')[1].split('\n').slice(2);
  assert.ok(table.length > 0);
  for (const row of table) assert.match(row, /\| (Stable|Experimental) \|$/, row);
  assert.match(doc, /freeze/);
  assert.match(doc, /bumps its version/);
});

test('adapter.md says an unsupported adapter version skips that source with exit 4, and config and State halt with exit 2', () => {
  const rule = doc.split('\n').find((l) => l.startsWith('Every version field'));
  assert.match(rule, /`UNSUPPORTED_VERSION`.*exit 4/);
  assert.match(rule, /`CONFIG_INVALID`/);
  assert.match(rule, /`STATE_INVALID`/);
  assert.doesNotMatch(rule, /a hard failure\), a config/);
});

test('adapter.md says version 1 carries the bearer token only and lists what it cannot carry', () => {
  assert.match(doc, /Version 1 carries the bearer token only/);
  assert.match(doc, /Unsupported/);
  assert.doesNotMatch(doc, /auth: \{ header/);
});

test('adapter.md says only a partial result may carry an info code', () => {
  assert.match(doc, /Only `partial` may carry a `code`/);
  assert.match(doc, /fails the source with `BAD_OBSERVATION`/);
});

test('the masker replaces every secret value in every line', () => {
  const lines = [];
  const log = createLogger((l) => lines.push(l), createMasker(['abc123', undefined, 'xyz789']));
  log('token abc123 and xyz789 and abc123');
  assert.deepEqual(lines, ['token *** and *** and ***']);
});

test('one malformed numbers entry gets the same refusal in the contract, the bar and the footer', async () => {
  const { isNumbersEntry, isShown } = await import('../../src/core/contract.js');
  const { rawUrl } = await import('../../src/raw-url.js');
  const { render } = await import('../../src/widget/render.js');
  const { footer } = await import('../../src/widget/footer.js');
  const good = { display: '12', as_of: '2026-01-02', stale_after_days: 7, kind: 'count' };
  for (const bad of [null, 'x', { ...good, display: 5 }, { ...good, display: undefined }]) {
    assert.equal(isShown(bad, '2026-01-02'), false);
    const file = { version: '1.1', metrics: { 'clonometer.clones_total': bad, 'github.page_views': good } };
    assert.doesNotMatch(render(file, '2026-01-02'), /<li[^>]*><strong>5/);
    assert.doesNotMatch(footer(file, '2026-01-02'), /Clones/);
  }
  assert.equal(isNumbersEntry(good), true);
  assert.equal(isShown(good, '2026-01-02'), true);
  assert.equal(rawUrl('a/b', 'footfall'), 'https://raw.githubusercontent.com/a/b/footfall/footfall.numbers.json');
});

test('the raw address and the date pattern are built once: the address in raw-url.js, the pattern in the contract', () => {
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]));
  const root = new URL('../../src', import.meta.url).pathname;
  for (const f of walk(root).filter((x) => x.endsWith('.js') && !x.endsWith('/core/contract.js') && !x.endsWith('/raw-url.js') && !x.includes('/adapters/'))) {
    const text = fs.readFileSync(f, 'utf8');
    assert.doesNotMatch(text, /https:\/\/raw\.githubusercontent/, f);
    assert.doesNotMatch(text, /\^\\d\{4\}-\\d\{2\}-\\d\{2\}\$/, f);
  }
});

test('parseNumbers keeps real entries only and reads nothing else', async () => {
  const { parseNumbers } = await import('../../src/core/contract.js');
  const e = (as_of) => ({ display: '5', as_of });
  const text = JSON.stringify({ version: '1.0', metrics: { 'a.ok': e('2026-01-02'), 'a.month': e('2026-13-45'), 'a.future': e('2026-01-03'), 'a.none': { as_of: '2026-01-02' } } });
  assert.deepEqual(Object.keys(parseNumbers(text, '2026-01-02').metrics), ['a.ok']);
  for (const bad of ['not json', '{"version":"2.0","metrics":{}}', '[]']) assert.equal(parseNumbers(bad, '2026-01-02'), null);
});
