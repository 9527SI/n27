import { readFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { checkModules, info } from './project.mjs';
import { versionedStore } from './store.mjs';

const unknown = {
  severity: 'review', code: 'layout-unverified',
  message: 'Could not confirm the existing pnpm layout. Check the original store and test in a clean copy.',
};

// The pinned pnpm writes JSON under the historical .yaml filename. Do not
// execute project code, parse arbitrary YAML or visit paths from this file.
export function inspectLayout(root, store) {
  checkModules(root);
  const modules = join(root, 'node_modules');
  const path = join(modules, '.modules.yaml');
  const entry = info(path);
  if (!entry) return;
  if (entry.size > 8n * 1024n * 1024n) return { ...unknown };
  let metadata;
  try { metadata = JSON.parse(readFileSync(path, 'utf8')); }
  catch { return { ...unknown }; }
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return { ...unknown };
  const { storeDir, virtualStoreDir, nodeLinker } = metadata;
  if (store && typeof storeDir === 'string' && isAbsolute(storeDir)) {
    const expected = versionedStore(store);
    // pnpm 10 also recognizes the legacy v3 directory next to its v10 store.
    if (relative(expected, storeDir) && relative(join(expected, '..', 'v3'), storeDir)) {
      return {
        severity: 'blocked', code: 'store-mismatch',
        message: 'Existing dependencies use a different store. Restore the original N27_STORE_DIR or test in a clean copy.',
      };
    }
  }
  if ((nodeLinker && nodeLinker !== 'isolated') ||
      (typeof virtualStoreDir === 'string' && virtualStoreDir &&
        relative(join(modules, '.pnpm'), resolve(modules, virtualStoreDir)))) {
    return {
      severity: 'blocked', code: 'layout-mismatch',
      message: 'The installed layout differs from the isolated node_modules/.pnpm layout. Test in a clean copy.',
    };
  }
  if (typeof storeDir !== 'string' || !isAbsolute(storeDir)) return { ...unknown };
}
