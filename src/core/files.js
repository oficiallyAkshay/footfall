// Read-only file access inside one root (the repository or the checked-out store branch).
// A path with `..`, an absolute path, or a symlink that leads out of the root is refused.

import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { AdapterError } from './contract.js';

export function createFileReader(root) {
  async function resolve(rel) {
    if (typeof rel !== 'string' || path.isAbsolute(rel) || rel.split(/[\\/]/).includes('..')) throw new AdapterError('PATH_ESCAPE', `path ${rel} is outside the root`);
    const base = await fs.realpath(root);
    let real;
    try {
      real = await fs.realpath(path.join(base, rel));
    } catch {
      throw new AdapterError('FILE_ABSENT', `file ${rel} is absent`);
    }
    if (real !== base && !real.startsWith(base + path.sep)) throw new AdapterError('PATH_ESCAPE', `path ${rel} is outside the root`);
    return real;
  }

  const readText = async (rel) => fs.readFile(await resolve(rel), 'utf8');
  const readJson = async (rel) => {
    try {
      return JSON.parse(await readText(rel));
    } catch (e) {
      throw e instanceof AdapterError ? e : new AdapterError('BAD_RESPONSE', `file ${rel} is not valid JSON`);
    }
  };
  return { readText, readJson };
}

// Write access to local files for the page jobs (totals and products). `readJson` is null when the file is absent or unreadable.
// writeJson with `unless` skips the write when that function says the old file already holds the new one.
export function createFileWriter(root) {
  const at = (rel) => path.resolve(root, rel);
  return {
    readJson(rel) {
      try {
        return JSON.parse(fsSync.readFileSync(at(rel), 'utf8'));
      } catch {
        return null;
      }
    },
    writeJson(rel, value, unless) {
      if (unless?.(this.readJson(rel))) return false;
      fsSync.mkdirSync(path.dirname(at(rel)), { recursive: true });
      fsSync.writeFileSync(at(rel), `${JSON.stringify(value, null, 2)}\n`);
      return true;
    },
    writeText(rel, text) {
      fsSync.mkdirSync(path.dirname(at(rel)), { recursive: true });
      fsSync.writeFileSync(at(rel), text);
    },
  };
}
