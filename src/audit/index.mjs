import { lstat, realpath } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { digest } from './digest.mjs';
import { Candidates, screenLargeFiles } from './candidates.mjs';
import { linkKey, LinkScope, ProjectSharing } from './links.mjs';
import { concurrency, runQueue } from './queue.mjs';
import { PackageFootprints, PackageTotals } from './packages.mjs';
import { walk } from './walk.mjs';
import { StoreCopies } from './store-copies.mjs';
import { storeFolders, measureStore } from './store.mjs';

const stats = { bigint: true };
const identity = (s, path) => s.ino === 0n ? path : s.dev + ':' + s.ino;
const pathKey = process.platform === 'win32' ? path => path.toLowerCase() : path => path;

function rank(a, b) {
  if (a.bytes !== b.bytes) return a.bytes > b.bytes ? -1 : 1;
  return a.example < b.example ? -1 : a.example > b.example ? 1 : 0;
}

function promote(leaders, group, top) {
  const index = leaders.indexOf(group);
  if (index >= 0) leaders.splice(index, 1);
  else if (leaders.length === top && rank(group, leaders.at(-1)) >= 0) return;
  let start = 0, end = leaders.length;
  while (start < end) {
    const middle = (start + end) >>> 1;
    if (rank(group, leaders[middle]) < 0) end = middle;
    else start = middle + 1;
  }
  leaders.splice(start, 0, group);
  if (leaders.length > top) leaders.pop();
}

async function compareContents(groups, roots, top, signal, packages, copies) {
  let duplicate = 0n;
  const leaders = [];
  if (!groups.length) return { duplicate, leaders };
  // Share one iterator and four fixed buffers across all size groups.
  function* candidates() {
    while (groups.length) {
      const files = groups.pop();
      const bucket = { seen: new Map(), remaining: files.length };
      while (files.length) yield { file: files.pop(), bucket };
    }
  }
  const work = candidates();
  async function worker(buffer, stop) {
    for (const { file, bucket } of work) {
      stop.throwIfAborted();
      const key = copies ? await copies.project(file, buffer, stop) : await digest(file, buffer, stop);
      const { seen } = bucket;
      if (!top && !packages) {
        if (seen.has(key)) duplicate += file.size;
        else seen.set(key, true);
        continue;
      }
      const example = top && 'project-' + (file.project + 1) + '/' +
        relative(roots[file.project], file.path).split(sep).join('/');
      const group = seen.get(key);
      if (!group) {
        seen.set(key, { bytes: 0n, copies: 1, example, size: file.size, owner: file.owner });
      } else {
        duplicate += file.size;
        group.bytes += file.size;
        group.copies++;
        if (group.owner !== file.owner) group.owner = undefined;
        if (top) {
          if (example < group.example) group.example = example;
          promote(leaders, group, top);
        }
      }
      // Finalize after the last digest finishes, independent of completion order.
      if (packages && --bucket.remaining === 0) packages.collect(seen.values());
    }
  }
  const buffers = Array.from({ length: concurrency }, () => Buffer.allocUnsafe(128 * 1024));
  if (!copies) await screenLargeFiles(groups, buffers, signal);
  if (groups.length) await runQueue(buffers, worker, signal);
  return { duplicate, leaders };
}

async function projectRoots(paths, signal) {
  const roots = [];
  const seen = new Set(), trees = new Set();
  for (const input of paths) {
    signal?.throwIfAborted();
    const root = await realpath(resolve(input));
    const directory = join(root, 'node_modules');
    const dir = await lstat(directory, stats).catch(error => {
      if (error.code === 'ENOENT') throw new Error('No node_modules in ' + root);
      throw error;
    });
    if (!dir.isDirectory() || dir.isSymbolicLink()) throw new Error('Not a physical node_modules directory: ' + directory);
    const key = identity(dir, directory);
    if (seen.has(key)) continue;
    seen.add(key);
    trees.add(pathKey(directory));
    roots.push(root);
  }
  // Compare each root with its ancestors instead of all pairs of projects.
  for (const root of roots) {
    for (let path = root; ; path = dirname(path)) {
      if (trees.has(pathKey(path))) throw new Error('Audit roots overlap through node_modules: ' + root);
      if (path === dirname(path)) break;
    }
  }
  return roots;
}

export function validateRankings({ top, topPackages, largestPackages, linksOnly, package: packageName }) {
  if (!Number.isInteger(top) || top < 0 || top > 100 || (linksOnly && top)) {
    throw new RangeError('Use top 1–100 for a full audit or omit it when using linksOnly.');
  }
  if (!Number.isInteger(topPackages) || topPackages < 0 || topPackages > 100 ||
      (topPackages && (linksOnly || packageName))) {
    throw new RangeError('Use topPackages 1–100 for a full audit without a package filter.');
  }
  if (!Number.isInteger(largestPackages) || largestPackages < 0 || largestPackages > 100 ||
      (largestPackages && packageName)) {
    throw new RangeError('Use largestPackages 1–100 without a package filter.');
  }
}

export function validateStoreComparison({ compareStore, includeStore, linksOnly }) {
  if (typeof compareStore !== 'boolean') throw new TypeError('compareStore must be a boolean.');
  if (compareStore && (!includeStore || linksOnly)) {
    throw new TypeError('compareStore requires includeStore and is incompatible with linksOnly.');
  }
}

export async function audit(paths, { top = 0, topPackages = 0, largestPackages = 0, linksOnly = false, linkScope = false,
  projectSharing = false, redact = false, signal, includeStore, compareStore = false, package: packageName } = {}) {
  validateStoreComparison({ compareStore, includeStore, linksOnly });
  validateRankings({ top, topPackages, largestPackages, linksOnly, package: packageName });
  const packages = topPackages ? new PackageTotals() : null;
  const footprints = largestPackages ? new PackageFootprints() : null;
  const roots = await projectRoots(paths, signal);
  signal?.throwIfAborted();
  const folders = includeStore === undefined ? null : storeFolders(roots, includeStore);
  const sharing = projectSharing ? new ProjectSharing(roots.length) : null;
  const scope = linkScope || folders || footprints || sharing ? new LinkScope() : null;
  const projects = [], nodes = new Map(), candidates = new Candidates();
  let logical = 0n, unique = 0n;
  for (const [project, root] of roots.entries()) {
    let projectBytes = 0n, files = 0;
    const matchedFolders = await walk(join(root, 'node_modules'), (path, s, owner) => {
      projectBytes += s.size;
      files++;
      const key = linkKey(s);
      const entry = key ? nodes.get(key) : undefined;
      if (entry !== undefined) {
        // Parallel traversal must not change which alias appears in --top.
        const prior = scope ? scope.again(entry, s) : entry;
        sharing?.again(project, entry);
        footprints?.again(entry, owner);
        if (prior) {
          if (prior.project === project && path < prior.path) prior.path = path;
          if (packages && prior.owner !== owner) prior.owner = undefined;
        }
        return;
      }
      unique += s.size;
      let reference = null;
      if (!linksOnly && s.size) {
        const { dev, ino, size, mtimeNs, ctimeNs } = s;
        const file = { path, dev, ino, size, mtimeNs, ctimeNs, project };
        if (packages) file.owner = owner;
        candidates.add(file);
        if (top || packages || compareStore) reference = file;
      }
      if (scope) reference = scope.first(s, reference);
      sharing?.first(project, s.size, reference);
      if (footprints) {
        // Reuse the link-scope entry. No per-file state for singletons.
        const row = footprints.first(owner, s.size);
        if (key) reference.package = row;
      }
      if (key) nodes.set(key, reference);
    }, signal, packageName, topPackages || largestPackages);
    logical += projectBytes;
    projects.push({
      root: redact ? 'project-' + (project + 1) : root,
      files, logicalBytes: String(projectBytes), ...(packageName && { matchedFolders }),
    });
  }
  // Comparing contents against the store needs the project hashes before
  // the store walk. Ordinary scans can release the link index before hashing.
  const copies = compareStore ? new StoreCopies() : null;
  const comparison = copies ? await compareContents(candidates.takeGroups(true), roots, top, signal, packages, copies) : null;
  const store = folders ? await measureStore(folders, nodes, unique, signal, copies) : null;
  nodes.clear();
  if (copies) store.separateCopies = await copies.report(signal);
  const { duplicate, leaders } = linksOnly ? {} : comparison ??
    await compareContents(candidates.takeGroups(), roots, top, signal, packages);
  signal?.throwIfAborted();
  const report = {
    projects,
    logicalBytes: String(logical),
    uniqueFileBytes: String(unique),
    hardlinkReuseBytes: String(logical - unique),
    sameVolumeDuplicateBytes: linksOnly ? null : String(duplicate),
  };
  if (linkScope) report.linkScope = scope.report();
  if (sharing) {
    report.sharedAcrossProjects = sharing.total();
    for (const [index, project] of projects.entries()) project.sharing = sharing.row(index);
  }
  if (store) report.store = store;
  if (packageName) report.matchedFolders = projects.reduce((sum, p) => sum + p.matchedFolders, 0);
  if (packages) Object.assign(report, packages.report(topPackages, duplicate, redact));
  if (footprints) Object.assign(report, footprints.report(largestPackages, unique, redact, store));
  if (top) report.topDuplicates = leaders.map(({ size, bytes, copies, example }) => ({
    fileBytes: String(size), duplicateBytes: String(bytes), copies, ...(!redact && { example }),
  }));
  return report;
}
