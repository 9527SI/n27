import { spawnSync } from 'node:child_process';
import {
  closeSync, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync,
  realpathSync, renameSync, rmdirSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { copyTree, sameTree } from './copy-tree.mjs';

if (process.platform !== 'win32') throw new Error('This installer is for Windows.');
if (Number(process.versions.node.split('.')[0]) < 22) throw new Error('Node.js 22+ is required.');
const source = fileURLToPath(new URL('./app/', import.meta.url));
const exe = fileURLToPath(new URL('./n27-launcher.exe', import.meta.url));
const args = process.argv.slice(2);
let noPath = false, custom;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--no-path') noPath = true;
  else if (args[i] === '--dir' && !custom && isAbsolute(args[i + 1] ?? '')) custom = args[++i];
  else throw new Error('Usage: node setup.mjs [--dir ABSOLUTE_PATH --no-path]');
}
if (custom && !noPath) throw new Error('--dir requires --no-path.');
if (!custom && !process.env.LOCALAPPDATA) throw new Error('LOCALAPPDATA is unavailable.');
const dest = resolve(custom ?? join(process.env.LOCALAPPDATA, 'N27'));
const bin = join(dest, 'bin'), releases = join(dest, 'releases');
const shim = join(bin, 'n27.exe'), config = join(bin, 'n27-launcher.conf');
const magic = 'N27 managed launcher';
const entry = join('bin', 'n27.mjs');
const required = [entry, join('node_modules', 'pnpm', 'bin', 'pnpm.cjs')];
const info = path => lstatSync(path, { throwIfNoEntry: false, bigint: true });

function inside(parent, path) {
  const rel = relative(parent, path);
  return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep);
}

// Reject redirected parents before creating missing children. In particular,
// never let a destination inside the extracted app become part of the copy.
function checkFolder(dir) {
  const s = info(dir);
  if (!s) return false;
  if (!s.isDirectory() || s.isSymbolicLink() || relative(dir, realpathSync(dir))) {
    throw new Error('Expected a physical folder: ' + dir);
  }
  return true;
}

function createFolder(dir) {
  if (checkFolder(dir)) return;
  const parent = dirname(dir);
  if (parent === dir) throw new Error('Missing install volume.');
  createFolder(parent);
  mkdirSync(dir);
}

if (/[%"!\r\n;]/.test(dest) || /[%"!\r\n]/.test(process.execPath)) {
  throw new Error('Unsupported characters in install or Node path.');
}
if (!checkFolder(source) || dest === dirname(dest) || inside(dirname(source), dest) || inside(dest, source)) {
  throw new Error('Use a separate installation directory outside the bundle.');
}
const pkg = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'));
const bundled = JSON.parse(readFileSync(join(source, 'node_modules', 'pnpm', 'package.json'), 'utf8'));
if (pkg.name !== 'n27' || !/^[A-Za-z0-9.-]+$/.test(pkg.version) ||
    bundled.version !== pkg.dependencies.pnpm || !info(exe)?.isFile() ||
    required.some(file => !info(join(source, file))?.isFile())) {
  throw new Error('Invalid N27 release bundle.');
}

function inspectLauncher() {
  const original = [info(shim), info(config)];
  for (const s of original) {
    if (s && (!s.isFile() || s.isSymbolicLink() || s.nlink !== 1n)) {
      throw new Error('Invalid launcher path in ' + bin);
    }
  }
  if (!original[0] && !original[1]) return {};
  const text = original[1] && original[1].size < 256_000n ? readFileSync(config, 'utf8') : '';
  const lines = text.split('\n');
  const folder = lines[2] ? dirname(dirname(lines[2])) : '';
  if (!original[0] || lines.length !== 4 || lines[3] !== '' || lines[0] !== magic ||
      !isAbsolute(lines[1]) || dirname(folder) !== releases || lines[2] !== join(folder, entry)) {
    throw new Error('Not overwriting an unmanaged launcher in ' + bin);
  }
  return { folder, text, original };
}

function replacePrepared(from, to, original) {
  const now = info(to);
  if (!original) {
    // COPYFILE_EXCL also protects an unrelated file created after preflight.
    copyTree(from, to);
    unlinkSync(from);
  } else {
    if (!now || now.nlink !== 1n || now.dev !== original.dev || now.ino !== original.ino ||
        now.ctimeNs !== original.ctimeNs || now.size !== original.size) {
      throw new Error('Launcher changed during installation: ' + to);
    }
    renameSync(from, to);
  }
}

function install() {
  createFolder(bin);
  createFolder(releases);
  const current = inspectLauncher();
  let release = current.folder;
  if (release && sameTree(source, release)) {
    console.log('Reusing verified N27 ' + pkg.version + ' files.');
  } else {
    release = mkdtempSync(join(releases, pkg.version + '-'));
    for (const name of readdirSync(source)) copyTree(join(source, name), join(release, name));
    for (const file of required) {
      if (!info(join(release, file))?.isFile()) throw new Error('Incomplete installation: ' + file);
    }
  }
  const text = [magic, process.execPath, join(release, entry), ''].join('\n');
  const updateExe = !sameTree(exe, shim);
  if (!updateExe && current.text === text) return;
  const prepared = mkdtempSync(join(bin, '.n27-'));
  const tempExe = join(prepared, 'n27.exe'), tempConfig = join(prepared, 'n27.conf');
  if (updateExe) copyTree(exe, tempExe);
  if (current.text !== text) writeFileSync(tempConfig, text, { flag: 'wx' });
  if (updateExe) replacePrepared(tempExe, shim, current.original?.[0]);
  if (current.text !== text) replacePrepared(tempConfig, config, current.original?.[1]);
  rmdirSync(prepared);
}

function addToPath() {
  const system = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32');
  const conflicts = spawnSync(join(system, 'where.exe'), ['n27'], { encoding: 'utf8', windowsHide: true });
  if (![0, 1].includes(conflicts.status) || (conflicts.status === 0 &&
      conflicts.stdout.split(/\r?\n/).filter(Boolean).some(x => x.toLowerCase() !== shim.toLowerCase()))) {
    console.error('Cannot confirm a free n27 command. User PATH was not changed. Use the full path below.');
    return;
  }
  const script = "$ErrorActionPreference='Stop'; $p=$env:N27_INSTALL_BIN; " +
    "$s=[Environment]::GetEnvironmentVariable('Path','User'); " +
    "if (($s -split ';') -notcontains $p) { " +
    "$k=[Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment'); " +
    "if ($k) { try { $raw=$k.GetValue('Path','',[Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames) } finally { $k.Dispose() }; " +
    "if ([string]$raw -cne [string]$s -or $raw -match '%') { exit 2 } }; " +
    "if ($s -and !$s.EndsWith(';')) { $s+=';' }; " +
    "[Environment]::SetEnvironmentVariable('Path', ($s+$p), 'User') }";
  const powerShell = join(system, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const run = spawnSync(powerShell, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
    { env: { ...process.env, N27_INSTALL_BIN: bin }, stdio: 'inherit' });
  if (run.status === 2) {
    console.error('Preserved the existing user PATH with variable references. Use the full path below.');
    return;
  }
  if (run.error || run.status !== 0) throw new Error('N27 files saved but PATH update failed: ' + shim);
  console.log('Open a new terminal, then run: n27 --version');
}

createFolder(dest);
const marker = join(dest, '.n27-setup.lock');
let lock;
try { lock = openSync(marker, 'wx'); }
catch (error) {
  if (error.code === 'EEXIST') throw new Error('Setup is running or interrupted. Inspect ' + marker);
  throw error;
}
try {
  const original = fstatSync(lock, { bigint: true });
  try {
    install();
    if (!noPath) addToPath();
  } finally {
    const now = info(marker);
    if (now && original.dev === now.dev && original.ino === now.ino) unlinkSync(marker);
  }
} finally { closeSync(lock); }
console.log('Launcher: ' + shim);
