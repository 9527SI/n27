import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { info, localDirectory, physicalPath } from '../project.mjs';
import { storeLocation, versionedStore } from '../store.mjs';
import { countAlias, linkKey } from './links.mjs';
import { walk } from './walk.mjs';

function contains(root, child) {
  const path = relative(root, child);
  return !isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep);
}

// Never select a default store, follow project metadata, or scan an arbitrary
// parent directory. Limit the walk to recognized pnpm 10 data subdirectories.
export function storeFolders(roots, input, directories) {
  if (!roots.length || typeof input !== 'string' || !input.trim() || input.includes('\0')) {
    throw new TypeError('Pass an explicit pnpm 10 store directory.');
  }
  const base = resolve(input);
  const version = versionedStore(base);
  if (base !== version) localDirectory(base);
  directories.set(version, localDirectory(version));
  storeLocation(roots[0], base);
  const parent = physicalPath(base);
  const data = base === version ? parent : physicalPath(version);
  if (roots.some(root => !relative(root, parent) || contains(data, root))) {
    throw new Error('Store and project directories overlap. Select separate roots.');
  }
  const folders = [join(version, 'files'), join(version, 'index')];
  const projects = join(version, 'projects');
  if (info(projects)) folders.push(projects);
  for (const folder of folders) directories.set(folder, localDirectory(folder));
  return folders;
}

export async function measureStore(folders, nodes, projectBytes, { signal, copies, progress }) {
  let files = 0, sharedFiles = 0, logical = 0n, unique = 0n, shared = 0n;
  function visit(_, stat) {
    const { nlink, size } = stat;
    files++;
    logical += size;
    const key = linkKey(stat);
    if (key) {
      const prior = nodes.get(key);
      if (!prior) {
        nodes.set(key, { nlink, size, remaining: nlink - 1n, inStore: true });
      } else {
        countAlias(prior, stat);
        if (prior.inStore) return;
        // First store path for a file already observed in a project. Leave
        // the project's link-scope totals unchanged.
        prior.inStore = true;
        copies?.shared(prior.file);
        sharedFiles++;
        shared += size;
        // All project aliases have been seen. A mixed-name ID no longer
        // belongs to a package, but still contributes to the shared total.
        if (prior.package) prior.package.shared += size;
        if (prior.projectRow) prior.projectRow.storeShared += size;
      }
    }
    unique += size;
  }
  // Only the files tree contains content addresses. The index and project
  // records contribute to the size measurement but are never opened here.
  for (const folder of folders) {
    if (copies && folder === folders[0]) {
      await walk(folder, (path, stat, _, stop) => {
        // Mark file IDs shared before considering a same-size match.
        visit(path, stat);
        return copies.candidate(folder, path, stat, stop);
      }, signal, { progress });
    } else await walk(folder, visit, signal, { progress });
  }
  return {
    files, logicalBytes: String(logical), uniqueFileBytes: String(unique),
    sharedFiles, sharedBytes: String(shared),
    combinedUniqueFileBytes: String(projectBytes + unique - shared),
  };
}
