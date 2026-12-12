import { createInterface } from 'node:readline/promises';
import { closeSync, fsyncSync, mkdtempSync, openSync, renameSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { createHash } from 'node:crypto';
import { writeInputs } from '../engine/write-guard.mjs';
import { prepareWrite } from '../engine/pnpm.mjs';
import { checkLocalPackages, verifyDirectPackages } from '../engine/verify.mjs';
import { info, localDirectory, manifestLimit, readChunks, regular, sameContents, sameEntry } from '../project.mjs';
import { withProjectLock } from '../operation-lock.mjs';
import { migrationLayout } from './plan.mjs';

function lockDigest(path, stat, destination) {
  const hash = createHash('sha256');
  const output = destination ? openSync(destination, 'wx', 0o600) : undefined;
  try {
    readChunks(path, stat, chunk => {
      hash.update(chunk);
      if (output !== undefined) writeFileSync(output, chunk);
    });
    if (output !== undefined) fsyncSync(output);
    return hash.digest('hex');
  } finally {
    if (output !== undefined) closeSync(output);
  }
}

export function migrationPlan(root) {
  const plan = migrationLayout(root);
  const inputs = writeInputs(plan.directory, plan);
  checkLocalPackages(plan.directory, plan.pkg, []);
  return { ...plan, inputs, lockSha256: lockDigest(plan.lock, plan.lockStat) };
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
      !sameEntry(plan.lockStat, next.lockStat) || next.lockSha256 !== plan.lockSha256 ||
      ((plan.moduleStat || next.moduleStat) && !sameEntry(plan.moduleStat, next.moduleStat))) {
    throw new Error('Project changed after the migration prompt. No dependency files were modified.');
  }
  plan.inputs.verify();
  return next;
}

function checkFile(path, expected) {
  if (!sameContents(path, expected)) throw new Error('Unexpected edit to ' + path);
}

function checkLock(path, expected) {
  if (lockDigest(path, regular(path)) !== expected) throw new Error('Unexpected edit to ' + path);
}

function moveAside(source, destination) {
  if (info(destination)) throw new Error('Recovery path already exists: ' + destination);
  renameSync(source, destination);
}

function pinManager({ pkg, current, managerRange }, version) {
  const manager = 'pnpm@' + version;
  if (pkg.packageManager === manager) return current;
  const source = current.toString('utf8');
  const value = JSON.stringify(manager);
  if (managerRange) {
    return Buffer.from(source.slice(0, managerRange.start) + value + source.slice(managerRange.end));
  }
  const open = source.indexOf('{') + 1;
  let end = source.lastIndexOf('}');
  while (end > open && /\s/.test(source[end - 1])) end--;
  let indent = /^\s*/.exec(source.slice(open))[0];
  if (end === open && /[\r\n]/.test(indent)) indent += '  ';
  const separator = end === open ? '' : ',';
  const entry = separator + indent + '"packageManager": ' + value;
  return Buffer.from(source.slice(0, end) + entry + source.slice(end));
}

export function migrateNpm(...args) {
  return migrateWithStore(...args).backup;
}

export function migrateWithStore(plan, pnpmVersion, engine, importMethod) {
  return withProjectLock(plan.directory, (retainMarker, verifyMarker) => {
    const approved = revalidate(plan);
    const prepared = engine ? { run: engine } : prepareWrite(approved.directory, importMethod);
    const { run, store } = prepared;
    // Resolving an implicit store involves another process. Recheck the
    // user's approved inputs before creating a backup or moving files.
    if (!engine && !process.env.N27_STORE_DIR) revalidate(approved);
    const { directory, manifest, lock, modules, moduleStat, current, lockStat, lockSha256, pkg, manifestStat } = approved;
    const replacement = pinManager(approved, pnpmVersion);
    if (BigInt(replacement.length) > manifestLimit) throw new Error('Updated package.json would exceed 8 MiB.');
    const pnpmLock = join(directory, 'pnpm-lock.yaml');
    verifyMarker();
    const backup = mkdtempSync(join(directory, '.n27-migration-'));
    const created = localDirectory(backup);
    function verifyBackup() {
      verifyMarker();
      if (!sameEntry(created, localDirectory(backup))) throw new Error('Migration backup directory changed.');
    }
    function save(name, data) {
      verifyBackup();
      writeFileSync(join(backup, name), data, { flag: 'wx', mode: 0o600, flush: true });
    }
    // Protect the backup even when the project has no ignore rules of its own.
    // Set these before writing manifest data or moving existing dependencies.
    save('.gitignore', '*\n');
    save('.npmignore', '*\n');
    save('package.json', current);
    const savedLock = join(backup, 'npm-lock.original');
    verifyBackup();
    if (lockDigest(lock, lockStat, savedLock) !== lockSha256) throw new Error('Lockfile changed during backup.');
    const hash = data => createHash('sha256').update(data).digest('hex');
    const record = Buffer.from(JSON.stringify({
      version: 1, lockfile: basename(lock), manifestSha256: hash(current), lockSha256,
    }, null, 2) + '\n');
    save('recovery.json', record);
    save('recovery.txt', 'Original npm manifest, lockfile and (if present) node_modules. Keep this folder private.\n');
    // Verify the saved data before moving the original directory or changing the project.
    checkFile(join(backup, 'package.json'), current);
    checkLock(savedLock, lockSha256);
    checkFile(join(backup, 'recovery.json'), record);
    // Copying and verifying a large lock can take time. Stop here, outside
    // rollback, if another program changed the original project meanwhile.
    approved.inputs.verify();
    verifyBackup();
    function replaceManifest(data, expected) {
      verifyBackup();
      const temp = join(backup, 'manifest.new');
      writeFileSync(temp, data, { flag: 'wx', mode: Number(manifestStat.mode & 0o777n) });
      checkFile(manifest, expected);
      renameSync(temp, manifest);
    }
    let moved = false;
    let replaced = false;
    let started = false;
    let installing = false;
    try {
      if (moduleStat) {
        moveAside(modules, join(backup, 'node_modules'));
        moved = true;
      }
      if (!replacement.equals(current)) {
        replaceManifest(replacement, current);
        replaced = true;
      }
      verifyBackup();
      approved.inputs.verifySettings();
      if (info(pnpmLock) || info(modules)) throw new Error('Project changed before import.');
      started = true;
      if (run(['import']) !== 0 || !info(pnpmLock)?.isFile()) throw new Error('pnpm import failed.');
      verifyBackup();
      approved.inputs.verifySettings();
      checkFile(manifest, replacement);
      regular(pnpmLock);
      if (info(modules)) throw new Error('Unexpected dependency directory after import.');
      installing = true;
      if (run(['install', '--frozen-lockfile', '--ignore-scripts']) !== 0) {
        throw new Error('Frozen installation failed.');
      }
      verifyBackup();
      checkLock(lock, lockSha256);
      checkFile(manifest, replacement);
      regular(pnpmLock);
      verifyDirectPackages(directory, pkg, store);
      return { backup, store };
    } catch (error) {
      try {
        verifyBackup();
        if (installing && info(modules)) {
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
        checkLock(lock, lockSha256);
      } catch (recovery) {
        retainMarker();
        throw new Error(error.message + ' Automatic rollback incomplete: ' + recovery.message + ' Backup: ' + backup);
      }
      throw new Error(error.message + ' Original project restored. Backup: ' + backup);
    }
  });
}
