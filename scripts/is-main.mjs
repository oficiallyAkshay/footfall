// True when the script that owns metaUrl was started directly, also through a linked path.
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";

export function isMain(metaUrl) {
  const started = process.argv[1];
  return Boolean(started) && metaUrl === pathToFileURL(realpathSync(started)).href;
}
