import { opendirSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { bytes, linkSummary } from './audit.mjs';
import { audit } from '../audit/index.mjs';
import { isPackageName } from '../package-name.mjs';
import { info, localDirectory, physicalPath, sameEntry } from '../project.mjs';

export const scanUsage = 'n27 scan <directory> [--volume] [--measure | --duplicates] [--package NAME] [--summary | --top N | --top-copies N] [--max-depth N] [--max-projects N] [--max-dirs N] [--paths] [--progress] [--json]';

const bounds = new Map([
  ['--top', ['top', undefined, 100]],
  ['--top-copies', ['topCopies', undefined, 100]],
  ['--max-depth', ['depth', 32, 128]],
  ['--max-projects', ['projects', 500, 5000]],
  ['--max-dirs', ['directories', 100000, 1000000]],
]);
const switches = new Set(['--volume', '--summary', '--measure', '--duplicates', '--paths', '--progress', '--json']);
const ignore = new Set(['node_modules', 'vendor', 'coverage', 'dist', 'build', 'out', 'target',
  'bower_components', 'appdata', '$recycle.bin', 'system volume information']);
const system = new Set(['windows', 'windows.old', 'program files', 'program files (x86)', 'programdata',
  'recovery', 'windowsapps', 'msocache', 'boot', 'proc', 'sys', 'dev', 'run', 'etc', 'var', 'private',
  'system', 'library', 'applications', 'volumes', 'bin', 'sbin', 'lib', 'lib64', 'usr', 'tmp']);
const locks = new Map([['pnpm-lock.yaml', 'pnpm'], ['package-lock.json', 'npm'], ['npm-shrinkwrap.json', 'npm'],
  ['yarn.lock', 'yarn'], ['bun.lock', 'bun'], ['bun.lockb', 'bun']]);

const reserved = path => path.split(sep).some(s => /^(node_modules|\.git|\.n27-migration(?:[-.].*)?)$/i.test(s));

export function parseScanArgs(args) {
  const options = {};
  const limits = {};
  let path;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--package') {
      if (options.package || !isPackageName(args[++i])) throw new Error('Use --package once with an exact package name.');
      options.package = args[i];
    } else if (bounds.has(arg)) {
      const [key, , max] = bounds.get(arg);
      const value = args[++i];
      const target = key === 'top' || key === 'topCopies' ? options : limits;
      if (key in target || !/^(0|[1-9]\d{0,6})$/.test(value) || Number(value) > max ||
          (key !== 'depth' && value === '0')) throw new Error('Invalid or repeated ' + arg + '.');
      target[key] = Number(value);
    } else if (switches.has(arg) && !options[arg.slice(2)]) options[arg.slice(2)] = true;
    else if (!arg.startsWith('-') && path === undefined && arg.trim() && !/[\x00-\x1f]/.test(arg)) path = arg;
    else throw new Error('Usage: ' + scanUsage);
  }
  if (!path || (options.measure && options.duplicates)) throw new Error('Usage: ' + scanUsage);
  if (options.summary && (options.paths || options.top || options.topCopies)) {
    throw new Error('Use --summary without --paths, --top or --top-copies.');
  }
  if (options.package && !options.measure && !options.duplicates) throw new Error('--package requires --measure or --duplicates.');
  if (options.top && !options.measure && !options.duplicates) throw new Error('--top requires --measure or --duplicates.');
  if (options.topCopies && (!options.duplicates || options.top)) {
    throw new Error('--top-copies requires --duplicates and cannot be combined with --top.');
  }
  for (const [key, value] of bounds.values()) if (value !== undefined) limits[key] ??= value;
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
  report.projects = [];
}

// Rank only after auditing the full selection. Removing a project before
// measurement can misclassify links that connect two different projects.
function rank(report, limit, copies) {
  const desc = (a, b) => Number(BigInt(b) - BigInt(a));
  const rows = report.projects.filter(p => copies ? p.extraCopyBytes && p.extraCopyBytes !== '0' :
    p.onlyHereLinks && p.matchedFolders !== 0);
  const score = p => copies ? p.extraCopyBytes : p.onlyHereLinks.withinScanBytes;
  rows.sort((a, b) => desc(score(a), score(b)) || desc(a.uniqueFileBytes, b.uniqueFileBytes));
  report.ranking = {
    by: copies ? 'extraCopyBytes' : 'onlyHereLinks.withinScanBytes', limit, discovered: report.projects.length,
    omitted: report.projects.length - Math.min(rows.length, limit),
    review: report.projects.filter(p => p.review).length,
  };
  if (copies && report.totals) {
    const assigned = rows.reduce((sum, p) => sum + BigInt(p.extraCopyBytes), 0n);
    report.ranking.assignedBytes = String(assigned);
    report.ranking.unassignedBytes = String(BigInt(report.totals.sameVolumeDuplicateBytes) - assigned);
  }
  report.projects = rows.slice(0, limit);
}

// The default pass uses names and metadata only. Do not parse a manifest,
// run project code, enter a dependency tree or follow a directory link.
export async function scanProjects(options, { signal, progress } = {}) {
  const { limits, volume, duplicates } = options;
  const base = localDirectory(options.root);
  // Expand DOS short names before checking excluded ancestors.
  const root = physicalPath(options.root);
  if (reserved(root) || (dirname(root) === root) !== Boolean(volume) ||
      !sameEntry(base, localDirectory(root))) throw new Error('Unexpected scan root.');
  const queue = [root], seen = new Set(), selected = [];
  const skipped = { excluded: 0, links: 0, otherVolumes: 0, unavailable: 0, depth: 0 };
  // Use one physical-device boundary for both the initial inventory and
  // dependency walks. Hard-linked files remain eligible for normal counting.
  function inScope(stat) {
    if (stat.dev !== base.dev) { skipped.otherVolumes++; return false; }
    if (!stat.ino || !stat.isDirectory()) return true;
    if (seen.has(stat.ino)) { skipped.links++; return false; }
    seen.add(stat.ino);
    return true;
  }
  const report = {
    mode: duplicates ? 'duplicates' : options.measure ? 'measure' : 'discover',
    directories: 0, installed: 0, skipped, limits, partial: false, projects: [],
    ...(options.package && { matchedProjects: 0 }),
  };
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
      progress({ phase: 'discovery', directories: report.directories, projects: report.projects.length });
      next = performance.now() + 1000;
      signal?.throwIfAborted();
    }
    const path = queue[i];
    queue[i] = null; // Release visited paths without changing the discovery limit.
    const depth = path === root ? 0 : relative(root, path).split(sep).length;
    try {
      const dir = localDirectory(path);
      if (!inScope(dir)) continue;
      const children = [];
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
          if (name.startsWith('.') || ignore.has(name) || (volume && !depth && system.has(name)) ||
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
      skipped.unavailable++;
    }
  }
  report.partial ||= Boolean(report.stoppedBy || skipped.unavailable || skipped.depth);
  if (selected.length) {
    const verify = () => {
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
      linksOnly: !duplicates, projectSharing: true, linkScope: true, projectCopies: Boolean(options.topCopies),
      package: options.package, redact: true, signal, onProgress: progress,
      scanEntry(stat, index) {
        if (inScope(stat)) return true;
        incomplete(index);
        return false;
      },
      scanError(error, index) {
        signal?.throwIfAborted();
        if (!['EACCES', 'EPERM', 'EBUSY'].includes(error.code)) throw error;
        skipped.unavailable++;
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
  if (options.summary) summarize(report);
  if (options.top || options.topCopies) rank(report, options.top ?? options.topCopies, Boolean(options.topCopies));
  if (!sameEntry(base, localDirectory(root))) throw new Error('Selected folder changed.');
  return report;
}

function format(report) {
  const { projects, totals, skipped, ranking, summary } = report;
  const lines = ['N27 read-only project scan · ' + report.mode,
    (summary?.discovered ?? ranking?.discovered ?? projects.length) + ' projects · ' + report.installed + ' installed · ' + report.directories + ' directories',
    'Skipped: ' + skipped.excluded + ' excluded, ' + skipped.links + ' links, ' + skipped.otherVolumes +
    ' other volumes, ' + skipped.unavailable + ' unavailable, ' + skipped.depth + ' beyond depth'];
  if (report.partial) lines.push('Partial scan. Check skipped entries, access and limits or select a smaller folder.');
  if (summary) {
    lines.push('Missing installs: ' + summary.missing + ' · skipped installs: ' + summary.skippedInstalls +
      ' · flagged for review: ' + summary.review,
      'Lockfiles: ' + Object.entries(summary.lockfiles).map(([name, count]) => name + ' ' + count).join(', '));
  }
  const filtered = report.matchedProjects !== undefined;
  if (filtered) lines.push('Package filter: ' + (totals?.matchedFolders ?? 0) + ' physical folders in ' +
    report.matchedProjects + ' projects. Sizes cover matching files only.');
  const copies = ranking?.by === 'extraCopyBytes';
  if (ranking) lines.push('Showing ' + projects.length + ' installed projects by ' +
    (copies ? 'independent extra copies. ' : 'bytes linked only within one project. ') +
    ranking.omitted + ' rows omitted · ' + ranking.review + ' flagged for review across all projects.');
  for (const row of projects) {
    const label = row.path === undefined ? row.id : row.id + ' ' + JSON.stringify(row.path);
    const size = row.files === undefined ? '' : ' · ' + bytes(row.uniqueFileBytes) + ' by ID, ' + bytes(row.onlyHereBytes) + ' only here';
    const matches = row.matchedFolders === undefined ? '' : ' · matching folders: ' + row.matchedFolders;
    lines.push(label + ' · ' + row.lockfile + ' · ' + row.state + (row.review ? ' · review' : '') + matches + size);
    if (copies) lines.push('  Extra copies: ' + bytes(row.extraCopyBytes));
    if (row.onlyHereLinks) lines.push('  Of those only here, ' + linkSummary(row.onlyHereLinks));
  }
  if (totals) {
    lines.push((filtered ? 'Unique matching file bytes' : 'Unique node_modules file bytes') + ' across projects: ' + bytes(totals.uniqueFileBytes));
    lines.push('Shared across projects: ' + bytes(totals.sharedAcrossProjects.bytes));
    if (totals.sameVolumeDuplicateBytes !== null) lines.push('Separate equal-content bytes: ' + bytes(totals.sameVolumeDuplicateBytes));
    if (copies) lines.push('Assigned across all projects: ' + bytes(ranking.assignedBytes) +
      ' · unassigned: ' + bytes(ranking.unassignedBytes) + '. One baseline per content group.');
    lines.push('Only here is relative to this selection. These byte counts do not predict free space.');
  }
  lines.push('No files changed. Review project requirements and backups before any cleanup.');
  return lines.join('\n');
}

export async function runScan(args) {
  const options = parseScanArgs(args);
  const progress = options.progress ? event => console.error(event.phase === 'discovery'
    ? 'N27 [discovery] directories ' + event.directories + ' · projects ' + event.projects
    : 'N27 [' + event.phase + '] project files ' + event.projectFiles + ' · bytes read for hashing ' + event.contentBytesRead) : undefined;
  let report;
  try { report = await scanProjects(options, { progress }); }
  catch { throw new Error('Scan failed. Check physical folders, access or concurrent changes. Pause installers and retry.'); }
  console.log(options.json ? JSON.stringify(report, null, 2) : format(report));
  if (report.partial) process.exitCode = 2;
}
