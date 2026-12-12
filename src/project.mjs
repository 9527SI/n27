import {
  closeSync, fstatSync, lstatSync, openSync, readdirSync, realpathSync, unlinkSync,
} from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';

export const info = path => lstatSync(path, { throwIfNoEntry: false, bigint: true });
export const sameEntry = (a, b) => Boolean(a && b && a.dev === b.dev && a.ino === b.ino);

export function regular(path) {
  const s = info(path);
  if (!s?.isFile() || s.isSymbolicLink() || s.nlink !== 1n) {
    throw new Error('Expected an unlinked regular file: ' + path);
  }
  return s;
}

export function localDirectory(path) {
  const s = info(path);
  if (!s?.isDirectory() || s.isSymbolicLink() || relative(path, realpathSync(path)) !== '') {
    throw new Error('Expected a physical directory: ' + path);
  }
  return s;
}

export function lockfiles(root) {
  const present = name => {
    const path = join(root, name);
    if (!info(path)) return false;
    regular(path);
    return true;
  };
  return {
    hasPnpmLock: present('pnpm-lock.yaml'),
    npmLocks: ['package-lock.json', 'npm-shrinkwrap.json'].filter(present),
    foreign: ['yarn.lock', 'bun.lock', 'bun.lockb'].filter(present),
  };
}

function inMigrationBackup(root) {
  return [root, realpathSync(root)].some(path =>
    path.split(sep).some(part => /^\.n27-migration-/i.test(part)));
}

export function checkStandalone(root, pkg) {
  if (inMigrationBackup(root)) {
    const error = new Error('Keep the migration backup intact. Use the original project or a clean copy.');
    error.code = 'N27_MIGRATION_BACKUP';
    throw error;
  }
  if (pkg.workspaces) throw new Error('Use a standalone project. Workspace installs need separate review.');
  for (let dir = root; ; dir = dirname(dir)) {
    if (info(join(dir, 'pnpm-workspace.yaml'))) {
      throw new Error('Found a pnpm workspace. Run N27 in a standalone copy outside the workspace.');
    }
    if (dirname(dir) === dir) break;
  }
}

export function checkModules(root) {
  const modules = join(root, 'node_modules');
  if (!info(modules)) return;
  localDirectory(modules);
  const meta = join(modules, '.modules.yaml');
  const state = '.pnpm-workspace-state-v1.json';
  if (info(join(modules, state))) regular(join(modules, state));
  if (!info(meta)) {
    // A successful installation with no dependencies leaves just this state file.
    if (readdirSync(modules).some(name => name !== state)) {
      throw new Error('Existing node_modules is not a recognized pnpm installation. Use a clean copy or review npm migration.');
    }
    return;
  }
  regular(meta);
  const virtual = join(modules, '.pnpm');
  if (info(virtual)) {
    localDirectory(virtual);
    const internalLock = join(virtual, 'lock.yaml');
    if (info(internalLock)) regular(internalLock);
  }
}

// All mutations share one exclusive marker, including recovery after interruption.
// Only the process that created it may release it.
export function withProjectLock(root, operation) {
  const marker = join(root, '.n27-migration.lock');
  let fd;
  try { fd = openSync(marker, 'wx', 0o600); }
  catch (err) {
    if (err.code === 'EEXIST') {
      throw new Error('An N27 operation is running or interrupted. Inspect the project and any backup before removing .n27-migration.lock.');
    }
    throw err;
  }
  let retain = false;
  try {
    const original = fstatSync(fd, { bigint: true });
    try { return operation(() => { retain = true; }); }
    finally {
      if (!retain && sameEntry(original, info(marker))) unlinkSync(marker);
    }
  } finally { closeSync(fd); }
}
