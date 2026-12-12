import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, opendir, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';

const stats = { bigint: true };
const inside = (parent, child) => {
  const path = relative(parent, child);
  return !isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep);
};
const identity = (s, path) => s.ino === 0n ? path : s.dev + ':' + s.ino;

// Keep at most one directory handle and a small batch of pending stat calls.
async function walk(root, visit) {
  const pending = [root];
  while (pending.length) {
    const directory = pending.pop();
    const current = await lstat(directory, stats);
    if (current.isSymbolicLink() || !current.isDirectory()) {
      throw new Error('Not a physical node_modules directory: ' + directory);
    }
    const batch = [];
    async function flush() {
      const entries = await Promise.all(batch.map(path => lstat(path, stats)));
      for (const [i, s] of entries.entries()) {
        if (s.isSymbolicLink()) continue;
        if (s.isDirectory()) pending.push(batch[i]);
        else if (s.isFile()) visit(batch[i], s);
      }
      batch.length = 0;
    }
    for await (const entry of await opendir(directory)) {
      if (!entry.isSymbolicLink()) batch.push(join(directory, entry.name));
      if (batch.length === 32) await flush();
    }
    if (batch.length) await flush();
  }
}

function checkSnapshot(file, stat) {
  if (!stat.isFile() || stat.dev !== file.dev || stat.ino !== file.ino ||
      stat.size !== file.size || stat.mtimeNs !== file.mtimeNs || stat.ctimeNs !== file.ctimeNs) {
    throw new Error('File changed during audit: ' + file.path + '. Stop installs and rerun.');
  }
}

async function digest(file, buffer) {
  const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
  const handle = await open(file.path, flags);
  try {
    checkSnapshot(file, await handle.stat(stats));
    const hash = createHash('sha256');
    let total = 0n;
    while (total < file.size) {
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

async function compareContents(buckets, roots, top) {
  let duplicate = 0n;
  const leaders = [];
  // Share one iterator and four fixed buffers across all size groups.
  function* candidates() {
    for (const files of buckets.values()) {
      if (files.length < 2) continue;
      const seen = new Map();
      for (const file of files) yield { file, seen };
    }
  }
  const work = candidates();
  async function worker() {
    const buffer = Buffer.allocUnsafe(128 * 1024);
    for (const { file, seen } of work) {
      const key = await digest(file, buffer);
      const example = top ? 'project-' + (file.project + 1) + '/' +
        relative(roots[file.project], file.path).split(sep).join('/') : '';
      const group = seen.get(key);
      if (!group) {
        seen.set(key, { bytes: 0n, copies: 1, example, size: file.size });
        continue;
      }
      duplicate += file.size;
      if (!top) continue;
      group.bytes += file.size;
      group.copies++;
      if (example < group.example) group.example = example;
      if (!leaders.includes(group)) leaders.push(group);
      leaders.sort(rank);
      if (leaders.length > top) leaders.pop();
    }
  }
  const results = await Promise.allSettled(Array.from({ length: 4 }, worker));
  const error = results.find(r => r.status === 'rejected');
  if (error) throw error.reason;
  return { duplicate, leaders };
}

async function projectRoots(paths) {
  const roots = [];
  const seen = new Set();
  for (const input of paths) {
    const root = await realpath(resolve(input));
    const directory = join(root, 'node_modules');
    if (roots.some(r => inside(join(r, 'node_modules'), root) || inside(directory, r))) {
      throw new Error('Audit roots overlap through node_modules: ' + root);
    }
    const dir = await lstat(directory, stats).catch(error => {
      if (error.code === 'ENOENT') throw new Error('No node_modules in ' + root);
      throw error;
    });
    if (!dir.isDirectory() || dir.isSymbolicLink()) throw new Error('Not a physical node_modules directory: ' + directory);
    const key = identity(dir, directory);
    if (seen.has(key)) continue;
    seen.add(key);
    roots.push(root);
  }
  return roots;
}

export async function audit(paths, { top = 0, linksOnly = false, redact = false } = {}) {
  if (!Number.isInteger(top) || top < 0 || top > 100 || (linksOnly && top)) {
    throw new Error('Use a top count from 1 to 100 with a full audit.');
  }
  const roots = await projectRoots(paths);
  const projects = [], nodes = new Set(), buckets = new Map();
  let logical = 0n, unique = 0n;
  for (const [project, root] of roots.entries()) {
    let projectBytes = 0n, files = 0;
    await walk(join(root, 'node_modules'), (path, s) => {
      projectBytes += s.size;
      files++;
      if (s.nlink > 1n) {
        const key = identity(s, path);
        if (nodes.has(key)) return;
        nodes.add(key);
      }
      unique += s.size;
      if (linksOnly || !s.size) return;
      const group = s.dev + ':' + s.size;
      if (!buckets.has(group)) buckets.set(group, []);
      const { dev, ino, size, mtimeNs, ctimeNs } = s;
      buckets.get(group).push({ path, dev, ino, size, mtimeNs, ctimeNs, project });
    });
    logical += projectBytes;
    projects.push({ root: redact ? 'project-' + (project + 1) : root, files, logicalBytes: String(projectBytes) });
  }
  const { duplicate, leaders } = linksOnly ? {} : await compareContents(buckets, roots, top);
  const report = {
    projects,
    logicalBytes: String(logical),
    uniqueFileBytes: String(unique),
    hardlinkReuseBytes: String(logical - unique),
    sameVolumeDuplicateBytes: linksOnly ? null : String(duplicate),
  };
  if (top) report.topDuplicates = leaders.map(({ size, bytes, copies, example }) => ({
    fileBytes: String(size), duplicateBytes: String(bytes), copies, ...(!redact && { example }),
  }));
  return report;
}
