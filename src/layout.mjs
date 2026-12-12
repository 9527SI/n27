import { isAbsolute, join, relative, resolve } from 'node:path';
import { readSmall } from './project.mjs';
import { checkModules } from './modules.mjs';
import { versionedStore } from './store.mjs';

export const productionLockMessage = 'A production install requires pnpm-lock.yaml. Prepare the lockfile separately and use a clean copy.';
export const optionalLockMessage = 'Omitting optional dependencies requires pnpm-lock.yaml. Prepare the lockfile separately and use a clean copy.';

const blocked = (code, message) => ({ issue: { severity: 'blocked', code, message } });
const unknown = () => blocked('layout-unverified',
  'Could not confirm the existing pnpm layout and dependency selection. Check the original settings and test in a clean copy.');
// Layout written by the pinned pnpm engine. Changing it can trigger a
// request to recreate node_modules even when the store and linker match.
const supportedLayout = 5;

function knownSelection(included) {
  return typeof included?.dependencies === 'boolean' &&
    typeof included.devDependencies === 'boolean' &&
    typeof included.optionalDependencies === 'boolean' &&
    (included.dependencies || (included.devDependencies && !included.optionalDependencies));
}

// The pinned pnpm writes JSON under the historical .yaml filename. Do not
// execute project code, parse arbitrary YAML or visit paths from this file.
export function inspectLayout(root, store, { production = false, omitOptional = false } = {}) {
  const layout = checkModules(root);
  if (!layout) return {};
  if (layout.links) {
    return checkSelection({ dependencies: true, devDependencies: true, optionalDependencies: true }, production, omitOptional);
  }
  const modules = join(root, 'node_modules');
  const { path, entry } = layout;
  let metadata;
  try {
    const contents = readSmall(path, 8n * 1024n * 1024n, entry);
    metadata = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(contents));
  }
  catch { return unknown(); }
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return unknown();
  const { storeDir, virtualStoreDir, nodeLinker, included, layoutVersion } = metadata;
  if (!Number.isSafeInteger(layoutVersion) || layoutVersion < 1 ||
      typeof storeDir !== 'string' || !isAbsolute(storeDir) || storeDir.includes('\0') ||
      typeof virtualStoreDir !== 'string' || !virtualStoreDir || virtualStoreDir.includes('\0')) return unknown();
  if (layoutVersion !== supportedLayout) {
    return blocked('layout-mismatch',
      'This pnpm layout version differs from the bundled engine. Preserve the current installation and test in a clean copy.');
  }
  if (store) {
    const expected = versionedStore(store);
    // pnpm 10 also recognizes the legacy v3 directory next to its v10 store.
    if (relative(expected, storeDir) && relative(join(expected, '..', 'v3'), storeDir)) {
      return blocked('store-mismatch',
        'Existing dependencies use a different store. Restore the original N27_STORE_DIR or test in a clean copy.');
    }
  }
  if ((nodeLinker && nodeLinker !== 'isolated') ||
      relative(join(modules, '.pnpm'), resolve(modules, virtualStoreDir))) {
    return blocked('layout-mismatch',
      'The installed layout differs from the isolated node_modules/.pnpm layout. Test in a clean copy.');
  }
  if (nodeLinker !== 'isolated' || !knownSelection(included)) return unknown();
  return checkSelection(included, production, omitOptional);
}

function checkSelection(included, production, omitOptional) {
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
