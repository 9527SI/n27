import { opendirSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { audit } from './audit/index.mjs';
import { readLimit } from './audit/progress.mjs';
import { contains, storeFolders } from './audit/store.mjs';
import { info, localDirectory, physicalPath, sameEntry } from './project.mjs';

export const scanBounds = new Map([
  ['--top', ['top', undefined, 100]],
  ['--top-copies', ['topCopies', undefined, 100]],
  ['--top-store-copies', ['topStoreCopies', undefined, 100]],
  ['--top-packages', ['topPackages', undefined, 100]],
  ['--largest-packages', ['largestPackages', undefined, 100]],
  ['--max-depth', ['depth', 32, 128]],
  ['--max-projects', ['projects', 500, 5000]],
  ['--max-dirs', ['directories', 100000, 1000000]],
]);

const ignore = new Set(['node_modules', 'vendor', 'coverage', 'dist', 'build', 'out', 'target',
  'bower_components', 'appdata', '$recycle.bin', 'system volume information']);
const system = new Set(['windows', 'windows.old', 'program files', 'program files (x86)', 'programdata',
  'recovery', 'windowsapps', 'msocache', 'boot', 'proc', 'sys', 'dev', 'run', 'etc', 'var', 'private',
  'system', 'library', 'applications', 'volumes', 'bin', 'sbin', 'lib', 'lib64', 'usr', 'tmp']);
const locks = new Map([['pnpm-lock.yaml', 'pnpm'], ['package-lock.json', 'npm'], ['npm-shrinkwrap.json', 'npm'],
  ['yarn.lock', 'yarn'], ['bun.lock', 'bun'], ['bun.lockb', 'bun']]);

const reserved = path => path.split(sep).some(s => /^(node_modules|\.git|\.n27-migration(?:[-.].*)?)$/i.test(s));

// A literal, root-relative directory is intentionally narrower than a glob.
// Reject an invalid selection before starting the inventory, including holes
// in a caller-supplied array. Copy the list before invoking progress handlers.
function exclusions(paths) {
  if (!Array.isArray(paths) || paths.length > 32) throw new TypeError('Expected up to 32 excluded directories.');
  return Array.from(paths, value => {
    const parts = typeof value === 'string' && value.length <= 1024 && value.replaceAll('/', sep).split(sep);
    if (parts && parts[0] === '.') parts.shift();
    if (parts && parts.at(-1) === '') parts.pop();
    if (!parts?.length || parts.length > 128 || value.startsWith('-') || parts.some(name =>
      !name || name !== name.trim() || name.endsWith('.') ||
      /[\\:*?"<>|\x00-\x1f]/.test(name) || reserved(name))) {
      throw new TypeError('Use a literal folder relative to the scan root for each exclusion.');
    }
    return parts;
  }).sort((a, b) => a.length - b.length);
}

// Validate one component at a time so a junction or device boundary in an
// ancestor cannot redirect the next probe. Never list the excluded folder.
function pinExclusions(root, base, exclude, store) {
  const paths = new Map(), ids = new Set(), ancestors = new Set();
  const parents = new Set();
  for (const parts of exclude) {
    let path = root, stat;
    for (const name of parts) {
      path = join(path, name);
      stat = localDirectory(path);
      if (stat.dev !== base.dev || !stat.ino || ids.has(stat.ino) || sameEntry(stat, base)) {
        throw new Error('Expected distinct physical subdirectories on the selected volume.');
      }
      if (store) ancestors.add(stat.ino);
    }
    const physical = physicalPath(path);
    if (reserved(physical) || !contains(root, physical) || !sameEntry(stat, localDirectory(physical))) {
      throw new Error('Invalid exclusion.');
    }
    paths.set(physical, stat);
    parents.add(dirname(physical));
    ids.add(stat.ino);
  }
  if (store) {
    function check(target) {
      for (const path of paths.keys()) {
        if (contains(path, target) || contains(target, path)) throw new Error('Store and exclusions overlap.');
      }
    }
    check(store);
    const target = physicalPath(store);
    check(target);
    // Different spellings can refer to one directory on a case-insensitive
    // volume or a bind mount. A store lookup must never undo an opt-out.
    for (let path = target; ; path = dirname(path)) {
      const stat = info(path);
      if (!stat?.ino) throw new Error('Cannot verify store scope.');
      if (stat.dev !== base.dev) break;
      if (ids.has(stat.ino) || (path === target && ancestors.has(stat.ino))) {
        throw new Error('Store and exclusions overlap.');
      }
      if (sameEntry(stat, base) || dirname(path) === path) break;
    }
  }
  return {
    ids, paths, parents,
    verify() {
      for (const [path, stat] of paths) {
        if (!sameEntry(stat, localDirectory(path))) throw new Error('Excluded directory changed.');
      }
    },
  };
}

export function resolveScan(path, options, limits) {
  if (options.allocation && !options.measure && !options.duplicates) {
    throw new TypeError('--allocation requires --measure or --duplicates.');
  }
  if (options.maxReadBytes !== undefined) {
    if (!options.duplicates) throw new TypeError('--max-read-bytes requires --duplicates.');
    options = { ...options, maxReadBytes: readLimit(options.maxReadBytes) };
  }
  if (options.lookupStore !== undefined) {
    const store = options.lookupStore;
    if (!options.duplicates || typeof store !== 'string' || !store.trim() || /[\x00-\x1f]/.test(store)) {
      throw new TypeError('--lookup-store requires --duplicates and an explicit pnpm 10 store directory.');
    }
    const resolved = resolve(store);
    if (reserved(resolved) || dirname(resolved) === resolved ||
        (process.platform === 'win32' && (!/^[a-z]:\\/i.test(resolved) || /^[a-z]:(?![\\/])/i.test(store)))) {
      throw new TypeError('Choose a local pnpm 10 store outside dependencies and backups.');
    }
    options = { ...options, lookupStore: resolved };
  }
  if (options.topStoreCopies && (!options.lookupStore || options.top || options.topCopies || options.summary)) {
    throw new TypeError('Use --top-store-copies with --lookup-store and no other project ranking or --summary.');
  }
  const ranked = options.topPackages || options.largestPackages;
  if (options.packageNames && !ranked) throw new TypeError('--package-names requires a package ranking.');
  if (ranked && options.package) throw new TypeError('Package rankings cannot be combined with --package.');
  if (options.topPackages && !options.duplicates) throw new TypeError('--top-packages requires --duplicates.');
  if (options.largestPackages && !options.measure && !options.duplicates) {
    throw new TypeError('--largest-packages requires --measure or --duplicates.');
  }
  if (options.summary && (options.paths || options.top || options.topCopies)) {
    throw new TypeError('Use --summary without --paths, --top or --top-copies.');
  }
  if (options.package && !options.measure && !options.duplicates) throw new TypeError('--package requires --measure or --duplicates.');
  if (options.top && !options.measure && !options.duplicates) throw new TypeError('--top requires --measure or --duplicates.');
  if (options.topCopies && (!options.duplicates || options.top)) {
    throw new TypeError('--top-copies requires --duplicates and cannot be combined with --top.');
  }
  for (const [key, value] of scanBounds.values()) if (value !== undefined) limits[key] ??= value;
  const root = resolve(path);
  const volume = dirname(root) === root;
  if (volume !== Boolean(options.volume) ||
      (volume && (process.platform === 'win32' ? !/^[a-z]:[\\/]$/i.test(path) : path !== '/'))) {
    throw new Error('To scan a whole volume, pass its literal root and --volume. Omit --volume for a folder.');
  }
  if ((process.platform === 'win32' && (!/^[a-z]:\\/i.test(root) || /^[a-z]:(?![\\/])/i.test(path))) ||
      reserved(root)) {
    throw new Error('Choose a local project parent outside node_modules, Git metadata and migration backups.');
  }
  if (options.exclude !== undefined) options = { ...options, exclude: exclusions(options.exclude) };
  return { root, limits, ...options };
}

function projectAt(path, device) {
  const file = info(join(path, 'package.json'));
  if (!file?.isFile() || file.isSymbolicLink() || file.dev !== device) return;
  const modules = info(join(path, 'node_modules'));
  const installed = modules?.isDirectory() && !modules.isSymbolicLink() && modules.dev === device;
  const managers = new Set();
  let review = file.nlink !== 1n || Boolean(modules && !installed);
  for (const [name, manager] of locks) {
    const entry = info(join(path, name));
    if (!entry) continue;
    if (!entry.isFile() || entry.nlink !== 1n || entry.dev !== device) review = true;
    managers.add(manager);
  }
  const lockfile = managers.size > 1 ? 'mixed' : managers.values().next().value ?? 'none';
  if (lockfile === 'none' || lockfile === 'mixed' || info(join(path, 'pnpm-workspace.yaml')) || info(join(path, '.n27-migration.lock'))) review = true;
  return { modules, lockfile, review, state: installed ? 'installed' : modules ? 'skipped' : 'missing' };
}

// Count flags after measurement so that unreadable dependencies are included.
// Lockfile labels are fixed by projectAt, independent of any manifest data.
function summarize(report) {
  const lockfiles = { npm: 0, pnpm: 0, yarn: 0, bun: 0, mixed: 0, none: 0 };
  let missing = 0, review = 0;
  for (const row of report.projects) {
    lockfiles[row.lockfile]++;
    if (row.state === 'missing') missing++;
    if (row.review) review++;
  }
  const discovered = report.projects.length;
  report.summary = { discovered, missing, skippedInstalls: discovered - report.installed - missing, review, lockfiles };
}

// Rank only after auditing the full selection. Removing a project before
// measurement can misclassify links that connect two different projects.
function rank(report, limit, by) {
  const desc = (a, b) => Number(BigInt(b) - BigInt(a));
  const copies = by !== 'onlyHereLinks.withinScanBytes';
  const score = p => copies ? p[by] : p.onlyHereLinks.withinScanBytes;
  const rows = report.projects.filter(p => copies ? p[by] && p[by] !== '0' :
    p.onlyHereLinks && p.matchedFolders !== 0);
  rows.sort((a, b) => desc(score(a), score(b)) || desc(a.uniqueFileBytes, b.uniqueFileBytes));
  report.ranking = {
    by, limit, discovered: report.projects.length,
    omitted: report.projects.length - Math.min(rows.length, limit),
    review: report.projects.filter(p => p.review).length,
  };
  if (copies && report.totals) {
    const assigned = rows.reduce((sum, p) => sum + BigInt(score(p)), 0n);
    const total = by === 'extraCopyBytes' ? report.totals.sameVolumeDuplicateBytes :
      report.totals.storeLookup.separateCopies.bytes;
    report.ranking.assignedBytes = String(assigned);
    report.ranking.unassignedBytes = String(BigInt(total) - assigned);
  }
  report.projects = rows.slice(0, limit);
}

// Pin an explicitly requested lookup before discovery. Never enumerate
// the store as a project tree, even when it sits under the selected folder.
function pinStore(root, device, store) {
  const directories = new Map([[store, localDirectory(store)]]);
  const [, index] = storeFolders([root], store, directories, true);
  directories.set(index, localDirectory(index));
  const ids = new Set();
  for (const stat of directories.values()) {
    if (stat.dev !== device || !stat.ino) throw new Error('Choose a physical store on the selected volume.');
    ids.add(stat.ino);
  }
  return {
    ids,
    verify() {
      for (const [path, stat] of directories) {
        if (!sameEntry(stat, localDirectory(path))) throw new Error('Selected store changed.');
      }
    },
  };
}

// The default pass uses names and metadata only. Do not parse a manifest,
// run project code, enter a dependency tree or follow a directory link.
export async function scanProjects(options, { signal, progress } = {}) {
  const { limits, volume, duplicates } = options;
  signal?.throwIfAborted();
  const base = localDirectory(options.root);
  // Expand DOS short names before checking excluded ancestors.
  const root = physicalPath(options.root);
  if (reserved(root) || (dirname(root) === root) !== Boolean(volume) ||
      !sameEntry(base, localDirectory(root))) throw new Error('Unexpected scan root.');
  const omitted = options.exclude?.length ? pinExclusions(root, base, options.exclude, options.lookupStore) : null;
  const store = options.lookupStore ? pinStore(root, base.dev, options.lookupStore) : null;
  const verifyRoot = () => {
    omitted?.verify();
    store?.verify();
    if (!sameEntry(base, localDirectory(root))) throw new Error('Selected folder changed.');
  };
  const queue = [root], seen = new Set(), selected = [];
  const skipped = { excluded: 0, links: 0, otherVolumes: 0, unavailable: 0, depth: 0 };
  // Use one physical-device boundary for both the initial inventory and
  // dependency walks. Hard-linked files remain eligible for normal counting.
  function inScope(stat) {
    if (stat.dev !== base.dev) { skipped.otherVolumes++; return false; }
    if (!stat.ino || !stat.isDirectory()) return true;
    if (store?.ids.has(stat.ino) || omitted?.ids.has(stat.ino)) { skipped.excluded++; return false; }
    if (seen.has(stat.ino)) { skipped.links++; return false; }
    seen.add(stat.ino);
    return true;
  }
  const report = {
    mode: duplicates ? 'duplicates' : options.measure ? 'measure' : 'discover',
    directories: 0, installed: 0, skipped, limits, partial: false, projects: [],
    ...(options.package && { matchedProjects: 0 }),
  };
  // Do not serialize exception messages, absolute names or arbitrary error codes.
  // Bound the opt-in path list even when a volume contains many protected files.
  function unavailable(error, folder, phase) {
    skipped.unavailable++;
    const code = ['EPERM', 'EACCES', 'EBUSY', 'ENOENT', 'ENOTDIR', 'ENAMETOOLONG', 'ELOOP', 'EIO']
      .includes(error.code) ? error.code : 'OTHER';
    const counts = report.unavailableByCode ??= {};
    counts[code] = (counts[code] ?? 0) + 1;
    if (!options.paths || skipped.unavailable > 1000) return;
    const path = typeof error.path === 'string' && contains(folder, error.path) ? error.path : folder;
    (report.unavailablePaths ??= []).push({ phase, code, path: relative(root, path) || '.' });
  }
  let next = 0;
  for (let i = 0; i < queue.length; i++) {
    // Keep one directory handle open at a time. Yield between short batches
    // so cancellation still reaches long inventories with many small folders.
    if (i && i % 64 === 0) await new Promise(done => setImmediate(done));
    signal?.throwIfAborted();
    if (report.projects.length >= limits.projects) {
      report.stoppedBy = 'projects';
      break;
    }
    if (progress && performance.now() >= next) {
      await progress(Object.freeze({ phase: 'discovery', directories: report.directories, projects: report.projects.length }));
      next = performance.now() + 1000;
      signal?.throwIfAborted();
      verifyRoot();
    }
    const path = queue[i];
    queue[i] = null; // Release visited paths without changing the discovery limit.
    const depth = path === root ? 0 : relative(root, path).split(sep).length;
    try {
      const dir = localDirectory(path);
      if (!inScope(dir)) continue;
      const children = [];
      const exclusionsHere = omitted?.parents.has(path);
      let manifest = false;
      const handle = opendirSync(path, { bufferSize: 128 });
      try {
        let count = 0;
        for (let entry; (entry = handle.readSync()); ) {
          if (++count % 4096 === 0) await new Promise(done => setImmediate(done));
          signal?.throwIfAborted();
          if (entry.isSymbolicLink()) { skipped.links++; continue; }
          if (!entry.isDirectory()) {
            if (entry.isFile() && entry.name.toLowerCase() === 'package.json') manifest = true;
            continue;
          }
          const name = entry.name.toLowerCase();
          if ((exclusionsHere && omitted.paths.has(join(path, entry.name))) ||
              name.startsWith('.') || ignore.has(name) || (volume && !depth && system.has(name)) ||
              (process.platform === 'darwin' && name === 'library')) {
            skipped.excluded++;
          } else if (depth >= limits.depth) skipped.depth++;
          else if (children.length + queue.length >= limits.directories) report.stoppedBy = 'directories';
          else children.push(entry.name);
        }
      } finally { handle.closeSync(); }
      if (!sameEntry(dir, localDirectory(path))) throw new Error('Directory changed.');
      report.directories++;
      const found = manifest && projectAt(path, base.dev);
      if (found) {
        const { modules, ...description } = found;
        if (modules?.isDirectory() && modules.dev !== base.dev) {
          skipped.otherVolumes++;
          if (duplicates || options.measure) report.partial = true;
        }
        const row = { id: 'project-' + (report.projects.length + 1), ...description };
        if (options.paths) row.path = relative(root, path) || '.';
        report.projects.push(row);
        if (row.state === 'installed') {
          report.installed++;
          if (duplicates || options.measure) selected.push({ path, dir, modules, row });
        }
      }
      for (const name of children.sort()) queue.push(join(path, name));
    } catch (error) {
      signal?.throwIfAborted();
      if (path === root) throw error;
      unavailable(error, path, 'discovery');
    }
  }
  report.partial ||= Boolean(report.stoppedBy || skipped.unavailable || skipped.depth);
  if (selected.length) {
    const verify = () => {
      verifyRoot();
      for (const { dir, modules, path } of selected) {
        if (!sameEntry(dir, localDirectory(path)) || !sameEntry(modules, localDirectory(join(path, 'node_modules')))) {
          throw new Error('Dependency directory changed.');
        }
      }
    };
    verify();
    const incomplete = index => {
      selected[index].row.review = true;
      report.partial = true;
    };
    const result = await audit(selected.map(item => item.path), {
      linksOnly: !duplicates, allocation: options.allocation, projectSharing: true, linkScope: true, projectCopies: Boolean(options.topCopies),
      lookupStore: options.lookupStore, maxReadBytes: options.maxReadBytes,
      package: options.package, topPackages: options.topPackages, largestPackages: options.largestPackages,
      redact: !options.packageNames, signal, onProgress: progress,
      scanEntry(stat, index) {
        if (inScope(stat)) return true;
        incomplete(index);
        return false;
      },
      scanError(error, index) {
        signal?.throwIfAborted();
        if (!['EACCES', 'EPERM', 'EBUSY'].includes(error.code)) throw error;
        unavailable(error, join(selected[index].path, 'node_modules'), 'dependencies');
        incomplete(index);
      },
    });
    verify();
    if (result.projects.length !== selected.length) throw new Error('Overlapping dependency directories.');
    const { projects, ...totals } = result;
    report.totals = totals;
    for (const [i, p] of projects.entries()) {
      const { row } = selected[i];
      Object.assign(row, { files: p.files, logicalBytes: p.logicalBytes, ...p.sharing });
      if (options.package) {
        row.matchedFolders = p.matchedFolders;
        if (p.matchedFolders) report.matchedProjects++;
      }
    }
  }
  // HTML needs the full coverage counters even when the table is ranked.
  if (options.summary || options.html) summarize(report);
  if (options.summary) report.projects = [];
  if (options.top) rank(report, options.top, 'onlyHereLinks.withinScanBytes');
  if (options.topCopies) rank(report, options.topCopies, 'extraCopyBytes');
  if (options.topStoreCopies) rank(report, options.topStoreCopies, 'onlyHereStoreCopyBytes');
  verifyRoot();
  return report;
}
