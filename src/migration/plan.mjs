import { readFileSync, realpathSync } from 'node:fs';
import { join, relative } from 'node:path';
import { checkStandalone, info, localDirectory, lockfiles, regular } from '../project.mjs';

export function migrationPlan(root) {
  const directory = realpathSync(root);
  if (relative(directory, root) !== '') throw new Error('Run from the physical project directory.');
  const { hasPnpmLock, npmLocks, foreign } = lockfiles(directory);
  if (hasPnpmLock || npmLocks.length !== 1 || foreign.length) {
    throw new Error('Expected exactly one npm lockfile and no other lockfile. Migrate in a clean copy.');
  }
  const manifest = join(directory, 'package.json');
  const lock = join(directory, npmLocks[0]);
  const modules = join(directory, 'node_modules');
  const manifestStat = regular(manifest);
  const current = readFileSync(manifest);
  const pkg = JSON.parse(current.toString('utf8'));
  checkStandalone(directory, pkg);
  if (pkg.packageManager && !/^(npm|pnpm)@/.test(pkg.packageManager)) {
    throw new Error('packageManager is not npm or pnpm. Migrate manually.');
  }
  const moduleStat = info(modules) && localDirectory(modules);
  if (moduleStat && info(join(modules, '.modules.yaml'))) {
    throw new Error('This folder has a pnpm install but no pnpm lockfile. Use a clean copy.');
  }
  return {
    directory, manifest, lock, modules, manifestStat, moduleStat, current,
    lockStat: regular(lock), lockBytes: readFileSync(lock), pkg,
  };
}
