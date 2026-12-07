// Read-only file access inside one root (the repository or the checked-out store branch).
// A path with `..`, an absolute path, or a symlink that leads out of the root is refused.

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
