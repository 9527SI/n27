import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { checkStandalone, info, localDirectory, lockfiles, physicalPath, readInstalledManifest,
  readManifest, readSmall, regular, sameEntry } from '../project.mjs';
import { isPackageName } from '../package-name.mjs';

export const sha = data => createHash('sha256').update(data).digest('hex');
export const fileId = s => s.dev + ':' + s.ino;
export const reserved = path => path.split(sep).some(p => /^(?:node_modules|\.git|\.n27-migration.*)$/i.test(p));
const maxLock = 64n * 1024n * 1024n;
const allowed = /\.(?:[mc]?js|d\.[mc]?ts|(?:[mc]?js|css|d\.ts)\.map|css|woff2?|ttf|svg|png|md|txt|json)$/i;
const ignore = /^(?:bin|temp|tmp|coverage|cache|test|tests|fixtures|vendor|examples|patches|node_modules|__tests__|__fixtures__)$/i;
const safe = name => /^[a-z0-9_@+$()[\]-][a-z0-9_@+$()[\]. ,-]*$/i.test(name) && !/[. ]$/.test(name) &&
  !/^(?:con|aux|prn|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(name);
const lifecycle = pkg => ['preinstall', 'install', 'postinstall'].some(name => pkg.scripts?.[name] !== undefined);

// A registry package key can be nested, but never supply an arbitrary filesystem path.
export function packageName(key) {
  if (!key.startsWith('node_modules/')) return;
  const names = key.slice(13).split('/node_modules/');
  if (names.every(n => isPackageName(n) && n.split('/').every(p => safe(p) && !/^node_modules$/i.test(p)))) {
    return names.at(-1);
  }
}

export function gitGuard(root, options) {
  let repo = root;
  while (!info(join(repo, '.git'))) {
    if (dirname(repo) === repo) return;
    repo = dirname(repo);
  }
  const sub = relative(repo, join(root, 'node_modules')).split(sep).join('/') + '/';
  function git(...args) {
    const trust = options.trusted?.has(repo) ? ['-c', 'safe.directory=' + repo.split(sep).join('/')] : [];
    const result = spawnSync('git', ['--no-optional-locks', ...trust, '-c', 'core.fsmonitor=false',
      '-c', 'core.untrackedCache=false', '-C', repo, ...args], {
      cwd: dirname(process.execPath), windowsHide: true, timeout: 30000, encoding: 'utf8',
      env: Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key))),
    });
    if (result.status !== 0 || result.error) throw new Error('Cannot verify Git state. Check trust and ignored dependencies.');
    return result.stdout;
  }
  if (git('ls-files', '-z', '--', ':(literal)' + sub.slice(0, -1)) ||
      (!options.optimize && git('status', '--porcelain=v1', '-z', '--untracked-files=normal'))) {
    throw new Error('Use clean projects with no tracked dependency files.');
  }
  if (sub.startsWith(':') || !git('check-ignore', '--', sub)) throw new Error('Git must ignore node_modules.');
}

function readLock(file, snapshots) {
  const stat = regular(file);
  const bytes = readSmall(file, maxLock, stat);
  snapshots.push([file, stat, sha(bytes)]);
  return new TextDecoder('utf8', { fatal: true }).decode(bytes);
}

function loadLock(file, snapshots) {
  const lock = JSON.parse(readLock(file, snapshots));
  if (![2, 3].includes(lock.lockfileVersion) || !lock.packages || typeof lock.packages !== 'object' || Array.isArray(lock.packages)) {
    throw new Error('Expected npm lockfile v2 or v3.');
  }
  return lock.packages;
}

// Accept only unambiguous registry entries in Yarn Classic's text format.
// Never interpret a descriptor or a URL as a filesystem path.
export function yarnPackages(root, snapshots, mixed) {
  const lock = readLock(join(root, 'yarn.lock'), snapshots);
  if (!/^# yarn lockfile v1\r?$/m.test(lock)) throw new Error('Expected Yarn Classic.');
  const receipt = join(root, 'node_modules', '.yarn-integrity');
  const urls = info(receipt) ? new Set(Object.values(JSON.parse(readLock(receipt, snapshots)).lockfileEntries)) : null;
  if (!mixed && !urls) throw new Error('Missing Yarn Classic installation data.');
  const entries = new Map(), blocked = new Set();
  for (const record of lock.split(/\r?\n\r?\n/)) {
    const header = /^"?((?:@[\w+.-]+\/)?[\w+.-]+)@/.exec(record);
    if (!header) continue;
    const key = 'node_modules/' + header[1];
    if (!packageName(key)) continue;
    const version = /^  version "([^\r\n"]+)"\r?$/m.exec(record)?.[1];
    const integrity = /^  integrity (sha512-[A-Za-z0-9+/]{86}==)\r?$/m.exec(record)?.[1];
    const resolved = /^  resolved "(https:\/\/[^\r\n"]+)"\r?$/m.exec(record)?.[1];
    if (!version || !integrity || !resolved || (urls && !urls.has(resolved))) continue;
    const token = JSON.stringify([key, version]);
    if (entries.has(token) && entries.get(token).integrity !== integrity) blocked.add(token);
    entries.set(token, { key, version, integrity, resolved });
  }
  for (const key of blocked) entries.delete(key);
  return entries;
}

// Classic records versions, not their hoisted positions. Walk only physical
// packages whose installed parent and child each have registry evidence.
function nestedYarn(root, yarn, installed) {
  const queue = Object.keys(installed);
  for (const parent of queue) {
    const folder = join(root, parent);
    if (info(join(folder, '.git')) || lifecycle(JSON.parse(readInstalledManifest(folder)))) continue;
    const modules = join(folder, 'node_modules');
    if (!info(modules)?.isDirectory() || info(join(modules, '.git'))) continue;
    const names = [];
    for (const name of readdirSync(modules).sort()) {
      if (!safe(name)) continue;
      if (!name.startsWith('@')) names.push(name);
      else if (info(join(modules, name))?.isDirectory()) {
        for (const child of readdirSync(join(modules, name)).sort()) {
          if (safe(child)) names.push(name + '/' + child);
        }
      }
    }
    for (const name of names) {
      const key = parent + '/node_modules/' + name;
      const dir = join(root, key);
      if (!packageName(key) || !info(dir)?.isDirectory() || !info(join(dir, 'package.json'))?.isFile() ||
          info(join(dir, '.git')) || relative(dir, physicalPath(dir))) continue;
      const data = JSON.parse(readInstalledManifest(dir));
      const entry = yarn.get(JSON.stringify(['node_modules/' + name, data.version]));
      if (!entry || data.name !== name || lifecycle(data)) continue;
      installed[key] = entry;
      queue.push(key);
      if (queue.length > 100000) throw new Error('Too many nested packages.');
    }
  }
}

function installedYarn(root, yarn, deep) {
  const installed = Object.create(null);
  for (const entry of yarn.values()) {
    const key = entry.key;
    if (installed[key]) continue;
    let dir = root;
    if (!key.split('/').every(part => {
      dir = join(dir, part);
      return info(dir)?.isDirectory();
    }) || !info(join(dir, 'package.json'))?.isFile()) continue;
    const data = JSON.parse(readInstalledManifest(dir));
    const match = yarn.get(JSON.stringify([key, data.version]));
    if (match && data.name === packageName(key)) installed[key] = match;
  }
  if (deep && info(join(root, 'node_modules', '.yarn-integrity'))) nestedYarn(root, yarn, installed);
  return installed;
}

export function project(input, index, options = {}) {
  const root = physicalPath(resolve(input));
  if (relative(root, resolve(input))) throw new Error('Select physical local project roots.');
  const original = localDirectory(root);
  if (dirname(root) === root || reserved(root) || relative(root, physicalPath(root)) || !original.ino ||
      (process.platform === 'win32' && !/^[a-z]:\\/i.test(root))) throw new Error('Select physical local project roots.');
  const { pkg, manifest, manifestStat, current } = readManifest(root);
  checkStandalone(root, pkg);
  const locks = lockfiles(root);
  const classic = options.optimize && locks.foreign.length === 1 && locks.foreign[0] === 'yarn.lock';
  const npm = locks.npmLocks.length === 1 && locks.npmLocks[0] === 'package-lock.json';
  if (locks.hasPnpmLock || (locks.foreign.length && !classic) || (!npm && (!classic || locks.npmLocks.length)) ||
      (pkg.packageManager && !(npm && /^npm@/.test(pkg.packageManager)) &&
        !(classic && /^yarn@1\./.test(pkg.packageManager))) || info(join(root, 'patches')) ||
      info(join(root, '.n27-migration.lock')) || Object.values(pkg.scripts ?? {}).some(s => /patch-package/i.test(s))) {
    throw new Error('Select standalone npm installs without patches, conflicting locks or active operations.');
  }
  const modules = join(root, 'node_modules');
  const tree = localDirectory(modules);
  if (tree.dev !== original.dev || !tree.ino || info(join(modules, '.pnpm')) || info(join(modules, '.modules.yaml'))) {
    throw new Error('Expected a physical npm installation on the project volume.');
  }
  if (info(join(modules, '.n27-migration.lock')) || info(join(modules, '.git'))) throw new Error('Busy or versioned dependencies.');
  gitGuard(root, options);
  const snapshots = [[manifest, manifestStat, sha(current)]];
  const declared = npm && loadLock(join(root, 'package-lock.json'), snapshots);
  const yarn = classic && yarnPackages(root, snapshots, npm);
  const installed = npm && info(join(modules, '.package-lock.json')) ?
    loadLock(join(modules, '.package-lock.json'), snapshots) :
    classic ? installedYarn(root, yarn, options.deep) : loadLock(join(modules, '.package-lock.json'), snapshots);
  const packages = new Map();
  for (const [key, entry] of Object.entries(installed)) {
    const name = packageName(key);
    const selected = npm ? declared[key] : entry;
    if (classic && yarn.get(JSON.stringify(['node_modules/' + name, entry?.version]))?.integrity !== entry?.integrity) continue;
    if (!name || !entry || !selected || entry.link || selected.link || entry.hasInstallScript || selected.hasInstallScript ||
        typeof entry.version !== 'string' || !entry.version || entry.version !== selected.version ||
        !/^sha512-[A-Za-z0-9+/]{86}==$/.test(entry.integrity) || entry.integrity !== selected.integrity ||
        typeof entry.resolved !== 'string' || !entry.resolved.startsWith('https://') || selected.resolved !== entry.resolved) continue;
    if (options.optimize && /^(?:geoip-lite|electron|app-builder-bin)$/i.test(name)) continue;
    packages.set(key, { name, version: entry.version, id: JSON.stringify([name, entry.version, entry.integrity]) });
  }
  return {
    index, root, modules, packages, device: tree.dev, optimize: options.optimize,
    guard: () => gitGuard(root, options),
    identity: [fileId(original), fileId(tree), ...snapshots.map(row => row[2])],
    verify(quick = false) {
      if (!sameEntry(original, localDirectory(root)) || !sameEntry(tree, localDirectory(modules)) ||
          snapshots.some(([file, stat, hash]) => {
            const now = regular(file);
            return !sameEntry(stat, now) || now.ctimeNs !== stat.ctimeNs || now.mtimeNs !== stat.mtimeNs ||
              (!quick && sha(readSmall(file, maxLock, now)) !== hash);
          })) throw new Error('Project inputs changed. Stop installers and check recovery data.');
    },
  };
}

export function projects(paths) {
  const list = paths.map((path, i) => project(path, i));
  if (new Set(list.map(p => p.device)).size !== 1 || new Set(list.map(p => p.identity[1])).size !== list.length) {
    throw new Error('Select distinct projects on one volume.');
  }
  return list;
}

function installedFolder(root, key, pkg) {
  let dir = root;
  for (const part of key.split('/')) {
    dir = join(dir, part);
    const s = info(dir);
    if (!s?.isDirectory() || s.isSymbolicLink()) return;
  }
  if (info(join(dir, '.git')) || info(join(dir, 'binding.gyp')) || !info(join(dir, 'package.json'))?.isFile()) return;
  const data = JSON.parse(new TextDecoder('utf8', { fatal: true }).decode(readInstalledManifest(dir)));
  if (data.name !== pkg.name || data.version !== pkg.version || lifecycle(data) || data.gypfile) return;
  const bin = new Set((typeof data.bin === 'string' ? [data.bin] : Object.values(data.bin ?? {}))
    .filter(file => typeof file === 'string').map(file => resolve(dir, file).toLowerCase()));
  return { dir, bin };
}

// Use the intersection of the two lockfiles, never a path from an undo receipt.
export function* candidates(project, key, pkg, minBytes, undo, stats, options) {
  const folder = installedFolder(project.root, key, pkg);
  if (!folder) { stats.unsuitablePackages++; return; }
  const queue = [folder.dir];
  for (const dir of queue) {
    const parent = info(dir);
    if (!parent?.isDirectory() || parent.isSymbolicLink() || !parent.ino || parent.dev !== project.device) {
      throw new Error('Dependency folder changed or crossed volumes.');
    }
    for (const item of readdirSync(dir, { withFileTypes: true })) {
      const name = item.name;
      if (!safe(name) || item.isSymbolicLink() || ignore.test(name)) continue;
      const path = join(dir, name);
      if (item.isDirectory()) { queue.push(path); continue; }
      const native = options.native && /^@(?:next\/swc-|rollup\/rollup-)/.test(pkg.name) && /\.node$/i.test(name);
      if (!item.isFile() || (!native && !allowed.test(name)) || /^(?:package(?:-lock)?\.json|tsconfig\.json)$/i.test(name) ||
          folder.bin.has(path.toLowerCase())) continue;
      const stat = info(path);
      if (!stat?.isFile() || !stat.ino || stat.dev !== project.device || !stat.nlink ||
          (process.platform !== 'win32' && (stat.mode & 0o7111n))) continue;
      if (stat.size < minBytes || stat.size > (native ? 128n : 64n) * 1024n * 1024n) { stats.outsideSize++; continue; }
      if (!undo && stat.nlink !== 1n) { stats.linked++; continue; }
      if (undo && stat.nlink < 2n) continue;
      yield { path, stat, parent, project: project.index, key, name: pkg.name, version: pkg.version, native,
        file: relative(folder.dir, path), relative: relative(project.modules, path) };
    }
  }
}
