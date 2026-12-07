import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const dir = new URL('./fixtures/', import.meta.url).pathname;
const files = fs.readdirSync(dir);

test('every JSON fixture parses', () => {
  for (const f of files.filter((x) => x.endsWith('.json'))) JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
});

test('no fixture holds a token, a home path or an email address', () => {
  const bad = /gh[pousr]_[A-Za-z0-9]{20,}|github_pat_|\/Users\/|[\w.+-]+@[\w-]+\.[a-z]{2,}/;
  for (const f of files) {
    const text = fs.readFileSync(path.join(dir, f), 'utf8');
    assert.doesNotMatch(text, bad, f);
  }
});

// The only GitHub accounts a fixture may name: the owner's public account, the replacement for the one fork owner, and the
// `referrer-N` replacements for outside accounts. A new login in a fixture fails the test until it is added here on purpose.
const ALLOWED_LOGINS = [/^oficiallyAkshay$/, /^forker-one$/, /^referrer-\d+$/];
const URL_OWNER = /(?:api\.github\.com\/(?:users|repos|orgs)|(?<![\w.])github\.com)\/([A-Za-z0-9][A-Za-z0-9-]*)/g;

function loginsIn(name, text) {
  const found = new Set();
  for (const m of text.matchAll(/"login":\s*"([^"]*)"/g)) found.add(m[1]);
  for (const m of text.matchAll(/"full_name":\s*"([^"/]*)\//g)) found.add(m[1]);
  for (const m of text.matchAll(URL_OWNER)) found.add(m[1]);
  return [...found].filter((l) => !ALLOWED_LOGINS.some((re) => re.test(l))).map((l) => `${name}: ${l}`);
}

test('no fixture names a login that is not on the allow-list', () => {
  for (const f of files) assert.deepEqual(loginsIn(f, fs.readFileSync(path.join(dir, f), 'utf8')), []);
});

test('the login check fires on a planted login, owner and address', () => {
  assert.deepEqual(loginsIn('x.json', '{"owner": {"login": "someone-else"}}'), ['x.json: someone-else']);
  assert.deepEqual(loginsIn('x.json', '{"full_name": "stranger/tool"}'), ['x.json: stranger']);
  assert.deepEqual(loginsIn('x.json', '{"url": "https://api.github.com/users/stranger/starred"}'), ['x.json: stranger']);
  assert.deepEqual(loginsIn('x.json', '{"login": "forker-one", "x": "https://github.com/referrer-3/r"}'), []);
});

test('the recorded Clonometer file has the keys the reader needs', () => {
  const c = JSON.parse(fs.readFileSync(path.join(dir, 'clonometer-clones.json'), 'utf8'));
  for (const k of ['total', 'last7', 'since', 'updated', 'window']) assert.ok(k in c, k);
  assert.equal(typeof c.total, 'number');
});

test('the repository payload carries the fields the GitHub adapter reads', () => {
  const r = JSON.parse(fs.readFileSync(path.join(dir, 'repository.json'), 'utf8'));
  for (const k of ['stargazers_count', 'forks_count', 'subscribers_count', 'pushed_at']) assert.ok(k in r, k);
});

test('every fixture is listed in the fixture index', () => {
  const index = fs.readFileSync(path.join(dir, 'README.md'), 'utf8');
  for (const f of files.filter((x) => x !== 'README.md')) assert.ok(index.includes(f), `${f} missing from README.md`);
});
