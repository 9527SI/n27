import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, opendir, realpath } from 'node:fs/promises';
import { join, resolve, relative, isAbsolute } from 'node:path';

async function* walk(path) {
  const s = await lstat(path, { bigint: true });
  if (s.isSymbolicLink()) return;
  if (s.isDirectory()) {
    for await (const entry of await opendir(path)) yield* walk(join(path, entry.name));
  } else if (s.isFile()) yield [path, s];
}
async function digest(path, before) {
  const hash = createHash('sha256');
  for await (const data of createReadStream(path)) hash.update(data);
  const after = await lstat(path, { bigint: true });
  if (['size','dev','ino','mtimeNs','ctimeNs'].some(k => before[k] !== after[k]) || !after.isFile()) {
    throw new Error('File changed during audit: ' + path + '. Stop installs and rerun.');
  }
  return hash.digest('hex');
}

export async function audit(paths) {
  const projects = [], nodes = new Map(), buckets = new Map(), roots = [];
  let logical = 0n, unique = 0n, duplicate = 0n;
  const inside = (a,b) => { const p = relative(a,b); return p === '' || (!isAbsolute(p) && p !== '..' && !p.startsWith('../') && !p.startsWith('..\\')); };
  for (const input of paths) {
    const root = await realpath(resolve(input));
    if (roots.includes(root)) continue;
    if (roots.some(r => inside(join(r, 'node_modules'), root) || inside(join(root, 'node_modules'), r))) {
      throw new Error('Audit roots overlap through node_modules: ' + root);
    }
    roots.push(root);
  }
  for (const root of roots) {
    const directory = join(root, 'node_modules');
    const dir = await lstat(directory).catch(error => {
      if (error.code === 'ENOENT') throw new Error('No node_modules in ' + root);
      throw error;
    });
    if (!dir.isDirectory() || dir.isSymbolicLink()) throw new Error('Not a physical node_modules directory: ' + directory);
    let projectBytes = 0n, files = 0;
    for await (const [path, s] of walk(directory)) {
      projectBytes += s.size;
      files++;
      const key = s.ino === 0n ? path : s.dev + ':' + s.ino;
      if (nodes.has(key)) continue;
      nodes.set(key, true);
      unique += s.size;
      if (!s.size) continue;
      const group = s.dev + ':' + s.size;
      if (!buckets.has(group)) buckets.set(group, []);
      buckets.get(group).push([path, s]);
    }
    logical += projectBytes;
    projects.push({root, files, logicalBytes: String(projectBytes)});
  }
  for (const bucket of buckets.values()) {
    if (bucket.length < 2) continue;
    const seen = new Set();
    for (const [path, s] of bucket) {
      const fingerprint = await digest(path, s);
      if (seen.has(fingerprint)) duplicate += s.size;
      seen.add(fingerprint);
    }
  }
  return {projects, logicalBytes: String(logical), uniqueFileBytes: String(unique),
    hardlinkReuseBytes: String(logical - unique), sameVolumeDuplicateBytes: String(duplicate)};
}
