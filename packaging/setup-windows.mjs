import {
  closeSync, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync,
  realpathSync, renameSync, rmdirSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { copyTree, sameTree } from './copy-tree.mjs';
import { parseCommand, renderCommand } from './windows-command.mjs';

if (process.platform !== 'win32') throw new Error('This installer is for Windows.');
if (Number(process.versions.node.split('.')[0]) < 22) throw new Error('Node.js 22+ is required.');
const source = fileURLToPath(new URL('./app/', import.meta.url));
const args = process.argv.slice(2);
let custom;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--no-path') continue; // Accepted for compatibility. Setup never changes PATH.
  if (args[i] === '--dir' && !custom && isAbsolute(args[i + 1] ?? '')) custom = args[++i];
  else throw new Error('Usage: node setup.mjs [--dir ABSOLUTE_PATH]');
}
if (!custom && !process.env.LOCALAPPDATA) throw new Error('LOCALAPPDATA is unavailable.');
const dest = resolve(custom ?? join(process.env.LOCALAPPDATA, 'N27'));
const bin = join(dest, 'bin'), releases = join(dest, 'releases');
const shim = join(bin, 'n27.mjs');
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

if (!checkFolder(source) || dest === dirname(dest) || inside(dirname(source), dest) || inside(dest, source)) {
  throw new Error('Use a separate installation directory outside the bundle.');
}
const pkg = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'));
const bundled = JSON.parse(readFileSync(join(source, 'node_modules', 'pnpm', 'package.json'), 'utf8'));
if (pkg.name !== 'n27' || !/^[A-Za-z0-9.-]+$/.test(pkg.version) ||
    bundled.version !== pkg.dependencies.pnpm ||
    required.some(file => !info(join(source, file))?.isFile())) {
  throw new Error('Invalid N27 release bundle.');
}

function inspectLauncher() {
  for (const name of ['n27.cmd', 'n27.exe', 'n27-launcher.conf', 'n27.bat', 'n27.ps1', 'n27.com']) {
    if (info(join(bin, name))) {
      throw new Error('Existing legacy or unmanaged launcher in ' + bin + '. Use a separate --dir with --no-path.');
    }
  }
  const original = info(shim);
  if (!original) return {};
  if (!original.isFile() || original.isSymbolicLink() || original.nlink !== 1n || original.size > 256_000n) {
    throw new Error('Invalid launcher path in ' + bin);
  }
  const text = readFileSync(shim, 'utf8');
  const id = parseCommand(text);
  return { folder: join(releases, id), text, original };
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
  const text = renderCommand(basename(release));
  if (current.text === text) return;
  const prepared = mkdtempSync(join(bin, '.n27-'));
  const command = join(prepared, 'n27.mjs');
  writeFileSync(command, text, { flag: 'wx' });
  replacePrepared(command, shim, current.original);
  rmdirSync(prepared);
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
  } finally {
    const now = info(marker);
    if (now && original.dev === now.dev && original.ino === now.ino) unlinkSync(marker);
  }
} finally { closeSync(lock); }
console.log('Run: node "' + shim + '" --version');
