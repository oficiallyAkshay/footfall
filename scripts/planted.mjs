// The daily drill. `node scripts/planted.mjs run <dir>` writes <dir>/status/planted.json from 12 planted answers.
// `node scripts/planted.mjs fail <dir>` writes it with ok false for every item (a run that failed). Logic and tests: src/planted.js.
import fs from 'node:fs';
import path from 'node:path';
import { drill, planted } from '../src/planted.js';

const [mode, dir] = process.argv.slice(2);
if (!dir || !['run', 'fail'].includes(mode)) {
  console.error('usage: node scripts/planted.mjs run|fail <dir>');
  process.exitCode = 2;
} else {
  const items = mode === 'run' ? await drill().catch(() => null) : null;
  fs.mkdirSync(path.join(dir, 'status'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'status', 'planted.json'), `${JSON.stringify(planted(items), null, 2)}\n`);
}
