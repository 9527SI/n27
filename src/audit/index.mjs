import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, opendir, realpath } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';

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
async function walk(root, visit, signal, packageName) {
  const pending = [root];
  const packageParts = packageName?.split('/');
  let matchedFolders = 0;
  async function scan(directory) {
    signal?.throwIfAborted();
    const current = await lstat(directory, stats);
    if (current.isSymbolicLink() || !current.isDirectory()) {
      throw new Error('Not a physical node_modules directory: ' + directory);
    }
    let includeFiles = true;
    if (packageParts) {
      // A nested node_modules starts a new ownership boundary. pnpm's
      // virtual store also has this shape below its version directories.
      const parts = relative(root, directory).split(sep);
      const offset = parts.lastIndexOf('node_modules') + 1;
      includeFiles = packageParts.every((name, i) => parts[offset + i] === name);
      if (includeFiles && parts.length === offset + packageParts.length) matchedFolders++;
    }
    const batch = [];
    async function flush() {
      const entries = await settle(batch.map(path => lstat(path, stats)));
      signal?.throwIfAborted();
      for (const [i, s] of entries.entries()) {
        if (s.isSymbolicLink()) continue;
        if (s.isDirectory()) pending.push(batch[i]);
        else if (s.isFile()) visit(batch[i], s);
      }
      batch.length = 0;
    }
    for await (const entry of await opendir(directory)) {
      signal?.throwIfAborted();
      if (entry.isDirectory()) pending.push(join(directory, entry.name));
      else if (includeFiles && entry.isFile()) batch.push(join(directory, entry.name));
      if (batch.length === 16) await flush();
    }
    if (batch.length) await flush();
  }
  while (pending.length) await settle(pending.splice(-4).map(scan));
  return matchedFolders;
}

function checkSnapshot(file, stat) {
  if (!stat.isFile() || stat.dev !== file.dev || stat.ino !== file.ino ||
      stat.size !== file.size || stat.mtimeNs !== file.mtimeNs || stat.ctimeNs !== file.ctimeNs) {
    throw new Error('File changed during audit: ' + file.path + '. Stop installs and rerun.');
  }
}

async function digest(file, buffer, signal) {
  const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
  const handle = await open(file.path, flags);
  try {
    checkSnapshot(file, await handle.stat(stats));
    const hash = createHash('sha256');
    let total = 0n;
    while (total < file.size) {
      signal?.throwIfAborted();
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, null);
      if (!bytesRead) break;
      hash.update(buffer.subarray(0, bytesRead));
      total += BigInt(bytesRead);
    }
    checkSnapshot(file, await handle.stat(stats));
    checkSnapshot(file, await lstat(file.path, stats));
    if (total !== file.size) throw new Error('Short or inconsistent read during audit: ' + file.path);
    return hash.digest('hex');
  } finally { await handle.close(); }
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

async function compareContents(buckets, roots, top, signal) {
  let duplicate = 0n;
  const leaders = [];
  // Share one iterator and four fixed buffers across all size groups.
  function* candidates() {
    for (const [key, files] of buckets) {
      buckets.delete(key);
      if (files.length < 2) continue;
      const seen = new Map();
      while (files.length) yield { file: files.pop(), seen };
    }
  }
  const work = candidates();
  async function worker() {
    const buffer = Buffer.allocUnsafe(128 * 1024);
    for (const { file, seen } of work) {
      signal?.throwIfAborted();
      const key = await digest(file, buffer, signal);
      if (!top) {
        if (seen.has(key)) duplicate += file.size;
        else seen.set(key, true);
        continue;
      }
      const example = 'project-' + (file.project + 1) + '/' +
        relative(roots[file.project], file.path).split(sep).join('/');
      const group = seen.get(key);
      if (!group) {
        seen.set(key, { bytes: 0n, copies: 1, example, size: file.size });
        continue;
      }
      duplicate += file.size;
      group.bytes += file.size;
      group.copies++;
      if (example < group.example) group.example = example;
      promote(leaders, group, top);
    }
  }
  await settle(Array.from({ length: 4 }, worker));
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

export async function audit(paths, { top = 0, linksOnly = false, redact = false, signal, package: packageName } = {}) {
  if (!Number.isInteger(top) || top < 0 || top > 100 || (linksOnly && top)) {
    throw new Error('Use a top count from 1 to 100 with a full audit.');
  }
  const roots = await projectRoots(paths, signal);
  const projects = [], nodes = new Map(), buckets = new Map();
  let logical = 0n, unique = 0n;
  for (const [project, root] of roots.entries()) {
    let projectBytes = 0n, files = 0;
    const matchedFolders = await walk(join(root, 'node_modules'), (path, s) => {
      projectBytes += s.size;
      files++;
      const key = s.nlink > 1n ? identity(s, path) : null;
      if (key && nodes.has(key)) {
        // Parallel traversal must not change which alias appears in --top.
        const prior = nodes.get(key);
        if (prior && prior.project === project && path < prior.path) prior.path = path;
        return;
      }
      unique += s.size;
      if (linksOnly || !s.size) {
        if (key) nodes.set(key, null);
        return;
      }
      const group = s.dev + ':' + s.size;
      if (!buckets.has(group)) buckets.set(group, []);
      const { dev, ino, size, mtimeNs, ctimeNs } = s;
      const file = { path, dev, ino, size, mtimeNs, ctimeNs, project };
      if (key) nodes.set(key, top ? file : null);
      buckets.get(group).push(file);
    }, signal, packageName);
    logical += projectBytes;
    projects.push({
      root: redact ? 'project-' + (project + 1) : root,
      files, logicalBytes: String(projectBytes), ...(packageName && { matchedFolders }),
    });
  }
  nodes.clear();
  const { duplicate, leaders } = linksOnly ? {} : await compareContents(buckets, roots, top, signal);
  signal?.throwIfAborted();
  const report = {
    projects,
    logicalBytes: String(logical),
    uniqueFileBytes: String(unique),
    hardlinkReuseBytes: String(logical - unique),
    sameVolumeDuplicateBytes: linksOnly ? null : String(duplicate),
  };
  if (packageName) report.matchedFolders = projects.reduce((sum, p) => sum + p.matchedFolders, 0);
  if (top) report.topDuplicates = leaders.map(({ size, bytes, copies, example }) => ({
    fileBytes: String(size), duplicateBytes: String(bytes), copies, ...(!redact && { example }),
  }));
  return report;
}
