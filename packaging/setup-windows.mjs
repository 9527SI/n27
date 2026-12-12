import {
  closeSync, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync,
  realpathSync, renameSync, rmdirSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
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
const dest = physicalTarget(resolve(custom ?? join(process.env.LOCALAPPDATA, 'N27')));
const bin = join(dest, 'bin'), releases = join(dest, 'releases');
const shim = join(bin, 'n27.mjs');
const entry = join('bin', 'n27.mjs');
const modules = join(source, 'node_modules');
const manager = join(modules, 'pnpm');
function info(path) { return lstatSync(path, { throwIfNoEntry: false, bigint: true }); }

function sameEntry(a, b) {
  return a && b && a.ino && a.dev === b.dev && a.ino === b.ino;
}

// Resolve existing short names before checking for overlap with the bundle.
function physicalTarget(path) {
  const rest = [];
  while (!checkFolder(path)) {
    const parent = dirname(path);
    if (parent === path) throw new Error('Missing install volume.');
    rest.push(basename(path));
    path = parent;
  }
  return join(realpathSync.native(path), ...rest.reverse());
}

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

if (!checkFolder(source) || dest === dirname(dest) ||
    inside(dirname(realpathSync.native(source)), dest) || inside(dest, realpathSync.native(source))) {
  throw new Error('Use a separate installation directory outside the bundle.');
}
if (!checkFolder(modules) || !checkFolder(manager) || !checkFolder(join(manager, 'bin')) ||
    !checkFolder(join(source, 'bin')) || [join(source, 'package.json'), join(manager, 'package.json'),
      join(source, entry), join(manager, 'bin', 'pnpm.cjs')].some(path => !info(path)?.isFile())) {
  throw new Error('Invalid N27 release bundle.');
}
const pkg = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'));
const bundled = JSON.parse(readFileSync(join(manager, 'package.json'), 'utf8'));
if (pkg.name !== '@9527si/n27' || !/^[A-Za-z0-9.-]+$/.test(pkg.version) ||
    !/^\d+\.\d+\.\d+$/.test(bundled.version) || bundled.version !== pkg.dependencies.pnpm) {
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
  const folder = join(releases, id);
  const engine = id.includes('/') ? dirname(folder) : undefined;
  return { folder, engine, text, original };
}

function updateLauncher(text, current, verify) {
  const prepared = mkdtempSync(join(bin, '.n27-'));
  const directory = info(prepared);
  const command = join(prepared, 'n27.mjs');
  writeFileSync(command, text, { flag: 'wx', flush: true });
  const written = info(command);
  verify();
  const now = inspectLauncher();
  if (now.text !== current.text || (current.original &&
      (!sameEntry(current.original, now.original) || current.original.ctimeNs !== now.original.ctimeNs))) {
    throw new Error('Launcher changed during installation.');
  }
  function checkCommand() {
    const stat = info(command);
    if (!sameEntry(directory, info(prepared)) || !sameEntry(written, stat) || stat.nlink !== 1n ||
        written.ctimeNs !== stat.ctimeNs || written.size !== stat.size || readFileSync(command, 'utf8') !== text) {
      throw new Error('Prepared launcher changed during installation.');
    }
  }
  checkCommand();
  if (current.original) renameSync(command, shim);
  else {
    // COPYFILE_EXCL protects an unrelated file created after preflight.
    copyTree(command, shim);
    checkCommand();
    unlinkSync(command);
  }
  if (sameEntry(directory, info(prepared))) rmdirSync(prepared);
}

// Node resolves pnpm from a physical node_modules in the parent. Each
// application stays independent and never links to another release's files.
function install(verifySetup) {
  createFolder(bin);
  createFolder(releases);
  const binStat = info(bin), releasesStat = info(releases);
  const current = inspectLauncher();
  let engine = current.engine, release = current.folder, engineStat, appStat;
  const verify = () => {
    verifySetup();
    if (!sameEntry(binStat, info(bin)) || !sameEntry(releasesStat, info(releases)) ||
        (engineStat && !sameEntry(engineStat, info(engine))) || (appStat && !sameEntry(appStat, info(release)))) {
      throw new Error('Setup directories changed. Inspect the installation and retry.');
    }
  };
  if (current.folder && !current.engine && sameTree(source, current.folder)) {
    verify();
    console.log('Reusing verified N27 ' + pkg.version + ' files.');
    return;
  }

  const appOnly = { separateEngine: true };
  if (engine && checkFolder(engine)) engineStat = info(engine);
  const reusable = engineStat && sameTree(modules, join(engine, 'node_modules'));
  verify();
  if (!reusable) {
    engine = mkdtempSync(join(releases, 'pnpm-' + bundled.version + '-'));
    engineStat = info(engine);
    copyTree(modules, join(engine, 'node_modules'));
  }
  if (reusable) appStat = info(release);
  if (!reusable || !sameTree(source, release, appOnly)) {
    verify();
    release = mkdtempSync(join(engine, pkg.version + '-'));
    appStat = info(release);
    for (const name of readdirSync(source)) {
      verify();
      if (name !== 'node_modules') copyTree(join(source, name), join(release, name));
    }
    if (!sameTree(source, release, appOnly) || !sameTree(modules, join(engine, 'node_modules'))) {
      throw new Error('Could not verify the copied application and engine. The launcher was not changed.');
    }
  }
  const require = createRequire(join(release, 'src', 'engine', 'pnpm.mjs'));
  const installed = dirname(require.resolve('pnpm'));
  if (relative(join(engine, 'node_modules', 'pnpm'), installed)) {
    throw new Error('Unexpected pnpm location. The launcher was not changed.');
  }
  verify();
  const text = renderCommand(basename(engine) + '/' + basename(release));
  if (current.text === text) {
    console.log('Reusing verified N27 ' + pkg.version + ' files.');
    return;
  }
  updateLauncher(text, current, verify);
  if (reusable) console.log('Reusing verified pnpm ' + bundled.version + ' files.');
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
  const folder = info(dest);
  function owned() {
    if (!sameEntry(folder, info(dest))) return false;
    const now = info(marker);
    return sameEntry(original, now) && now.nlink === 1n && !now.size &&
      now.ctimeNs === original.ctimeNs && now.mtimeNs === original.mtimeNs;
  }
  try {
    install(() => {
      if (!owned()) throw new Error('Setup marker changed. Inspect the installation before retrying.');
    });
  } finally {
    if (owned()) unlinkSync(marker);
  }
} finally { closeSync(lock); }
console.log('Run: node "' + shim + '" --version');
