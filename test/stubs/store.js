// A real store for the writer tests: a bare repository as the remote and a working clone with `origin` pointing at it.
// No network. `read` shows a file as it is on the remote branch, or null.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createWriter } from '../../src/output/index.js';

export const sh = (cwd, args, input) => execFileSync('git', args, { cwd, input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });

export function makeStore(options = {}) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'footfall-store-')));
  const remote = path.join(base, 'remote.git');
  const dir = path.join(base, 'work');
  sh(base, ['init', '--quiet', '--bare', remote]);
  sh(base, ['init', '--quiet', dir]);
  sh(dir, ['remote', 'add', 'origin', remote]);
  const read = (branch, file) => {
    try {
      return sh(remote, ['show', `${branch}:${file}`]);
    } catch {
      return null;
    }
  };
  const commits = (branch) => sh(remote, ['rev-list', '--count', branch]).trim();
  const put = (branch, files) => {
    const scratch = path.join(base, `put-${Math.random().toString(36).slice(2)}`);
    sh(base, ['clone', '--quiet', remote, scratch]);
    const exists = (() => {
      try {
        return Boolean(sh(remote, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`]));
      } catch {
        return false;
      }
    })();
    sh(scratch, exists ? ['checkout', '--quiet', '-B', branch, `origin/${branch}`] : ['checkout', '--quiet', '-B', branch]);
    for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(scratch, name), text);
    sh(scratch, ['add', '.']);
    sh(scratch, ['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '--quiet', '-m', 'competing commit']);
    sh(scratch, ['push', '--quiet', 'origin', `HEAD:refs/heads/${branch}`]);
  };
  return { base, remote, dir, read, commits, put, writer: createWriter({ dir, ...options }) };
}
