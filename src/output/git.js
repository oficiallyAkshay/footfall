// The one place that runs git. A function of (directory, arguments, { input, env }) returning the output text.
// The writer takes it as an option so a test can watch the calls; there is no other use for the seam.

import { execFileSync } from 'node:child_process';

export function git(dir, args, { input, env } = {}) {
  return execFileSync('git', args, { cwd: dir, input, env: { ...process.env, ...env }, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
}
