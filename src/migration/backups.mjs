import { readFileSync, readdirSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { digest } from '../audit/digest.mjs';
import { audit } from '../audit/index.mjs';
import { info, localDirectory, regular } from '../project.mjs';

const validDigest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const locks = new Set(['package-lock.json', 'npm-shrinkwrap.json']);

// Only visit known files under the selected backup. No path, command or
// configuration from a recovery record is ever used to access the filesystem.
async function checkPair(directory, buffer) {
  const manifest = join(directory, 'package.json');
  const lock = join(directory, 'npm-lock.original');
  const record = join(directory, 'recovery.json');
  const a = regular(manifest), b = regular(lock);
  if (!info(record)) return { integrity: 'unverified', lockfile: null };
  if (regular(record).size > 4096n) throw new Error('Unexpected recovery record size.');
  const data = JSON.parse(readFileSync(record, 'utf8'));
  if (data?.version !== 1 || !locks.has(data.lockfile) ||
      !validDigest(data.manifestSha256) || !validDigest(data.lockSha256)) {
    throw new Error('Invalid recovery record.');
  }
  const manifestDigest = await digest({ path: manifest, ...a }, buffer);
  const lockDigest = await digest({ path: lock, ...b }, buffer);
  if (manifestDigest !== data.manifestSha256 || lockDigest !== data.lockSha256) {
    return { integrity: 'changed', lockfile: null };
  }
  return { integrity: 'verified', lockfile: data.lockfile };
}

function hasDirectory(path) {
  if (!info(path)) return false;
  localDirectory(path);
  return true;
}

export async function inspectBackups(project, { redact = false, measure = false } = {}) {
  const root = realpathSync(resolve(project));
  localDirectory(root);
  const marker = join(root, '.n27-migration.lock');
  const before = Boolean(info(marker));
  const backups = [], originals = [];
  const buffer = Buffer.allocUnsafe(128 * 1024);
  const names = readdirSync(root).filter(name => name.startsWith('.n27-migration-')).sort();
  for (const name of names) {
    const directory = join(root, name);
    const backup = {
      name: redact ? 'backup-' + (backups.length + 1) : name,
      integrity: 'unavailable', lockfile: null, originalModules: null, partialModules: null,
    };
    backups.push(backup);
    try {
      localDirectory(directory);
      backup.originalModules = hasDirectory(join(directory, 'node_modules'));
      backup.partialModules = hasDirectory(join(directory, 'failed-node_modules'));
      Object.assign(backup, await checkPair(directory, buffer));
      if (backup.originalModules && measure) originals.push(directory);
    } catch {
      // Leave this entry unavailable. Report the rest without error messages
      // that might contain private paths, file data or parser input.
    }
  }
  const result = { markerPresent: before, backups };
  if (measure) {
    // Include original dependency trees only. Counting partially installed
    // files with working copies would distort the size of the npm fallback.
    result.originals = null;
    if (backups.every(b => b.integrity !== 'unavailable')) {
      const { projects, ...totals } = await audit(originals, { linksOnly: true, redact: true });
      if (projects.length !== originals.length) throw new Error('Overlapping backup directories.');
      let i = 0;
      for (const backup of backups) {
        if (!backup.originalModules) continue;
        const { files, logicalBytes } = projects[i++];
        backup.size = { files, logicalBytes };
      }
      result.originals = {
        logicalBytes: totals.logicalBytes, uniqueFileBytes: totals.uniqueFileBytes,
        hardlinkReuseBytes: totals.hardlinkReuseBytes,
      };
    }
  }
  result.markerPresent ||= Boolean(info(marker));
  result.needsAttention = result.markerPresent || backups.some(b => ['changed', 'unavailable'].includes(b.integrity));
  return result;
}
