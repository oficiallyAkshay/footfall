// The Action script: runs `run` with the Action inputs, or one repair. Exempt from the changed-line rule in ci.
// Inputs (environment variables INPUT_*): config (path, default footfall.config.json), branch (overrides store_branch),
// repair (forget:<metric> or reset-state: runs once instead of the sources, exits 0 on success).
// Exit code: 0 ok, 1 nothing collected, 2 invalid input or state, 3 store failure, 4 published with hard failures.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { EXIT } from './core/contract.js';
import { loadConfig } from './core/loader.js';
import { createWriter } from './output/index.js';
import { run } from './run.js';

export async function main(env = process.env, cwd = process.cwd(), out = console) {
  const input = (name) => env[`INPUT_${name}`]?.trim() ?? '';
  const branch = input('BRANCH') || undefined;
  let raw;
  let config;
  try {
    raw = JSON.parse(fs.readFileSync(path.resolve(cwd, input('CONFIG') || 'footfall.config.json'), 'utf8'));
    config = loadConfig(raw, { branch }); // the resolved store branch is checked against Clonometer's branch here
  } catch (e) {
    out.error(e.name === 'AdapterError' ? `::error::${e.code}: ${e.message}` : '::error::CONFIG_INVALID: the config file cannot be read');
    return EXIT.INVALID;
  }
  const writer = createWriter({ dir: cwd });
  const repair = input('REPAIR');
  if (repair) {
    const metric = /^forget:(.+)$/.exec(repair)?.[1];
    if (!metric && repair !== 'reset-state') {
      out.error('::error::repair must be forget:<metric> or reset-state');
      return EXIT.INVALID;
    }
    try {
      if (metric) await writer.forgetFlip(metric, { branch: config.store_branch });
      else await writer.resetState({ branch: config.store_branch });
    } catch (e) {
      out.error(`::error::${e.code ?? 'STORE_FAILED'}: ${e.message}`);
      return e.code === 'STATE_INVALID' ? EXIT.INVALID : EXIT.STORE;
    }
    out.log(`repair ${repair}: done`);
    return EXIT.OK;
  }
  const result = await run({ config: raw, branch, env, root: cwd, writer });
  for (const line of result.log) out.log(line);
  // Each warning also goes to the job summary, so a green run with a source that is not ok says so on its page.
  const warned = result.log.filter((l) => l.startsWith('::warning::')).map((l) => `- ${l.slice('::warning::'.length)}`);
  if (warned.length > 0 && env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, `Footfall: ${warned.length} source(s) not ok\n\n${warned.join('\n')}\n`);
  for (const s of result.statuses) if (s.hard) out.error(`::error::source ${s.id}: ${s.code}`);
  if (result.exit !== EXIT.OK) out.error(`::error::exit ${result.exit}`);
  return result.exit;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await main();
