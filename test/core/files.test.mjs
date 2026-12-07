import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createFileReader } from '../../src/core/files.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'footfall-files-'));
const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'footfall-outside-'));
fs.mkdirSync(path.join(dir, 'root'));
fs.writeFileSync(path.join(dir, 'root', 'a.json'), '{"n":1}');
fs.writeFileSync(path.join(dir, 'root', 'bad.json'), 'nope');
fs.writeFileSync(path.join(outside, 'secret.txt'), 'private');
fs.symlinkSync(path.join(outside, 'secret.txt'), path.join(dir, 'root', 'link.txt'));
fs.symlinkSync(outside, path.join(dir, 'root', 'linkdir'));
const files = createFileReader(path.join(dir, 'root'));
const rejectsWith = (p, c) => assert.rejects(p, (e) => e.code === c);

test('file reader reads text and JSON inside the root', async () => {
  assert.deepEqual(await files.readJson('a.json'), { n: 1 });
  assert.equal(await files.readText('a.json'), '{"n":1}');
});

test('file reader refuses path escape', async () => {
  await rejectsWith(files.readText('../root/a.json'), 'PATH_ESCAPE');
  await rejectsWith(files.readText(path.join(outside, 'secret.txt')), 'PATH_ESCAPE');
  await rejectsWith(files.readText('link.txt'), 'PATH_ESCAPE');
  await rejectsWith(files.readText('linkdir/secret.txt'), 'PATH_ESCAPE');
  await rejectsWith(files.readText(42), 'PATH_ESCAPE');
});

test('file reader reports an absent file and a file that is not JSON', async () => {
  await rejectsWith(files.readText('missing.json'), 'FILE_ABSENT');
  await rejectsWith(files.readJson('bad.json'), 'BAD_RESPONSE');
  await rejectsWith(files.readJson('missing.json'), 'FILE_ABSENT');
});

test('file reader offers no way to write', () => {
  assert.deepEqual(Object.keys(files).sort(), ['readJson', 'readText']);
});
