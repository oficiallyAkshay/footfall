// A stub writer for the run tests. `run` loads the real writer from src/output/index.js (Enrich writes it).
// Same shape: readState() gives the previous State or null; write(input) stores one run.
// This module is also loadable by path, with a default instance, to test the loading itself.

import { parseState } from '../../src/output/build.js';

export function createStubWriter({ state = null, failRead = false, failWrite = false } = {}) {
  const writes = [];
  return {
    writes,
    async readState() {
      if (failRead) throw new Error('store unreadable');
      return state === null ? null : parseState(JSON.stringify(state)); // as the real writer reads it
    },
    async write(input) {
      if (failWrite) throw new Error('store refused the push');
      writes.push(input);
    },
  };
}

const instance = createStubWriter();
export const { readState, write, writes } = instance;
