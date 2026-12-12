import { createInterface } from 'node:readline/promises';
import {
  closeSync, lstatSync, mkdtempSync, openSync, readFileSync, realpathSync,
  renameSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { join, relative } from 'node:path';
import { runPnpm } from '../engine/pnpm.mjs';

const info = path => {
  try { return lstatSync(path); }
  catch (err) { if (err.code === 'ENOENT') return null; throw err; }
};
function regular(path) {
  const i = info(path);
  if (!i?.isFile() || i.isSymbolicLink()) throw new Error('Expected a regular file: ' + path);
}
function localDirectory(path) {
  const i = info(path);
  if (!i?.isDirectory() || i.isSymbolicLink() || relative(path,realpathSync(path)) !== '') {
    throw new Error('Migration will not move a linked or non-directory path: ' + path);
  }
}

export function migrationPlan(root, npmLocks, foreign, pkg) {
  if (npmLocks.length !== 1 || foreign.length) throw new Error('Multiple package managers or npm lockfiles detected; migrate in a clean copy manually.');
  if (pkg.workspaces || info(join(root,'pnpm-workspace.yaml'))) throw new Error('Workspace migration needs individual review; use the manual import workflow.');
  if (pkg.packageManager && !/^(npm|pnpm)@/.test(pkg.packageManager)) throw new Error('packageManager is not npm or pnpm; migrate manually.');
  const directory = realpathSync(root);
  if (relative(directory,root) !== '') throw new Error('Run from the physical project directory.');
  const manifest = join(directory,'package.json'), lock = join(directory,npmLocks[0]), modules = join(directory,'node_modules');
  regular(manifest); regular(lock);
  const current = readFileSync(manifest);
  const lockBytes = readFileSync(lock);
  if (info(modules)) localDirectory(modules);
  const hasModules = Boolean(info(modules));
  if (hasModules && info(join(modules,'.modules.yaml'))) {
    throw new Error('This folder has a pnpm install but no pnpm lockfile; use a clean copy.');
  }
  return {directory,manifest,lock,modules,hasModules,current,lockBytes,pkg};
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

export function migrateNpm(plan, pnpmVersion, run = runPnpm) {
  const {directory,manifest,lock,modules,hasModules,current,lockBytes,pkg} = plan;
  const pnpmLock=join(directory,'pnpm-lock.yaml');
  const marker=join(directory,'.n27-migration.lock');
  let fd;
  try { fd=openSync(marker,'wx'); }
  catch (err) { if (err.code==='EEXIST') throw new Error('A migration is running or interrupted. Inspect the backup before removing .n27-migration.lock.'); throw err; }
  let backup, moved=false, touched=false, keepMarker=false;
  try {
    if (!readFileSync(manifest).equals(current) || !readFileSync(lock).equals(lockBytes) ||
      hasModules!==Boolean(info(modules)) || info(pnpmLock)) {
      throw new Error('Project changed after the migration prompt. No dependency files were modified.');
    }
    if (hasModules) localDirectory(modules);
    backup=mkdtempSync(join(directory,'.n27-migration-'));
    writeFileSync(join(backup,'package.json'),current,{flag:'wx'});
    writeFileSync(join(backup,'npm-lock.original'),lockBytes,{flag:'wx'});
    writeFileSync(join(backup,'recovery.txt'),
      'Original npm package.json and npm lock backup. If present, original node_modules was moved here. Do not commit this folder.\n',
      {flag:'wx'});
    if (hasModules) {
      renameSync(modules,join(backup,'node_modules'));
      moved=true;
    }
    touched=true;
    const manager='pnpm@'+pnpmVersion;
    if (pkg.packageManager!==manager) {
      const nl=current.includes(Buffer.from('\r\n'))?'\r\n':'\n';
      writeFileSync(manifest,JSON.stringify({...pkg,packageManager:manager},null,2).replaceAll('\n',nl)+nl);
    }
    if (run(['import'],directory)!==0 || !info(pnpmLock)?.isFile()) throw new Error('pnpm import failed.');
    if (run(['install','--frozen-lockfile','--ignore-scripts','--config.side-effects-cache=false'],directory)!==0) {
      throw new Error('Frozen installation failed.');
    }
    regular(lock);
    if (!readFileSync(lock).equals(lockBytes)) throw new Error('Original npm lockfile changed unexpectedly.');
    return backup;
  } catch (err) {
    if (!backup) throw err;
    try {
      if (touched) {
        if (info(modules)) {
          localDirectory(modules);
          renameSync(modules,join(backup,'failed-node_modules'));
        }
        if (info(pnpmLock)) {
          regular(pnpmLock);
          renameSync(pnpmLock,join(backup,'failed-pnpm-lock.yaml'));
        }
        writeFileSync(manifest,current);
        if (info(lock)) regular(lock);
        if (!info(lock) || !readFileSync(lock).equals(lockBytes)) writeFileSync(lock,lockBytes);
      }
      if (moved) renameSync(join(backup,'node_modules'),modules);
    } catch (recovery) {
      keepMarker=true;
      throw new Error(err.message + ' Automatic rollback incomplete: ' + recovery.message + ' Backup: ' + backup);
    }
    throw new Error(err.message + ' Original project restored. Backup: ' + backup);
  } finally {
    closeSync(fd);
    if (!keepMarker) unlinkSync(marker);
  }
}
