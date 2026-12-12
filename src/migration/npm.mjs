import { createInterface } from 'node:readline/promises';
import { mkdtempSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { createHash } from 'node:crypto';
import { runPnpm } from '../engine/pnpm.mjs';
import {
  checkStandalone, info, localDirectory, lockfiles, regular, sameEntry, withProjectLock,
} from '../project.mjs';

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

export async function askMigration(plan, explicit, io = {}) {
  if (explicit) return true;
  const stdin = io.stdin ?? process.stdin, stdout = io.stdout ?? process.stdout;
  if (!stdin.isTTY || !stdout.isTTY) {
    throw new Error('Npm lockfile detected; no files changed. Use n27 install in a terminal or opt in with n27 install --migrate after review. Manual: n27 import.');
  }
  const rl = createInterface({input:stdin,output:stdout});
  try {
    const prompt = 'Npm project detected. Import the lockfile and install frozen? / 导入 npm 锁文件并安装？\n' +
      'The npm lockfile is kept. Existing node_modules is backed up. packageManager will be set to pnpm.\n' +
      '保留 npm 锁文件，备份旧依赖目录，安装工具会切换为 pnpm。 [y/N] ';
    const answer = await rl.question(prompt);
    return /^(y|yes|是|确认)$/i.test(answer.trim());
  } finally { rl.close(); }
}

function revalidate(plan) {
  const next = migrationPlan(plan.directory);
  if (!sameEntry(plan.manifestStat, next.manifestStat) || !next.current.equals(plan.current) ||
      !sameEntry(plan.lockStat, next.lockStat) || !next.lockBytes.equals(plan.lockBytes) ||
      ((plan.moduleStat || next.moduleStat) && !sameEntry(plan.moduleStat, next.moduleStat))) {
    throw new Error('Project changed after the migration prompt. No dependency files were modified.');
  }
  return next;
}

function checkFile(path, expected) {
  regular(path);
  if (!readFileSync(path).equals(expected)) throw new Error('Unexpected edit to ' + path);
}

function moveAside(source, destination) {
  if (info(destination)) throw new Error('Recovery path already exists: ' + destination);
  renameSync(source, destination);
}

export function migrateNpm(plan, pnpmVersion, run = runPnpm) {
  return withProjectLock(plan.directory, retainMarker => {
    const { directory, manifest, lock, modules, moduleStat, current, lockBytes, pkg, manifestStat } = revalidate(plan);
    const pnpmLock = join(directory, 'pnpm-lock.yaml');
    const backup = mkdtempSync(join(directory, '.n27-migration-'));
    const save = (name, data) => writeFileSync(join(backup, name), data, { flag: 'wx', mode: 0o600, flush: true });
    // Protect the backup even when the project has no ignore rules of its own.
    // Set these before writing manifest data or moving existing dependencies.
    save('.gitignore', '*\n');
    save('.npmignore', '*\n');
    save('package.json', current);
    save('npm-lock.original', lockBytes);
    const hash = data => createHash('sha256').update(data).digest('hex');
    const record = Buffer.from(JSON.stringify({
      version: 1, lockfile: basename(lock), manifestSha256: hash(current), lockSha256: hash(lockBytes),
    }, null, 2) + '\n');
    save('recovery.json', record);
    save('recovery.txt', 'Original npm manifest, lockfile and (if present) node_modules. Keep this folder private.\n');
    // Verify the saved data before moving the original directory or changing the project.
    checkFile(join(backup, 'package.json'), current);
    checkFile(join(backup, 'npm-lock.original'), lockBytes);
    checkFile(join(backup, 'recovery.json'), record);
    const manager = 'pnpm@' + pnpmVersion;
    const newline = current.includes(Buffer.from('\r\n')) ? '\r\n' : '\n';
    const replacement = pkg.packageManager === manager ? current : Buffer.from(
      JSON.stringify({ ...pkg, packageManager: manager }, null, 2).replaceAll('\n', newline) + newline
    );
    function replaceManifest(data, expected) {
      const temp = join(backup, 'manifest.new');
      writeFileSync(temp, data, { flag: 'wx', mode: Number(manifestStat.mode & 0o777n) });
      checkFile(manifest, expected);
      renameSync(temp, manifest);
    }
    let moved = false;
    let replaced = false;
    let started = false;
    try {
      if (moduleStat) {
        moveAside(modules, join(backup, 'node_modules'));
        moved = true;
      }
      if (!replacement.equals(current)) {
        replaceManifest(replacement, current);
        replaced = true;
      }
      started = true;
      if (run(['import'], directory) !== 0 || !info(pnpmLock)?.isFile()) throw new Error('pnpm import failed.');
      regular(pnpmLock);
      if (run(['install', '--frozen-lockfile', '--ignore-scripts'], directory) !== 0) {
        throw new Error('Frozen installation failed.');
      }
      checkFile(lock, lockBytes);
      checkFile(manifest, replacement);
      regular(pnpmLock);
      return backup;
    } catch (error) {
      try {
        if (started && info(modules)) {
          localDirectory(modules);
          moveAside(modules, join(backup, 'failed-node_modules'));
        }
        if (started && info(pnpmLock)) {
          regular(pnpmLock);
          moveAside(pnpmLock, join(backup, 'failed-pnpm-lock.yaml'));
        }
        if (moved) moveAside(join(backup, 'node_modules'), modules);
        if (replaced) replaceManifest(current, replacement);
        checkFile(manifest, current);
        checkFile(lock, lockBytes);
      } catch (recovery) {
        retainMarker();
        throw new Error(error.message + ' Automatic rollback incomplete: ' + recovery.message + ' Backup: ' + backup);
      }
      throw new Error(error.message + ' Original project restored. Backup: ' + backup);
    }
  });
}
