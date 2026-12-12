import { constants, copyFileSync, lstatSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// Node 22 on Windows can misencode non-ASCII paths in recursive cpSync.
// Use the single-file API and create each destination exclusively.
export function copyTree(source, destination) {
  const entry = lstatSync(source);
  if (entry.isFile()) {
    copyFileSync(source, destination, constants.COPYFILE_EXCL);
    return;
  }
  if (!entry.isDirectory() || entry.isSymbolicLink()) {
    throw new Error('Bundle contains a linked or unsupported entry: ' + source);
  }
  mkdirSync(destination);
  for (const name of readdirSync(source)) {
    copyTree(join(source, name), join(destination, name));
  }
}
