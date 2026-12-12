import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  constants, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, symlinkSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkSkill } from './check-skill.mjs';
import { checkReinstall } from './check-reinstall.mjs';
import { parseCommand, renderCommand } from '../packaging/windows-command.mjs';
import { shortPaths } from './fixture-windows.mjs';
import { createScratch } from '../src/scratch.mjs';

if (process.platform !== 'win32') throw new Error('Run this test on Windows.');
const root = fileURLToPath(new URL('../', import.meta.url));
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const { path: scratch, cleanup } = createScratch('n27-windows-');
const dest = join(scratch, 'Portable 示例');
const buildRoot = join(scratch, 'Build 测试');
const bundle = join(buildRoot, 'n27-windows-' + version);
const setup = [join(bundle, 'setup.mjs'), '--no-path', '--dir', dest];
const command = join(dest, 'bin', 'n27.mjs');

function run(bin, args, success = true, cwd = scratch) {
  const result = spawnSync(bin, args, {
    cwd, encoding: 'utf8', timeout: 120000, windowsHide: true,
    env: { ...process.env, N27_STORE_DIR: join(scratch, 'store') },
  });
  if (result.error) throw result.error;
  assert.equal(result.status, success ? 0 : 1, result.stdout + result.stderr);
  return success ? result.stdout.trim() : result.stderr;
}

function treeBytes(root) {
  return readdirSync(root, { recursive: true }).reduce((total, path) => {
    const s = statSync(join(root, path));
    return total + (s.isFile() ? s.size : 0);
  }, 0);
}

try {
  run(process.execPath, [join(root, 'scripts', 'build-windows.mjs'), buildRoot]);
  const conflict = join(scratch, 'conflict');
  const config = join(conflict, 'bin', 'n27-launcher.conf');
  mkdirSync(join(conflict, 'bin'), { recursive: true });
  writeFileSync(config, 'unrelated');
  assert.match(run(process.execPath, [...setup.slice(0, -1), conflict], false), /unmanaged/);
  assert.equal(readFileSync(config, 'utf8'), 'unrelated');
  const editedCommand = join(scratch, 'unmanaged');
  mkdirSync(join(editedCommand, 'bin'), { recursive: true });
  const unmanaged = join(editedCommand, 'bin', 'n27.mjs');
  writeFileSync(unmanaged, '// personal file');
  assert.match(run(process.execPath, [...setup.slice(0, -1), editedCommand], false), /unmanaged/);
  assert.equal(readFileSync(unmanaged, 'utf8'), '// personal file');
  const inside = join(bundle, 'app', 'accidental-copy');
  assert.match(run(process.execPath, [...setup.slice(0, -1), inside], false), /outside the bundle/);
  assert(!existsSync(inside));
  const [short] = shortPaths(join(bundle, 'app'));
  if (short) {
    const alias = join(short, 'accidental-copy');
    assert.match(run(process.execPath, [...setup.slice(0, -1), alias], false), /outside the bundle/);
    assert(!existsSync(inside));
  }
  const redirected = join(scratch, 'redirected');
  symlinkSync(conflict, redirected, 'junction');
  assert.match(run(process.execPath, [...setup.slice(0, -1), join(redirected, 'install')], false), /physical folder/);
  assert(!existsSync(join(conflict, 'install')));
  // Simulate an older flat installation. Keep all of its files when
  // promoting a new application under a verified engine folder.
  const legacyId = '0.1.0-alpha.11-jZ4a9z';
  const legacy = join(dest, 'releases', legacyId);
  mkdirSync(legacy, { recursive: true });
  mkdirSync(dirname(command));
  writeFileSync(command, renderCommand(legacyId), { flag: 'wx' });
  writeFileSync(join(legacy, 'keep'), 'prior release', { flag: 'wx' });
  run(process.execPath, setup);
  assert.equal(readFileSync(join(legacy, 'keep'), 'utf8'), 'prior release');
  const current = () => parseCommand(readFileSync(command, 'utf8'));
  const id = current();
  const entry = join(dest, 'releases', id, 'bin', 'n27.mjs');
  assert(statSync(entry).isFile());
  const releases = join(dest, 'releases');
  const app = dirname(dirname(entry)), engine = dirname(app);
  const modules = join(engine, 'node_modules');
  assert.equal(dirname(engine), releases);
  assert(!existsSync(join(app, 'node_modules')));
  const getVersions = () => readdirSync(engine).filter(name => name !== 'node_modules').sort();
  const manager = join(modules, 'pnpm', 'bin', 'pnpm.cjs');
  const engineFileId = statSync(manager, { bigint: true }).ino;
  assert.equal(dirname(createRequire(entry).resolve('pnpm')), join(modules, 'pnpm'));
  const original = getVersions();
  const ids = () => [entry, command].map(file => statSync(file, { bigint: true }).ino);
  const before = ids();
  const lock = join(dest, '.n27-setup.lock');
  writeFileSync(lock, 'busy', { flag: 'wx' });
  assert.match(run(process.execPath, setup, false), /running or interrupted/);
  assert.equal(readFileSync(lock, 'utf8'), 'busy');
  unlinkSync(lock);
  assert.match(run(process.execPath, setup), /Reusing verified/);
  assert.deepEqual(getVersions(), original);
  assert.deepEqual(ids(), before);
  const bytes = treeBytes(engine), engineBytes = treeBytes(modules);
  assert.equal(treeBytes(join(bundle, 'app')), bytes);
  console.log('Repeat install reused ' + bytes + ' bytes. No additional release directory.');
  assert.equal(run(process.execPath, [entry, '--version']), version);
  assert.equal(run(process.execPath, [command, '--version']), version);
  assert.match(run(process.execPath, [command, 'help', 'zh-CN']), /生命周期/);
  const project = join(scratch, 'app & demo');
  mkdirSync(join(project, 'node_modules'), { recursive: true });
  writeFileSync(join(project, 'node_modules', 'sample.txt'), 'abcd');
  assert.equal(JSON.parse(run(process.execPath, [command, 'audit', '--json', project])).logicalBytes, '4');
  assert.match(run(process.execPath, [command, 'bad-command'], false), /Unknown command/);
  writeFileSync(join(scratch, 'package.json'), '{"name":"portable-test","private":true}');
  run(process.execPath, [command, 'install', '--offline']);
  const edited = join(app, 'LICENSE');
  const local = readFileSync(edited);
  local[0] ^= 1;
  writeFileSync(edited, local);
  assert.match(run(process.execPath, setup), /Reusing verified pnpm/);
  assert.equal(getVersions().length, 2);
  const replacement = join(releases, current(), 'bin', 'n27.mjs');
  assert.notEqual(replacement, entry);
  assert.equal(dirname(dirname(dirname(replacement))), engine);
  assert.equal(createRequire(replacement).resolve('pnpm'), createRequire(entry).resolve('pnpm'));
  assert.equal(statSync(manager, { bigint: true }).ino, engineFileId);
  assert.equal(statSync(manager).nlink, 1);
  const added = treeBytes(engine) - bytes;
  assert.equal(added, treeBytes(app));
  assert.equal(added + engineBytes, bytes);
  console.log('Second app reused ' + engineBytes + ' pnpm bytes and added ' + added + ' app bytes.');
  assert.deepEqual(readFileSync(edited), local);
  assert.deepEqual(readFileSync(join(dirname(dirname(replacement)), 'LICENSE')), readFileSync(join(root, 'LICENSE')));
  assert.equal(run(process.execPath, [command, '--version']), version);
  run(process.execPath, [command, 'install', '--offline', '--frozen-lockfile']);
  // A same-size local edit to the managed engine must cause isolation,
  // even though its package version still matches the new bundle.
  const notice = join(modules, 'pnpm', 'LICENSE');
  const changed = readFileSync(notice);
  changed[0] ^= 1;
  writeFileSync(notice, changed);
  run(process.execPath, setup);
  const isolated = join(releases, current());
  assert.notEqual(dirname(isolated), engine);
  assert.deepEqual(readFileSync(notice), changed);
  assert.deepEqual(readFileSync(join(dirname(isolated), 'node_modules', 'pnpm', 'LICENSE')),
    readFileSync(join(bundle, 'app', 'node_modules', 'pnpm', 'LICENSE')));
  assert.equal(run(process.execPath, [command, '--version']), version);
  assert.equal(readFileSync(join(legacy, 'keep'), 'utf8'), 'prior release');
  if (['--archive', '--export'].includes(process.argv[2])) {
    const output = join(root, 'dist');
    const name = 'n27-windows-' + version;
    const zip = join(scratch, name + '.zip');
    const tar = join(process.env.SystemRoot, 'System32', 'tar.exe');
    const unpacked = join(scratch, 'unpacked');
    mkdirSync(unpacked);
    // Windows tar can mangle Unicode arguments under a non-UTF-8 code page.
    // spawn sets cwd through the wide Windows API. Keep tar arguments relative.
    run(tar, ['-a', '-c', '-f', relative(buildRoot, zip), name], true, buildRoot);
    run(tar, ['-x', '-f', relative(unpacked, zip)], true, unpacked);
    const installed = join(scratch, 'from-zip');
    run(process.execPath, [join(unpacked, name, 'setup.mjs'), '--dir', installed, '--no-path']);
    const launcher = join(installed, 'bin', 'n27.mjs');
    assert.equal(run(process.execPath, [launcher, '--version']), version);
    checkSkill(scratch, launcher, version);
    checkReinstall(scratch, process.execPath, [launcher]);
    const direct = join(unpacked, name, 'n27.mjs');
    assert.equal(run(process.execPath, [direct, '--version']), version);
    checkReinstall(scratch, process.execPath, [direct]);
    run(process.execPath, [launcher, 'install', '--offline', '--frozen-lockfile']);
    if (process.argv[2] === '--export') {
      mkdirSync(output, { recursive: true });
      copyFileSync(zip, join(output, name + '.zip'), constants.COPYFILE_EXCL);
    }
  }
  console.log('Portable Windows launcher, bundled engine and conflict protection passed.');
} finally {
  cleanup();
}
