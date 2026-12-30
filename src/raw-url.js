import { NUMBERS_FILE } from './core/contract.js';

// The one raw address of a file of a repository's branch: the numbers file, a ledger file.
export const rawUrl = (repo, branch, file = NUMBERS_FILE) => `https://raw.githubusercontent.com/${repo}/${branch}/${file}`;
