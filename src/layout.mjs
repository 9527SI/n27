import { isAbsolute, join, relative, resolve } from 'node:path';
import { checkModules, info, readSmall } from './project.mjs';
import { versionedStore } from './store.mjs';

export const productionLockMessage = 'A production install requires pnpm-lock.yaml. Prepare the lockfile separately and use a clean copy.';
export const optionalLockMessage = 'Omitting optional dependencies requires pnpm-lock.yaml. Prepare the lockfile separately and use a clean copy.';

const blocked = (code, message) => ({ issue: { severity: 'blocked', code, message } });
const unknown = () => blocked('layout-unverified',
  'Could not confirm the existing pnpm layout and dependency selection. Check the original settings and test in a clean copy.');

function knownSelection(included) {
  return typeof included?.dependencies === 'boolean' &&
    typeof included.devDependencies === 'boolean' &&
    typeof included.optionalDependencies === 'boolean' &&
    (included.dependencies || (included.devDependencies && !included.optionalDependencies));
}

// The pinned pnpm writes JSON under the historical .yaml filename. Do not
// execute project code, parse arbitrary YAML or visit paths from this file.
export function inspectLayout(root, store, { production = false, omitOptional = false } = {}) {
  checkModules(root);
  const modules = join(root, 'node_modules');
  const path = join(modules, '.modules.yaml');
  const entry = info(path);
  if (!entry) return {};
  let metadata;
  try { metadata = JSON.parse(readSmall(path, 8n * 1024n * 1024n, entry).toString('utf8')); }
  catch { return unknown(); }
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return unknown();
  const { storeDir, virtualStoreDir, nodeLinker, included } = metadata;
  if (store && typeof storeDir === 'string' && isAbsolute(storeDir)) {
    const expected = versionedStore(store);
    // pnpm 10 also recognizes the legacy v3 directory next to its v10 store.
    if (relative(expected, storeDir) && relative(join(expected, '..', 'v3'), storeDir)) {
      return blocked('store-mismatch',
        'Existing dependencies use a different store. Restore the original N27_STORE_DIR or test in a clean copy.');
    }
  }
  if ((nodeLinker && nodeLinker !== 'isolated') ||
      (typeof virtualStoreDir === 'string' && virtualStoreDir &&
        relative(join(modules, '.pnpm'), resolve(modules, virtualStoreDir)))) {
    return blocked('layout-mismatch',
      'The installed layout differs from the isolated node_modules/.pnpm layout. Test in a clean copy.');
  }
  if (typeof storeDir !== 'string' || !isAbsolute(storeDir) || nodeLinker !== 'isolated' ||
      typeof virtualStoreDir !== 'string' || !virtualStoreDir || !knownSelection(included)) return unknown();
  // pnpm can prune one dependency category without recreating node_modules.
  const { dependencies, devDependencies, optionalDependencies } = included;
  const selection = { dependencies, devDependencies, optionalDependencies };
  if (production && devDependencies) {
    return { included: selection, ...blocked('production-layout',
      'The existing install may contain development dependencies. Use --prod in a clean copy with its own node_modules.') };
  }
  if (omitOptional && optionalDependencies) {
    return { included: selection, ...blocked('optional-layout',
      'The existing install includes the optional dependency category. Use --no-optional in a clean copy with its own node_modules.') };
  }
  return { included: selection };
}
