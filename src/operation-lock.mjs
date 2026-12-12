import { closeSync, fstatSync, openSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { info, sameEntry } from './project.mjs';

// All mutations share one exclusive marker, including recovery after interruption.
// Only the process that created it may release it.
export function withProjectLock(root, operation) {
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
    try { return operation(() => { retain = true; }); }
    finally {
      if (!retain && sameEntry(original, info(marker))) unlinkSync(marker);
    }
  } finally { closeSync(fd); }
}
