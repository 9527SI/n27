import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { checkStandalone, info, localDirectory, lockfiles, physicalPath, readManifest, readSmall, regular, sameContents, sameEntry } from './project.mjs';
import { isPackageName } from './package-name.mjs';
import { versionedStore } from './store.mjs';

const lockLimit = 32n * 1024n * 1024n;

function registrySpec(spec) {
  if (typeof spec !== 'string' || !spec.trim()) return false;
  if (spec.startsWith('npm:')) {
    const alias = spec.slice(4);
    const separator = alias.indexOf('@', 1);
    if (separator < 0) return isPackageName(alias);
    if (!isPackageName(alias.slice(0, separator))) return false;
    spec = alias.slice(separator + 1);
  }
  return /^[a-z0-9*~^<>=| .+_-]+$/i.test(spec) && !/^\./.test(spec.trim());
}

// The bundled engine checks the frozen lock. Limit this shortcut to trusted
// standalone registry installs. Moving path-based inputs changes their meaning.
function checkSources(pkg, data) {
  const unsupported = () => {
    throw new Error('Runtime needs registry packages and a standalone pnpm 10 lockfile. For local sources or patches, prepare a separate project and use n27 install --prod.');
  };
  if (pkg.pnpm?.patchedDependencies || pkg.pnpm?.configDependencies || pkg.devEngines?.runtime) unsupported();
  for (const value of Object.values(pkg.pnpm?.overrides ?? {})) {
    const reference = typeof value === 'string' && value.startsWith('$') && isPackageName(value.slice(1));
    if (!reference && !registrySpec(value)) unsupported();
  }
  for (const kind of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
    if (!Object.hasOwn(pkg, kind)) continue;
    const group = pkg[kind];
    if (!group || typeof group !== 'object' || Array.isArray(group)) unsupported();
    for (const [name, spec] of Object.entries(group)) {
      if (!isPackageName(name) || !registrySpec(spec)) unsupported();
    }
  }
  let lock;
  try { lock = new TextDecoder('utf-8', { fatal: true }).decode(data); }
  catch { unsupported(); }
  if (!/^lockfileVersion: '9\.0'\r?\n/.test(lock) || !/^importers:\r?\n(?:\r?\n)?  \.:/m.test(lock) ||
      /\b(?:file|link|workspace|patch|git\+\w+):\S|^patchedDependencies:|\0/im.test(lock)) unsupported();
  let importers = false;
  for (const line of lock.split(/\r?\n/)) {
    if (line && !line.startsWith(' ')) importers = line === 'importers:';
    if (importers && /^  \S/.test(line) && !line.startsWith('  .:')) unsupported();
    if (!line.startsWith('    resolution:')) continue;
    const match = /^    resolution: \{integrity: sha(?:1|256|384|512)-[a-z0-9+/=]+(?:, tarball: (https?:\/\/[^{}\s]+))?\}$/i.exec(line);
    if (!match) unsupported();
    if (match[1]) {
      let url;
      try { url = new URL(match[1]); }
      catch { unsupported(); }
      if (url.username || url.password || url.search || url.hash) unsupported();
    }
  }
}

export function runtimeInputs(root) {
  const source = localDirectory(root);
  const { manifest, manifestStat, current, pkg } = readManifest(root);
  checkStandalone(root, pkg);
  if (pkg.packageManager !== undefined && (typeof pkg.packageManager !== 'string' || !/^pnpm@.+/.test(pkg.packageManager))) {
    throw new Error('Runtime requires a pnpm project. Review the packageManager field.');
  }
  const { hasPnpmLock, npmLocks, foreign } = lockfiles(root);
  if (!hasPnpmLock || npmLocks.length > 1 || foreign.length) {
    throw new Error('Runtime needs an existing pnpm-lock.yaml without conflicting lockfiles.');
  }
  const lock = join(root, 'pnpm-lock.yaml');
  const entry = regular(lock);
  if (entry.size > lockLimit) throw new Error('Runtime needs a pnpm-lock.yaml no larger than 32 MiB.');
  const bytes = readSmall(lock, lockLimit, entry);
  checkSources(pkg, bytes);
  function verify() {
    checkStandalone(root, pkg);
    const locks = lockfiles(root);
    if (locks.foreign.length || locks.npmLocks.join() !== npmLocks.join() ||
        !sameEntry(source, localDirectory(root)) || info(join(root, '.n27-migration.lock')) ||
        !sameEntry(manifestStat, regular(manifest)) || !sameEntry(entry, regular(lock)) ||
        !sameContents(manifest, current, manifestStat) || !sameContents(lock, bytes, entry)) {
      throw new Error('The source project changed or has an operation marker. Check the source before retrying.');
    }
  }
  return { pkg, files: new Map([['package.json', current], ['pnpm-lock.yaml', bytes]]), verify };
}

function contains(parent, target) {
  const name = relative(parent, target);
  return !isAbsolute(name) && name !== '..' && !name.startsWith('..' + sep);
}

function localTarget(input) {
  if (process.platform !== 'win32') return true;
  // Reject network, device and drive-relative paths before looking up
  // their parent. Do not let Windows silently rewrite a component.
  if (/^[\\/]|^[a-z]:(?![\\/])/i.test(input)) return false;
  return input.replace(/^[a-z]:/i, '').split(/[\\/]/).every(part =>
    part === '.' || part === '..' || !/[ .]$|[:<>|"?*]|^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i.test(part));
}

export function runtimeTarget(root, input, { configuredStore = false } = {}) {
  if (!localTarget(input)) throw new Error('Choose a local runtime directory with a valid name.');
  const path = resolve(root, input);
  const name = basename(path);
  const parent = dirname(path);
  let directory;
  try { directory = localDirectory(parent); }
  catch { throw new Error('Choose an existing physical parent directory without links for the new runtime.'); }
  const physical = join(physicalPath(parent), name);
  if (!directory.ino || !name || info(path) || contains(physicalPath(root), physical) ||
      physical.split(sep).some(part => /^(?:node_modules|\.git|\.n27-migration(?:\.lock|-.*))$/i.test(part))) {
    throw new Error('Choose a new runtime directory outside the source, node_modules, .git and migration backups.');
  }
  checkStandalone(parent, {});
  const check = created => {
    checkStandalone(parent, {});
    if (!sameEntry(directory, localDirectory(parent)) ||
        (created ? !sameEntry(created, localDirectory(path)) : info(path))) {
      throw new Error('The runtime destination changed or overlaps the store.');
    }
  };
  let snapshot;
  return {
    path,
    check,
    verify(store, method, created) {
      const data = versionedStore(store);
      let entries, base;
      try {
        // The engine's store path includes v10. An explicit N27_STORE_DIR
        // designates exactly the path the caller provided.
        base = physicalPath(configuredStore ? dirname(data) : store);
        entries = [data, join(data, 'files'), join(data, 'index')].map(localDirectory);
        if (entries.some(entry => !entry.ino)) throw new Error();
      } catch {
        throw new Error('Runtime needs a populated physical pnpm 10 store. Complete the source install first.');
      }
      if (snapshot && entries.some((entry, i) => !sameEntry(entry, snapshot[i]))) {
        throw new Error('The offline store changed. Review the store and retry.');
      }
      snapshot = entries;
      check(created);
      if (contains(base, physical)) throw new Error('The runtime destination changed or overlaps the store.');
      // The files directory can itself be a mount. Its files supply the links.
      const sameVolume = entries[0].dev === directory.dev && entries[1].dev === directory.dev;
      if (method === 'hardlink' && !sameVolume) {
        throw new Error('Hard links require the runtime directory and store on the same volume.');
      }
      return sameVolume ? 'same' : 'different';
    },
  };
}
