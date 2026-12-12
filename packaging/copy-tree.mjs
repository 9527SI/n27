import {
  closeSync, constants, copyFileSync, lstatSync, mkdirSync, openSync, readSync, readdirSync,
} from 'node:fs';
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

// Compare the extracted bundle with the active installation. Version strings
// and mtimes cannot establish equivalence for local builds or interrupted copies.
export function sameTree(source, destination) {
  const left = Buffer.allocUnsafe(64 * 1024);
  const right = Buffer.allocUnsafe(left.length);

  function equalFiles(a, b, size) {
    const first = openSync(a, 'r');
    try {
      const second = openSync(b, 'r');
      try {
        for (let offset = 0; offset < size; offset += left.length) {
          const n = Math.min(left.length, size - offset);
          if (readSync(first, left, 0, n, offset) !== n ||
              readSync(second, right, 0, n, offset) !== n ||
              left.compare(right, 0, n, 0, n) !== 0) return false;
        }
        return true;
      } finally { closeSync(second); }
    } finally { closeSync(first); }
  }

  function matches(a, b) {
    const original = lstatSync(a);
    const installed = lstatSync(b, { throwIfNoEntry: false });
    if (!installed || original.isSymbolicLink() || installed.isSymbolicLink()) return false;
    if (original.isFile()) {
      return installed.isFile() && installed.nlink === 1 && installed.size === original.size &&
        equalFiles(a, b, original.size);
    }
    if (!original.isDirectory() || !installed.isDirectory()) return false;
    const entries = readdirSync(a);
    const names = new Set(readdirSync(b));
    return entries.length === names.size &&
      entries.every(name => names.has(name) && matches(join(a, name), join(b, name)));
  }

  return matches(source, destination);
}
