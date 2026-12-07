// Writes site/totals.json from the listed repositories' numbers files. The logic and its tests are in src/totals.js.
import { main } from '../src/totals.js';

process.exitCode = await main({ env: process.env });
