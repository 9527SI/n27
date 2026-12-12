import { join } from 'node:path';
import { checkStandalone, info, localDirectory, lockfiles, sameContents, sameEntry } from '../project.mjs';

function unchanged(before, after) {
  return !before ? !after : sameEntry(before, after) && before.mode === after.mode &&
    before.nlink === after.nlink && before.size === after.size &&
    before.mtimeNs === after.mtimeNs && before.ctimeNs === after.ctimeNs;
}

function changed() {
  throw new Error('Project changed before writing. Review the inputs and retry after other writers have stopped.');
}

// The store lookup may run a second process. Keep the exact manifest bytes
// and cheap metadata for potentially large locks. Never read .npmrc contents
// here or follow a redirected dependency directory to inspect its children.
export function writeInputs(root, { manifest, manifestStat, current, pkg }) {
  const directory = localDirectory(root);
  const settings = join(root, '.npmrc');
  const config = info(settings);
  const fixedLocks = new Map();
  const entries = new Map();
  // Only the pnpm lock and node_modules should change during npm migration.
  const pnpmLock = join(root, 'pnpm-lock.yaml');
  const locks = lockfiles(root, (path, stat) => {
    (path === pnpmLock ? entries : fixedLocks).set(path, stat);
  });
  const remember = path => {
    const stat = info(path);
    entries.set(path, stat);
    return stat?.isDirectory();
  };
  const modules = join(root, 'node_modules');
  if (remember(modules)) {
    remember(join(modules, '.modules.yaml'));
    remember(join(modules, '.pnpm-workspace-state-v1.json'));
    const virtual = join(modules, '.pnpm');
    if (remember(virtual)) remember(join(virtual, 'lock.yaml'));
  }

  function verifyEntries(snapshots) {
    for (const [path, before] of snapshots) {
      if (!unchanged(before, info(path))) changed();
    }
  }

  function verifySettings() {
    if (!sameEntry(directory, localDirectory(root)) || !unchanged(config, info(settings))) changed();
    verifyEntries(fixedLocks);
    checkStandalone(root, pkg);
  }

  function verify() {
    verifySettings();
    if (!unchanged(manifestStat, info(manifest)) || !sameContents(manifest, current, manifestStat)) changed();
    verifyEntries(entries);
  }
  return { locks, verify, verifySettings };
}
