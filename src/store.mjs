import { lstatSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

const under = (root, target) => {
  const r = relative(root, target);
  return !isAbsolute(r) && r !== '..' && !r.startsWith('..' + sep);
};

// Resolve only existing ancestors so a preflight never has to create a store.
// This compares filesystem devices, not permissions or hard-link support.
export function storeLocation(project, store = process.env.N27_STORE_DIR) {
  if (!store) return { source: 'engine', volume: 'unknown' };
  if (!isAbsolute(store)) throw new Error('N27_STORE_DIR must be an absolute path.');
  const root = realpathSync(project);
  const path = resolve(store);
  let existing = path;
  const suffix = [];
  while (!lstatSync(existing, { throwIfNoEntry: false })) {
    const parent = dirname(existing);
    if (parent === existing) throw new Error('Cannot find a volume for N27_STORE_DIR.');
    suffix.push(basename(existing));
    existing = parent;
  }
  const location = statSync(existing, { bigint: true });
  if (!location.isDirectory()) throw new Error('N27_STORE_DIR must point to a directory.');
  const physical = join(realpathSync(existing), ...suffix.reverse());
  if ([path, physical].some(p => under(join(root, 'node_modules'), p) || relative(root, p) === '')) {
    throw new Error('Choose an N27_STORE_DIR outside node_modules and separate from the project root.');
  }
  const projectDevice = statSync(root, { bigint: true }).dev;
  return { source: 'N27_STORE_DIR', volume: location.dev === projectDevice ? 'same' : 'different' };
}
