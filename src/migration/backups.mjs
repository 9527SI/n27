import { readdirSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { digest } from '../audit/digest.mjs';
import { audit } from '../audit/index.mjs';
import { info, localDirectory, readSmall, regular, sameEntry } from '../project.mjs';

const validDigest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const locks = new Set(['package-lock.json', 'npm-shrinkwrap.json']);

// Only visit known files under the selected backup. No path, command or
// configuration from a recovery record is ever used to access the filesystem.
async function checkPair(directory, buffer, signal, watched) {
  const manifest = join(directory, 'package.json');
  const lock = join(directory, 'npm-lock.original');
  const record = join(directory, 'recovery.json');
  const a = regular(manifest), b = regular(lock);
  watched?.set(manifest, a);
  watched?.set(lock, b);
  if (!info(record)) return { integrity: 'unverified', lockfile: null };
  const state = regular(record);
  watched?.set(record, state);
  const data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(readSmall(record, 4096n, state)));
  if (data?.version !== 1 || !locks.has(data.lockfile) ||
      !validDigest(data.manifestSha256) || !validDigest(data.lockSha256)) {
    throw new Error('Invalid recovery record.');
  }
  const manifestDigest = await digest({ path: manifest, ...a }, buffer, signal);
  const lockDigest = await digest({ path: lock, ...b }, buffer, signal);
  if (manifestDigest !== data.manifestSha256 || lockDigest !== data.lockSha256) {
    return { integrity: 'changed', lockfile: null };
  }
  return { integrity: 'verified', lockfile: data.lockfile };
}

function hasDirectory(path, watched) {
  if (!info(path)) return false;
  const state = localDirectory(path);
  watched?.set(path, state);
  return true;
}

function unchanged(watched) {
  for (const [path, before] of watched) {
    const after = info(path);
    if (!sameEntry(before, after) || after.isSymbolicLink() || before.size !== after.size ||
        before.mtimeNs !== after.mtimeNs || before.ctimeNs !== after.ctimeNs) return false;
  }
  return true;
}

function sizes(logical, unique) {
  return { logicalBytes: String(logical), uniqueFileBytes: String(unique), hardlinkReuseBytes: String(logical - unique) };
}

function recordSizes(result, totals, compare) {
  let logical = BigInt(totals.logicalBytes), unique = BigInt(totals.uniqueFileBytes);
  let i = 0;
  if (compare) {
    const { files, logicalBytes, sharing } = totals.projects[i++];
    const active = BigInt(sharing.uniqueFileBytes);
    result.comparison = {
      active: { files, ...sizes(BigInt(logicalBytes), active) },
      onlyActiveBytes: sharing.onlyHereBytes,
      sharedBytes: sharing.sharedBytes,
      onlyBackupBytes: String(unique - active),
      combinedUniqueFileBytes: totals.uniqueFileBytes,
    };
    // Remove just the active-only IDs. A file in several backups, with or
    // without an active link, must count exactly once for the originals.
    logical -= BigInt(logicalBytes);
    unique -= BigInt(sharing.onlyHereBytes);
  }
  result.originals = sizes(logical, unique);
  for (const backup of result.backups) {
    if (!backup.originalModules) continue;
    const { files, logicalBytes } = totals.projects[i++];
    backup.size = { files, logicalBytes };
  }
}

const backupNames = root => readdirSync(root).filter(name => name.startsWith('.n27-migration-')).sort();

async function compareTrees(root, originals, backups, watched, signal) {
  if (backups.some(b => b.integrity === 'unavailable')) return { issue: 'backup-unavailable' };
  if (backups.some(b => b.integrity === 'changed')) return { issue: 'backup-changed' };
  if (!originals.length) return { issue: 'no-originals' };
  try {
    if (!hasDirectory(join(root, 'node_modules'), watched)) return { issue: 'active-missing' };
  } catch { return { issue: 'active-unavailable' }; }
  try {
    if (!unchanged(watched)) return { issue: 'selection-changed' };
    const totals = await audit([root, ...originals], { linksOnly: true, projectSharing: true, redact: true, signal });
    return totals.projects.length === originals.length + 1 ? { totals } : { issue: 'selection-changed' };
  } catch {
    signal?.throwIfAborted();
    return { issue: 'scan-failed' };
  }
}

export async function inspectBackups(project, { redact = false, measure = false, compare = false, signal } = {}) {
  signal?.throwIfAborted();
  const root = realpathSync(resolve(project));
  const state = localDirectory(root);
  const watched = compare ? new Map([[root, state]]) : null;
  const marker = join(root, '.n27-migration.lock');
  const before = Boolean(info(marker));
  const backups = [], originals = [];
  const buffer = Buffer.allocUnsafe(128 * 1024);
  const names = backupNames(root);
  for (const name of names) {
    signal?.throwIfAborted();
    const directory = join(root, name);
    const backup = {
      name: redact ? 'backup-' + (backups.length + 1) : name,
      integrity: 'unavailable', lockfile: null, originalModules: null, partialModules: null,
    };
    backups.push(backup);
    try {
      const entry = localDirectory(directory);
      watched?.set(directory, entry);
      backup.originalModules = hasDirectory(join(directory, 'node_modules'), watched);
      backup.partialModules = hasDirectory(join(directory, 'failed-node_modules'));
      Object.assign(backup, await checkPair(directory, buffer, signal, watched));
      if (backup.originalModules && (measure || compare)) originals.push(directory);
    } catch {
      signal?.throwIfAborted();
      // Leave this entry unavailable. Report the rest without error messages
      // that might contain private paths, file data or parser input.
    }
  }
  signal?.throwIfAborted();
  const result = { markerPresent: before, backups };
  if (compare) {
    result.markerPresent ||= Boolean(info(marker));
    const { issue, totals } = result.markerPresent ? {} : await compareTrees(root, originals, backups, watched, signal);
    result.markerPresent ||= Boolean(info(marker));
    // Check the list too. Directory timestamps can have coarse resolution.
    let problem = result.markerPresent ? 'operation-marker' : issue;
    if (!problem || problem === 'no-originals') {
      const current = backupNames(root);
      if (names.length !== current.length || names.some((name, i) => name !== current[i]) || !unchanged(watched)) {
        problem = 'selection-changed';
      }
    }
    if (problem) {
      result.comparison = null;
      result.comparisonIssue = problem;
      result.originals = problem === 'no-originals' ? sizes(0n, 0n) : null;
    } else recordSizes(result, totals, true);
  } else if (measure) {
    // Include original dependency trees only. Counting partially installed
    // files with working copies would distort the size of the npm fallback.
    result.originals = null;
    if (backups.every(b => b.integrity !== 'unavailable')) {
      const totals = await audit(originals, { linksOnly: true, redact: true, signal });
      if (totals.projects.length !== originals.length) throw new Error('Overlapping backup directories.');
      recordSizes(result, totals, false);
    }
  }
  signal?.throwIfAborted();
  if (!compare) result.markerPresent ||= Boolean(info(marker));
  result.needsAttention = result.markerPresent || backups.some(b => ['changed', 'unavailable'].includes(b.integrity)) ||
    (result.comparison === null && result.comparisonIssue !== 'no-originals');
  return result;
}
