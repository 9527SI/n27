import { lstat, opendir, realpath } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { digest } from './digest.mjs';
import { Candidates } from './candidates.mjs';
import { LinkScope } from './links.mjs';
import { concurrency, runQueue } from './queue.mjs';
import { packageAt, PackageTotals } from './packages.mjs';

const stats = { bigint: true };
const identity = (s, path) => s.ino === 0n ? path : s.dev + ':' + s.ino;
const pathKey = process.platform === 'win32' ? path => path.toLowerCase() : path => path;

// Drain in-flight filesystem operations before rejecting, including on abort.
async function settle(tasks) {
  const results = await Promise.allSettled(tasks);
  const error = results.find(r => r.status === 'rejected');
  if (error) throw error.reason;
  return results.map(r => r.value);
}

// Keep at most four handles open and 16 pending file stats per directory.
async function walk(root, visit, signal, packageName, rankPackages) {
  let matchedFolders = 0;
  async function scan(directory, stop, enqueue) {
    stop.throwIfAborted();
    const current = await lstat(directory, stats);
    if (current.isSymbolicLink() || !current.isDirectory()) {
      throw new Error('Not a physical node_modules directory: ' + directory);
    }
    stop.throwIfAborted();
    const owner = packageName || rankPackages ? packageAt(root, directory) : null;
    const includeFiles = !packageName || owner?.name === packageName;
    if (packageName && includeFiles && owner.atRoot) matchedFolders++;
    const batch = [];
    async function flush() {
      const entries = await settle(batch.map(path => lstat(path, stats)));
      stop.throwIfAborted();
      for (const [i, s] of entries.entries()) {
        if (s.isSymbolicLink()) continue;
        if (s.isDirectory()) enqueue(batch[i]);
        else if (s.isFile()) visit(batch[i], s, owner?.name);
      }
      batch.length = 0;
    }
    for await (const entry of await opendir(directory)) {
      stop.throwIfAborted();
      if (entry.isDirectory()) enqueue(join(directory, entry.name));
      else if (includeFiles && entry.isFile()) batch.push(join(directory, entry.name));
      if (batch.length === 16) await flush();
    }
    stop.throwIfAborted();
    if (batch.length) await flush();
  }
  await runQueue([root], scan, signal);
  return matchedFolders;
}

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

async function compareContents(groups, roots, top, signal, packages) {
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
      const key = await digest(file, buffer, stop);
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
  await runQueue(buffers, worker, signal);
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

export function validateRankings(top, topPackages, linksOnly, packageName) {
  if (!Number.isInteger(top) || top < 0 || top > 100 || (linksOnly && top)) {
    throw new RangeError('Use top 1–100 for a full audit or omit it when using linksOnly.');
  }
  if (!Number.isInteger(topPackages) || topPackages < 0 || topPackages > 100 ||
      (topPackages && (linksOnly || packageName))) {
    throw new RangeError('Use topPackages 1–100 for a full audit without a package filter.');
  }
}

export async function audit(paths, { top = 0, topPackages = 0, linksOnly = false, linkScope = false,
  redact = false, signal, package: packageName } = {}) {
  validateRankings(top, topPackages, linksOnly, packageName);
  const scope = linkScope ? new LinkScope() : null;
  const packages = topPackages ? new PackageTotals() : null;
  const roots = await projectRoots(paths, signal);
  const projects = [], nodes = new Map(), candidates = new Candidates();
  let logical = 0n, unique = 0n;
  for (const [project, root] of roots.entries()) {
    let projectBytes = 0n, files = 0;
    const matchedFolders = await walk(join(root, 'node_modules'), (path, s, owner) => {
      projectBytes += s.size;
      files++;
      const key = s.nlink > 1n && s.ino !== 0n ? identity(s, path) : null;
      const entry = key ? nodes.get(key) : undefined;
      if (entry !== undefined) {
        // Parallel traversal must not change which alias appears in --top.
        const prior = scope ? scope.again(entry, s) : entry;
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
        if (top || packages) reference = file;
      }
      if (scope) reference = scope.first(s, reference);
      if (key) nodes.set(key, reference);
    }, signal, packageName, topPackages);
    logical += projectBytes;
    projects.push({
      root: redact ? 'project-' + (project + 1) : root,
      files, logicalBytes: String(projectBytes), ...(packageName && { matchedFolders }),
    });
  }
  nodes.clear();
  const { duplicate, leaders } = linksOnly ? {} :
    await compareContents(candidates.takeGroups(), roots, top, signal, packages);
  signal?.throwIfAborted();
  const report = {
    projects,
    logicalBytes: String(logical),
    uniqueFileBytes: String(unique),
    hardlinkReuseBytes: String(logical - unique),
    sameVolumeDuplicateBytes: linksOnly ? null : String(duplicate),
  };
  if (scope) report.linkScope = scope.report();
  if (packageName) report.matchedFolders = projects.reduce((sum, p) => sum + p.matchedFolders, 0);
  if (packages) Object.assign(report, packages.report(topPackages, duplicate, redact));
  if (top) report.topDuplicates = leaders.map(({ size, bytes, copies, example }) => ({
    fileBytes: String(size), duplicateBytes: String(bytes), copies, ...(!redact && { example }),
  }));
  return report;
}
