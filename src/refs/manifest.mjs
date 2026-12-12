import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { manifestLimit, sameEntry } from '../project.mjs';
import { packageIdentity, shortPrefix } from '../installed-manifest.mjs';

const stats = { bigint: true };
const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);

function within(parent, child) {
  const path = relative(parent, child);
  return path !== '' && !isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep);
}

// Installed manifests often share a file ID with the pnpm store. Keep the
// project writer's single-link requirement separate from this read-only check.
function matches(before, current) {
  return current.isFile() && sameEntry(before, current) && current.size === before.size &&
    current.mtimeNs === before.mtimeNs && current.ctimeNs === before.ctimeNs;
}

async function identity(directory) {
  const path = join(directory, 'package.json');
  const before = await lstat(path, stats);
  if (!before.isFile()) return { issue: 'manifest-type' };
  if (before.size > manifestLimit || !before.size) return { issue: 'manifest-size' };
  const handle = await open(path, flags);
  try {
    if (!matches(before, await handle.stat(stats))) return { issue: 'changed-before-read' };
    const data = Buffer.allocUnsafe(Number(before.size));
    let offset = 0;
    while (offset < data.length) {
      const { bytesRead } = await handle.read(data, offset, data.length - offset, null);
      if (!bytesRead) return { issue: 'short-read' };
      offset += bytesRead;
    }
    if (!matches(before, await handle.stat(stats))) return { issue: 'changed-during-read' };
    if (!matches(before, await lstat(path, stats))) return { issue: 'changed-path' };
    return packageIdentity(data);
  } finally { await handle.close(); }
}

// Windows can retain an 8.3 spelling in pnpm's virtual store even when
// the project was subsequently opened by its long name. Only consider
// short names at the same depth on the same drive. Resolve one component
// at a time from the trusted root, without following directory links.
function windowsAlias(modules) {
  const parts = modules.split(sep);
  const checked = new Map();
  async function check(candidate) {
    for (let i = 1; i < parts.length; i++) {
      if (candidate[i].toLowerCase() === parts[i].toLowerCase()) continue;
      const parent = parts.slice(0, i).join(sep) + sep;
      const alias = join(parent, candidate[i]);
      const entry = await lstat(alias);
      if (!entry.isDirectory() || entry.isSymbolicLink() ||
          relative(join(parent, parts[i]), await realpath(alias))) return false;
    }
    return true;
  }
  return async path => {
    const match = shortPrefix(parts, path);
    if (!match) return null;
    const { prefix, tail } = match;
    const key = prefix.join(sep);
    if (!checked.has(key)) checked.set(key, check(prefix));
    if (!await checked.get(key)) return null;
    return join(modules, ...tail);
  };
}

// Cache pending work as well as completed checks. Different aliases can
// point at a single physical manifest, even within one batch.
export function manifestReader(modules) {
  const paths = new Map(), resolved = new Map();
  const alias = process.platform === 'win32' ? windowsAlias(modules) : null;
  async function lookup(path) {
    try {
      if (!within(modules, path)) {
        const local = await alias?.(path);
        if (!local || !within(modules, local)) return { issue: 'outside-tree' };
        path = local;
      }
      const directory = await realpath(path);
      if (!within(modules, directory)) return { issue: 'outside-tree' };
      if (!resolved.has(directory)) resolved.set(directory, identity(directory));
      return await resolved.get(directory);
    } catch (error) {
      if (['ENOENT', 'ENOTDIR'].includes(error.code)) return { issue: 'missing' };
      if (['EACCES', 'EPERM'].includes(error.code)) return { issue: 'access-denied' };
      if (['ELOOP', 'ENAMETOOLONG'].includes(error.code)) return { issue: 'invalid-path' };
      throw error;
    }
  }
  return path => {
    if (typeof path !== 'string' || path.includes('\0') || !isAbsolute(path)) return { issue: 'invalid-path' };
    if (!paths.has(path)) paths.set(path, lookup(path));
    return paths.get(path);
  };
}
