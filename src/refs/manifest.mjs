import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { manifestLimit, sameEntry } from '../project.mjs';
import { isPackageName } from '../package-name.mjs';

const stats = { bigint: true };
const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
const decoder = new TextDecoder('utf-8', { fatal: true });

export function plainVersion(version) {
  return typeof version === 'string' && /^[A-Za-z0-9][A-Za-z0-9._+-]{0,149}$/.test(version) ? version : null;
}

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
  if (!before.isFile() || before.size > manifestLimit || !before.size) return null;
  const handle = await open(path, flags);
  try {
    if (!matches(before, await handle.stat(stats))) return null;
    const data = Buffer.allocUnsafe(Number(before.size));
    let offset = 0;
    while (offset < data.length) {
      const { bytesRead } = await handle.read(data, offset, data.length - offset, null);
      if (!bytesRead) return null;
      offset += bytesRead;
    }
    if (!matches(before, await handle.stat(stats)) || !matches(before, await lstat(path, stats))) return null;
    let installed;
    try { installed = JSON.parse(decoder.decode(data)); }
    catch { return null; }
    const version = plainVersion(installed?.version);
    return version && isPackageName(installed.name) ? { name: installed.name, version } : null;
  } finally { await handle.close(); }
}

// Cache pending work as well as completed checks. Different aliases can
// point at a single physical manifest, even within one batch.
export function manifestReader(modules) {
  const paths = new Map(), resolved = new Map();
  async function lookup(path) {
    try {
      const directory = await realpath(path);
      if (!within(modules, directory)) return null;
      if (!resolved.has(directory)) resolved.set(directory, identity(directory));
      return await resolved.get(directory);
    } catch (error) {
      if (['ENOENT', 'EACCES', 'EPERM', 'ENOTDIR', 'ELOOP', 'ENAMETOOLONG'].includes(error.code)) return null;
      throw error;
    }
  }
  return path => {
    if (typeof path !== 'string' || path.includes('\0') || !isAbsolute(path) || !within(modules, path)) return null;
    if (!paths.has(path)) paths.set(path, lookup(path));
    return paths.get(path);
  };
}
