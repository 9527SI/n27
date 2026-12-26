import { lstat } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { info, localDirectory, physicalPath } from '../project.mjs';
import { storeLocation, versionedStore } from '../store.mjs';
import { countAlias, fileAllocation, linkKey, linkSnapshot } from './links.mjs';
import { concurrency, runQueue } from './queue.mjs';
import { walk } from './walk.mjs';

export function contains(root, child) {
  const path = relative(root, child);
  return !isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep);
}

// Never select a default store, follow project metadata, or scan an arbitrary
// parent directory. Limit the walk to recognized pnpm 10 data subdirectories.
export function storeFolders(roots, input, directories, lookup = false) {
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
  if (lookup) {
    // Validate the layout, but only monitor the files being queried.
    localDirectory(folders[1]);
    directories.set(folders[0], localDirectory(folders[0]));
    return folders;
  }
  const projects = join(version, 'projects');
  if (info(projects)) folders.push(projects);
  for (const folder of folders) directories.set(folder, localDirectory(folder));
  return folders;
}

// Probe only pnpm's two canonical paths for each selected SHA-512 address.
// No store listings, index reads or size totals. A path is never proof of a
// content match. StoreCopies verifies candidate bytes against project hashes.
async function lookupFiles(root, directories, copies, visit, signal, progress) {
  const device = directories.get(root).dev;
  const work = copies.addresses(device);
  const missing = new Set();
  let addresses = 0;
  async function worker(_, stop) {
    for (const [address, group] of work) {
      stop.throwIfAborted();
      addresses++;
      const shard = join(root, address.slice(0, 2));
      if (missing.has(shard)) continue;
      if (!directories.has(shard)) {
        if (!info(shard)) {
          missing.add(shard);
          continue;
        }
        const directory = localDirectory(shard);
        if (directory.dev !== device) throw new Error('Unexpected device in store content directory.');
        directories.set(shard, directory);
      }
      for (const suffix of ['', '-exec']) {
        const path = join(shard, address.slice(2) + suffix);
        const stat = await lstat(path, { bigint: true }).catch(error => {
          if (error.code !== 'ENOENT') throw error;
        });
        stop.throwIfAborted();
        if (!stat) continue;
        if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Expected a regular pnpm content file.');
        if (stat.dev !== device) continue;
        const hashedGroup = visit(path, stat, group);
        copies.addCandidate(group, path, stat, hashedGroup);
        const tick = progress?.files(1);
        if (tick) await tick;
      }
    }
  }
  await runQueue(Array.from({ length: concurrency }), worker, signal);
  return addresses;
}

export async function measureStore(folders, nodes, projectBytes, { signal, copies, progress, accept, lookupDirectories, projectAllocation }) {
  let files = 0, sharedFiles = 0, logical = 0n, unique = 0n, shared = 0n;
  const allocation = projectAllocation !== undefined;
  let uniqueFiles = 0, allocated = 0n, sharedAllocation = 0n;
  function visit(_, stat, group) {
    const { size } = stat;
    let hashedGroup;
    files++;
    logical += size;
    const key = linkKey(stat);
    const prior = key ? nodes.get(key) : undefined;
    const bytes = allocation ? fileAllocation(stat, prior) : undefined;
    if (bytes === null) allocated = null;
    if (key) {
      if (lookupDirectories && prior?.file?.storeGroup !== group) return;
      if (!prior) {
        const entry = linkSnapshot(stat);
        if (allocation) entry.blocks = stat.blocks;
        entry.inStore = true;
        nodes.set(key, entry);
      } else {
        countAlias(prior, stat);
        if (prior.inStore) return prior.file?.storeGroup;
        // First store path for a file already observed in a project. Leave
        // the project's link-scope totals unchanged.
        prior.inStore = true;
        copies?.shared(prior.file);
        sharedFiles++;
        shared += size;
        if (allocation && allocated !== null) sharedAllocation += bytes;
        // All project aliases have been seen. A mixed-name ID no longer
        // belongs to a package, but still contributes to the shared total.
        if (prior.package) prior.package.shared += size;
        if (prior.projectRow) prior.projectRow.storeShared += size;
        hashedGroup = prior.file?.storeGroup;
      }
    }
    unique += size;
    if (allocation && allocated !== null) {
      uniqueFiles++;
      allocated += bytes;
    }
    return hashedGroup;
  }
  if (lookupDirectories) {
    const addresses = await lookupFiles(folders[0], lookupDirectories, copies, visit, signal, progress);
    return { addresses, files, sharedFiles, sharedBytes: String(shared) };
  }
  // Only the files tree contains content addresses. The index and project
  // records contribute to the size measurement but are never opened here.
  for (const folder of folders) {
    if (copies && folder === folders[0]) {
      await walk(folder, (path, stat, _, stop) => {
        // Mark file IDs shared before considering a same-size match.
        const hashedGroup = visit(path, stat);
        return copies.candidate(folder, path, stat, stop, hashedGroup);
      }, signal, { progress, accept });
    } else await walk(folder, visit, signal, { progress, accept });
  }
  return {
    files, logicalBytes: String(logical), uniqueFileBytes: String(unique),
    sharedFiles, sharedBytes: String(shared),
    combinedUniqueFileBytes: String(projectBytes + unique - shared),
    ...(allocation && { allocation: allocated === null || projectAllocation === null ? null : {
      uniqueFiles, bytes: String(allocated), sharedBytes: String(sharedAllocation),
      combinedBytes: String(projectAllocation + allocated - sharedAllocation),
    } }),
  };
}
