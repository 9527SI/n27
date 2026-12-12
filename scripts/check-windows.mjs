import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  constants, copyFileSync, existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync,
  realpathSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.platform !== 'win32') throw new Error('Run this test on Windows.');
const root = fileURLToPath(new URL('../', import.meta.url));
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const tmp = realpathSync(tmpdir());
const scratch = mkdtempSync(join(tmp, 'n27-windows-'));
const dest = join(scratch, 'Portable 示例');
const buildRoot = join(scratch, 'Build 测试');
const bundle = join(buildRoot, 'n27-windows-' + version);
const setup = [join(bundle, 'setup.mjs'), '--no-path', '--dir', dest];
const exe = join(dest, 'bin', 'n27.exe');

function run(bin, args, success = true, cwd = scratch) {
  const result = spawnSync(bin, args, {
    cwd, encoding: 'utf8', timeout: 120000, windowsHide: true,
    env: { ...process.env, N27_STORE_DIR: join(scratch, 'store') },
  });
  if (result.error) throw result.error;
  assert.equal(result.status, success ? 0 : 1, result.stdout + result.stderr);
  return success ? result.stdout.trim() : result.stderr;
}

try {
  run(process.execPath, [join(root, 'scripts', 'build-windows.mjs'), buildRoot]);
  const conflict = join(scratch, 'conflict');
  const config = join(conflict, 'bin', 'n27-launcher.conf');
  mkdirSync(join(conflict, 'bin'), { recursive: true });
  writeFileSync(config, 'unrelated');
  assert.match(run(process.execPath, [...setup.slice(0, -1), conflict], false), /unmanaged/);
  assert.equal(readFileSync(config, 'utf8'), 'unrelated');
  const inside = join(bundle, 'app', 'accidental-copy');
  assert.match(run(process.execPath, [...setup.slice(0, -1), inside], false), /outside the bundle/);
  assert(!existsSync(inside));
  const redirected = join(scratch, 'redirected');
  symlinkSync(conflict, redirected, 'junction');
  assert.match(run(process.execPath, [...setup.slice(0, -1), join(redirected, 'install')], false), /physical folder/);
  assert(!existsSync(join(conflict, 'install')));
  run(process.execPath, setup);
  const launcherConfig = join(dest, 'bin', 'n27-launcher.conf');
  const [, runtime, entry] = readFileSync(launcherConfig, 'utf8').split('\n');
  assert.equal(runtime, process.execPath);
  assert(statSync(entry).isFile());
  const releases = join(dest, 'releases');
  const getVersions = () => readdirSync(releases).sort();
  const original = getVersions();
  const ids = () => [entry, exe, launcherConfig].map(file => statSync(file, { bigint: true }).ino);
  const before = ids();
  const lock = join(dest, '.n27-setup.lock');
  writeFileSync(lock, 'busy', { flag: 'wx' });
  assert.match(run(process.execPath, setup, false), /running or interrupted/);
  assert.equal(readFileSync(lock, 'utf8'), 'busy');
  unlinkSync(lock);
  assert.match(run(process.execPath, setup), /Reusing verified/);
  assert.deepEqual(getVersions(), original);
  assert.deepEqual(ids(), before);
  const app = dirname(dirname(entry));
  const bytes = readdirSync(app, { recursive: true }).reduce((total, path) => {
    const s = statSync(join(app, path));
    return total + (s.isFile() ? s.size : 0);
  }, 0);
  console.log('Repeat install reused ' + bytes + ' bytes. No additional release directory.');
  assert.equal(run(runtime, [entry, '--version']), version);
  assert.equal(run(exe, ['--version']), version);
  assert.match(run(exe, ['help', 'zh-CN']), /生命周期/);
  const project = join(scratch, 'app & demo');
  mkdirSync(join(project, 'node_modules'), { recursive: true });
  writeFileSync(join(project, 'node_modules', 'sample.txt'), 'abcd');
  assert.equal(JSON.parse(run(exe, ['audit', '--json', project])).logicalBytes, '4');
  assert.match(run(exe, ['bad-command'], false), /Unknown command/);
  writeFileSync(join(scratch, 'package.json'), '{"name":"portable-test","private":true}');
  run(exe, ['install', '--offline']);
  const edited = join(app, 'LICENSE');
  const local = readFileSync(edited);
  local[0] ^= 1;
  writeFileSync(edited, local);
  run(process.execPath, setup);
  assert.equal(getVersions().length, 2);
  const replacement = readFileSync(launcherConfig, 'utf8').split('\n')[2];
  assert.notEqual(replacement, entry);
  assert.deepEqual(readFileSync(edited), local);
  assert.deepEqual(readFileSync(join(dirname(dirname(replacement)), 'LICENSE')), readFileSync(join(root, 'LICENSE')));
  assert.equal(run(exe, ['--version']), version);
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
    const launcher = join(installed, 'bin', 'n27.exe');
    assert.equal(run(launcher, ['--version']), version);
    run(launcher, ['install', '--offline', '--frozen-lockfile']);
    if (process.argv[2] === '--export') {
      mkdirSync(output, { recursive: true });
      copyFileSync(zip, join(output, name + '.zip'), constants.COPYFILE_EXCL);
    }
  }
  console.log('Portable Windows launcher, bundled engine and conflict protection passed.');
} finally {
  assert.match(relative(tmp, realpathSync(scratch)), /^n27-windows-[a-z0-9]+$/i);
  rmSync(scratch, { recursive: true, force: true, maxRetries: 4 });
}
