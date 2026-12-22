// The one place that runs git. A function of (directory, arguments, { input, env }) resolving to the output text.
// The writer takes it as an option so a test can watch the calls; there is no other use for the seam.
// It runs git without blocking, so several stores (the tests, each with its own temporary store) can work side by side.

import { execFile } from 'node:child_process';

export function git(dir, args, { input, env } = {}) {
  return new Promise((resolve, reject) => {
    const child = execFile('git', args, { cwd: dir, env: { ...process.env, ...env }, encoding: 'utf8' }, (error, stdout, stderr) => (error ? reject(Object.assign(error, { stderr })) : resolve(stdout)));
    child.stdin.end(input);
  });
}
