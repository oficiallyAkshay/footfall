// The one place a config file is read from disk. Callers check the parsed object with their own loader.

import fs from 'node:fs';
import path from 'node:path';

export const readConfigFile = (cwd, name) => JSON.parse(fs.readFileSync(path.resolve(cwd, name), 'utf8'));
