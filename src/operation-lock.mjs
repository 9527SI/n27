import { closeSync, fstatSync, openSync, unlinkSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { info, localDirectory, sameEntry } from './project.mjs';

// Dependency-only operations keep their marker inside node_modules. Each side
// checks the other marker *after* exclusive creation, including on recovery.
// Only the process that created it may release it.
export function withProjectLock(root, operation) {
  const directory = localDirectory(root);
  const marker = join(root, '.n27-migration.lock');
  let fd;
  try { fd = openSync(marker, 'wx', 0o600); }
  catch (err) {
    if (err.code === 'EEXIST') {
      throw new Error('An N27 operation is running or interrupted. Inspect the project and any backup before removing .n27-migration.lock.');
    }
    throw err;
  }
  let retain = false;
  try {
    const original = fstatSync(fd, { bigint: true });
    function ownsMarker() {
      if (!sameEntry(directory, info(root))) return false;
      const entry = info(marker);
      return sameEntry(original, entry) && entry.isFile() && entry.nlink === 1n && entry.size === 0n &&
        entry.mtimeNs === original.mtimeNs && entry.ctimeNs === original.ctimeNs;
    }
    function verifyMarker() {
      if (!ownsMarker()) throw new Error('Project or N27 operation marker changed. Stop other writers and inspect the project.');
    }
    try {
      verifyMarker();
      const moduleLock = basename(root).toLowerCase() === 'node_modules';
      const other = moduleLock ? dirname(root) : join(root, 'node_modules');
      if ((moduleLock || info(other)?.isDirectory()) && info(join(other, '.n27-migration.lock'))) {
        throw new Error('Another N27 operation is running or interrupted. Inspect its marker and recovery data.');
      }
      return operation(() => { retain = true; }, verifyMarker);
    } finally {
      if (!retain && ownsMarker()) unlinkSync(marker);
    }
  } finally { closeSync(fd); }
}
