import { realpathSync } from 'node:fs';
import { join, relative } from 'node:path';
import { checkStandalone, info, localDirectory, lockfiles, readManifest, regular } from '../project.mjs';

// The manifest has already passed strict JSON parsing. Locate the top-level
// string by offsets in the original text so changing the package manager
// never rewrites unrelated numbers, escapes, indentation or line endings.
function managerRange(source) {
  const tokens = /"[^"\\]*(?:\\.[^"\\]*)*"|[{}[\]]/g;
  const separator = /\s*:\s*/y;
  let depth = 0, found, match;
  while ((match = tokens.exec(source))) {
    const token = match[0];
    if (token.length === 1) {
      depth += token === '{' || token === '[' ? 1 : -1;
      continue;
    }
    if (depth !== 1 || JSON.parse(token) !== 'packageManager') continue;
    separator.lastIndex = tokens.lastIndex;
    if (!separator.test(source)) continue;
    const start = separator.lastIndex;
    if (found || source[start] !== '"') throw new Error('Expected one packageManager string.');
    const value = tokens.exec(source);
    if (value?.index !== start) throw new Error('Cannot locate packageManager.');
    found = { start, end: tokens.lastIndex };
  }
  if (!found) throw new Error('Cannot locate packageManager.');
  return found;
}

// A read-only eligibility check needs the lock's metadata, not its contents.
export function migrationLayout(root, manifestData = readManifest(root)) {
  const directory = realpathSync(root);
  if (relative(directory, root) !== '') throw new Error('Run from the physical project directory.');
  const { hasPnpmLock, npmLocks, foreign } = lockfiles(directory);
  if (hasPnpmLock || npmLocks.length !== 1 || foreign.length) {
    throw new Error('Expected exactly one npm lockfile and no other lockfile. Migrate in a clean copy.');
  }
  const lock = join(directory, npmLocks[0]);
  const modules = join(directory, 'node_modules');
  const { pkg } = manifestData;
  checkStandalone(directory, pkg);
  const hasManager = Object.hasOwn(pkg, 'packageManager');
  if (hasManager && (typeof pkg.packageManager !== 'string' || !/^(npm|pnpm)@/.test(pkg.packageManager))) {
    throw new Error('packageManager is not npm or pnpm. Migrate manually.');
  }
  const range = hasManager ? managerRange(manifestData.current.toString('utf8')) : null;
  const moduleStat = info(modules) && localDirectory(modules);
  if (moduleStat && info(join(modules, '.modules.yaml'))) {
    throw new Error('This folder has a pnpm install but no pnpm lockfile. Use a clean copy.');
  }
  return { directory, lock, modules, moduleStat, ...manifestData, managerRange: range, lockStat: regular(lock) };
}
