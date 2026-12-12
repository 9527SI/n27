import {
  closeSync, constants, copyFileSync, fstatSync, lstatSync, mkdirSync, openSync, readSync, readdirSync,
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
export function sameTree(source, destination, { separateEngine = false } = {}) {
  const left = Buffer.allocUnsafe(64 * 1024);
  const right = Buffer.allocUnsafe(left.length);

  const options = { bigint: true, throwIfNoEntry: false };
  function unchanged(before, after) {
    return after && before.dev === after.dev && before.ino === after.ino && before.size === after.size &&
      before.nlink === after.nlink && before.mtimeNs === after.mtimeNs && before.ctimeNs === after.ctimeNs;
  }

  function equalFiles(a, b, original, installed) {
    const size = Number(original.size);
    if (!Number.isSafeInteger(size)) return false;
    const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
    const first = openSync(a, flags);
    try {
      const second = openSync(b, flags);
      try {
        if (!unchanged(original, fstatSync(first, options)) || !unchanged(installed, fstatSync(second, options))) return false;
        for (let offset = 0; offset < size; offset += left.length) {
          const n = Math.min(left.length, size - offset);
          if (readSync(first, left, 0, n, offset) !== n ||
              readSync(second, right, 0, n, offset) !== n ||
              left.compare(right, 0, n, 0, n) !== 0) return false;
        }
        return unchanged(original, fstatSync(first, options)) && unchanged(installed, fstatSync(second, options));
      } finally { closeSync(second); }
    } finally { closeSync(first); }
  }

  function matches(a, b) {
    const original = lstatSync(a, options);
    const installed = lstatSync(b, options);
    if (!original || !installed || original.isSymbolicLink() || installed.isSymbolicLink()) return false;
    if (original.isFile()) {
      if (!installed.isFile() || installed.nlink !== 1n || installed.size !== original.size ||
          !equalFiles(a, b, original, installed)) return false;
    } else {
      if (!original.isDirectory() || !installed.isDirectory()) return false;
      const entries = readdirSync(a).filter(name => !(separateEngine && a === source && name === 'node_modules'));
      const names = new Set(readdirSync(b));
      // The destination must have no local node_modules that could take
      // precedence over the verified engine in its parent directory.
      if (entries.length !== names.size ||
          !entries.every(name => names.has(name) && matches(join(a, name), join(b, name)))) return false;
    }
    return unchanged(original, lstatSync(a, options)) && unchanged(installed, lstatSync(b, options));
  }

  return matches(source, destination);
}
