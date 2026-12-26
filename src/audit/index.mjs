import { lstat, realpath } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { localDirectory, sameEntry } from '../project.mjs';
import { digest } from './digest.mjs';
import { assignExtra, Candidates, screenLargeFiles } from './candidates.mjs';
import { fileAllocation, linkKey, LinkScope, ProjectSharing } from './links.mjs';
import { concurrency, runQueue } from './queue.mjs';
import { PackageFootprints, PackageTotals } from './packages.mjs';
import { physicalEntries, walk } from './walk.mjs';
import { AuditProgress } from './progress.mjs';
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

async function compareContents(groups, roots, { top, signal, packages, copies, progress, copyTotals }) {
  let duplicate = 0n;
  const leaders = [];
  if (!groups.length) return { duplicate, leaders };
  if (progress) await progress.stage('comparing');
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
      const key = copies ? await copies.project(file, buffer, stop) : await digest(file, buffer, stop, { progress });
      const { seen } = bucket;
      // A partial folder scan can skip an unavailable file. Finalize the
      // remaining verified matches even when that file finishes last.
      if (key === null) {
        if (packages && --bucket.remaining === 0) packages.collect(seen.values());
        continue;
      }
      if (copyTotals && !packages) {
        if (seen.has(key)) duplicate += file.size;
        seen.set(key, assignExtra(copyTotals, seen.get(key), file.copyProject, file.size));
        continue;
      }
      if (!top && !packages) {
        if (seen.has(key)) duplicate += file.size;
        else seen.set(key, true);
        continue;
      }
      const example = top && 'project-' + (file.project + 1) + '/' +
        relative(roots[file.project], file.path).split(sep).join('/');
      const group = seen.get(key);
      if (!group) {
        seen.set(key, { bytes: 0n, copies: 1, example, size: file.size, owner: file.owner, baseline: file.copyProject });
      } else {
        duplicate += file.size;
        if (copyTotals) group.baseline = assignExtra(copyTotals, group.baseline, file.copyProject, file.size);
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
  if (!copies) await screenLargeFiles(groups, buffers, signal, progress);
  if (groups.length) await runQueue(buffers, worker, signal);
  return { duplicate, leaders };
}

// A scan can spend significant time comparing projects before entering a
// store. Recheck the selected physical roots after callbacks and before
// accepting the totals. File reads have their own snapshot checks.
function verifyRoots(directories) {
  for (const [path, before] of directories) {
    const current = localDirectory(path);
    if (!sameEntry(current, before) || current.mtimeNs !== before.mtimeNs || current.ctimeNs !== before.ctimeNs) {
      throw new Error('Directory changed during audit. Pause installers and retry.');
    }
  }
}

async function projectRoots(paths, signal, directories) {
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
    directories.set(directory, dir);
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

export function validateStoreComparison({ compareStore, includeStore, lookupStore, linksOnly }) {
  if (typeof compareStore !== 'boolean') throw new TypeError('compareStore must be a boolean.');
  if (lookupStore !== undefined) {
    if (typeof lookupStore !== 'string' || !lookupStore.trim() || lookupStore.includes('\0')) {
      throw new TypeError('Pass a directory path to lookupStore.');
    }
    if (includeStore !== undefined || compareStore || linksOnly) {
      throw new TypeError('Use lookupStore without includeStore, compareStore or linksOnly.');
    }
  }
  if (compareStore && (!includeStore || linksOnly)) {
    throw new TypeError('compareStore requires includeStore and is incompatible with linksOnly.');
  }
}

export async function audit(paths, { top = 0, topPackages = 0, largestPackages = 0, linksOnly = false, linkScope = false, allocation = false,
  projectSharing = false, projectCopies = false, scanEntry = physicalEntries(), scanError, redact = false, signal, onProgress,
  includeStore, lookupStore, compareStore = false, maxReadBytes, package: packageName } = {}) {
  if (projectCopies && (top || linksOnly || !linkScope || !projectSharing)) {
    throw new Error('Project copy ranking requires a full scan with project sharing and link scope.');
  }
  validateStoreComparison({ compareStore, includeStore, lookupStore, linksOnly });
  validateRankings({ top, topPackages, largestPackages, linksOnly, package: packageName });
  const packages = topPackages ? new PackageTotals() : null;
  const footprints = largestPackages ? new PackageFootprints() : null;
  const directories = new Map();
  const roots = await projectRoots(paths, signal, directories);
  signal?.throwIfAborted();
  const lookup = lookupStore !== undefined;
  const storeAllocation = allocation && includeStore !== undefined;
  const compare = compareStore || lookup;
  const folders = lookup || includeStore !== undefined
    ? storeFolders(roots, lookup ? lookupStore : includeStore, directories, lookup) : null;
  const observe = onProgress && (async event => {
    await onProgress(event);
    signal?.throwIfAborted();
    verifyRoots(directories);
  });
  const progress = observe || maxReadBytes !== undefined ? new AuditProgress(observe, signal, { maxReadBytes }) : null;
  if (progress) await progress.stage('projects');
  const copyTotals = projectCopies ? Array(roots.length).fill(0n) : null;
  const sharing = projectSharing ? new ProjectSharing(roots.length, linkScope) : null;
  const scope = new LinkScope();
  const projects = [], nodes = new Map(), candidates = new Candidates();
  let logical = 0n, unique = 0n, reliableIds = true;
  let allocated = 0n, uniqueFiles = 0;
  for (const [project, root] of roots.entries()) {
    let projectBytes = 0n, files = 0;
    const unavailable = scanError ? error => scanError(error, project) : undefined;
    const matchedFolders = await walk(join(root, 'node_modules'), (path, s, owner) => {
      projectBytes += s.size;
      files++;
      const key = linkKey(s);
      const entry = key ? nodes.get(key) : undefined;
      if (entry !== undefined) {
        // Parallel traversal must not change which alias appears in --top.
        const prior = scope.again(entry, s);
        if (storeAllocation && fileAllocation(s, entry) === null) allocated = null;
        sharing?.again(project, entry);
        footprints?.again(entry, owner);
        if (prior) {
          if (prior.project === project && path < prior.path) prior.path = path;
          // Projects are walked sequentially. Only the final alias of an ID
          // seen within one project can make it eligible for this ranking.
          if (copyTotals && !entry.remaining && prior.project === project) prior.copyProject = project;
          if (packages && prior.owner !== owner) prior.owner = undefined;
        }
        return;
      }
      unique += s.size;
      if (allocation) {
        const bytes = fileAllocation(s);
        uniqueFiles++;
        if (bytes === null) allocated = null;
        else if (allocated !== null) allocated += bytes;
      }
      if (compare && s.size && (!s.ino || s.nlink < 1n)) reliableIds = false;
      const row = footprints?.first(owner, s.size);
      let reference = null;
      if (!linksOnly && s.size) {
        const { dev, ino, size, mtimeNs, ctimeNs } = s;
        const file = { path, dev, ino, size, mtimeNs, ctimeNs, project };
        if (unavailable) file.unavailable = unavailable;
        if (packages) file.owner = owner;
        if (copyTotals && ino && s.nlink > 0n) file.copyProject = key ? -1 : project;
        candidates.add(file);
        if (top || packages || compare || (copyTotals && key)) reference = file;
      }
      const file = reference;
      // Even a plain audit must validate aliases. Single-link files
      // only need link accounting when the report requests it.
      reference = key || linkScope ? scope.first(s, reference) : null;
      const projectRow = sharing?.first(project, s, reference);
      if (compare && file && (row || projectRow)) file.attribution = { row, project: projectRow, next: null };
      if (key) {
        if (storeAllocation) reference.blocks = s.blocks;
        if (footprints) reference.package = row;
        nodes.set(key, reference);
      }
    }, signal, {
      packageName, rankPackages: topPackages || largestPackages, progress,
      unavailable, accept: stat => scanEntry(stat, project),
    });
    logical += projectBytes;
    projects.push({
      root: redact ? 'project-' + (project + 1) : root,
      files, logicalBytes: String(projectBytes), ...(packageName && { matchedFolders }),
    });
  }
  // Reuse duplicate group hashes for the store comparison. The store
  // walk handles files that have no same-size peer in the projects.
  const copies = compare ? new StoreCopies(progress) : null;
  const lookupDevice = lookup ? directories.get(folders[0]).dev : undefined;
  const compareProjects = () => compareContents(candidates.takeGroups(copies, lookupDevice), roots, { top, signal, packages, copies, progress, copyTotals });
  const comparison = copies ? await compareProjects() : null;
  if (folders) {
    if (observe) await progress.stage('store');
    else verifyRoots(directories);
  }
  const store = folders ? await measureStore(folders, nodes, unique, {
    projectAllocation: storeAllocation ? allocated : undefined,
    signal, copies, progress, accept: scanEntry, lookupDirectories: lookup ? directories : undefined,
  }) : null;
  nodes.clear();
  let copyBreakdown = null;
  if (copies) {
    if (progress) await progress.stage('verifying');
    const { files, bytes, overlap } = await copies.report(signal);
    store.separateCopies = { files, bytes: String(bytes) };
    // Store verification needs a known file ID. Do not infer a combined
    // figure when project duplicates may include unidentifiable files.
    if (reliableIds) {
      const project = comparison.duplicate;
      const total = project + bytes - overlap;
      if (overlap < 0n || overlap > bytes || overlap > project || total > unique) {
        throw new Error('Inconsistent copy totals.');
      }
      copyBreakdown = {
        projectDuplicatesOnlyBytes: String(project - overlap),
        storeMatchesOnlyBytes: String(bytes - overlap),
        overlapBytes: String(overlap), totalBytes: String(total),
      };
    }
  }
  const { duplicate, leaders } = linksOnly ? {} : comparison ?? await compareProjects();
  signal?.throwIfAborted();
  const report = {
    projects,
    ...(allocation && { allocation: allocated === null ? null : { uniqueFiles, bytes: String(allocated) } }),
    logicalBytes: String(logical),
    uniqueFileBytes: String(unique),
    hardlinkReuseBytes: String(logical - unique),
    sameVolumeDuplicateBytes: linksOnly ? null : String(duplicate),
  };
  if (copies) report.copyBreakdown = copyBreakdown;
  if (linkScope) report.linkScope = scope.report();
  if (sharing) {
    report.sharedAcrossProjects = sharing.total(store);
    for (const [index, project] of projects.entries()) {
      project.sharing = sharing.row(index, store);
      if (copyTotals) project.sharing.extraCopyBytes = String(copyTotals[index]);
    }
  }
  if (lookup) report.storeLookup = store;
  else if (store) report.store = store;
  if (packageName) report.matchedFolders = projects.reduce((sum, p) => sum + p.matchedFolders, 0);
  if (packages) Object.assign(report, packages.report(topPackages, duplicate, redact));
  if (footprints) Object.assign(report, footprints.report(largestPackages, unique, redact, store));
  if (top) report.topDuplicates = leaders.map(({ size, bytes, copies, example }) => ({
    fileBytes: String(size), duplicateBytes: String(bytes), copies, ...(!redact && { example }),
  }));
  verifyRoots(directories);
  if (progress) await progress.stage('complete');
  return report;
}
