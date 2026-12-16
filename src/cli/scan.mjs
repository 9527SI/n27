import { parseBudget } from '../audit/budget.mjs';
import { rethrowReadLimit } from '../audit/progress.mjs';
import { appendAllocation, appendPackageRanks, appendStoreComparison, bytes, linkSummary, storeSizes } from './audit.mjs';
import { isPackageName } from '../package-name.mjs';
import { resolveScan, scanBounds, scanProjects } from '../scan.mjs';

export const scanUsage = 'n27 scan <directory> [--volume] [--exclude FOLDER]... [--measure | --duplicates [--max-read-bytes N] [--lookup-store PATH]] [--package NAME | [--largest-packages N] [--top-packages N] [--package-names]] [--summary | --top N | --top-copies N | --top-store-copies N] [--max-depth N] [--max-projects N] [--max-dirs N] [--paths] [--progress] [--allocation] [--json | --html]';

const switches = new Set(['--allocation', '--volume', '--summary', '--measure', '--duplicates', '--paths', '--progress', '--json', '--html']);

export function parseScanArgs(args) {
  const options = {};
  const limits = {};
  let path;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--max-read-bytes') {
      if (options.maxReadBytes !== undefined) throw new Error('Pass --max-read-bytes only once.');
      options.maxReadBytes = parseBudget(args[++i]);
    } else if (arg === '--exclude') {
      (options.exclude ??= []).push(args[++i]);
    } else if (arg === '--lookup-store' && options.lookupStore === undefined) {
      const value = args[++i];
      if (!value || value.startsWith('-')) throw new Error('Pass one directory to --lookup-store.');
      options.lookupStore = value;
    } else if (arg === '--package') {
      if (options.package || !isPackageName(args[++i])) throw new Error('Use --package once with an exact package name.');
      options.package = args[i];
    } else if (arg === '--package-names' && !options.packageNames) {
      options.packageNames = true;
    } else if (scanBounds.has(arg)) {
      const [key, fallback, max] = scanBounds.get(arg);
      const value = args[++i];
      const target = fallback === undefined ? options : limits;
      if (key in target || !/^(0|[1-9]\d{0,6})$/.test(value) || Number(value) > max ||
          (key !== 'depth' && value === '0')) throw new Error('Invalid or repeated ' + arg + '.');
      target[key] = Number(value);
    } else if (switches.has(arg) && !options[arg.slice(2)]) options[arg.slice(2)] = true;
    else if (!arg.startsWith('-') && path === undefined && arg.trim() && !/[\x00-\x1f]/.test(arg)) path = arg;
    else throw new Error('Usage: ' + scanUsage);
  }
  if (!path || (options.measure && options.duplicates)) throw new Error('Usage: ' + scanUsage);
  if (options.html && (options.json || options.paths || options.packageNames)) {
    throw new Error('Use --html without --json, --paths or --package-names.');
  }
  return resolveScan(path, options, limits);
}

function format(report) {
  const { projects, totals, skipped, ranking, summary } = report;
  const lines = ['N27 read-only project scan · ' + report.mode,
    (summary?.discovered ?? ranking?.discovered ?? projects.length) + ' projects · ' + report.installed + ' installed · ' + report.directories + ' directories',
    'Skipped: ' + skipped.excluded + ' excluded, ' + skipped.links + ' links, ' + skipped.otherVolumes +
    ' other volumes, ' + skipped.unavailable + ' unavailable, ' + skipped.depth + ' beyond depth'];
  if (report.partial) lines.push('Partial scan. Check skipped entries, access and limits or select a smaller folder.');
  for (const issue of report.unavailablePaths ?? []) {
    lines.push('  ' + issue.phase + ' ' + issue.code + ' ' + JSON.stringify(issue.path));
  }
  if (report.unavailablePaths && skipped.unavailable > report.unavailablePaths.length) {
    lines.push('Additional unavailable paths omitted: ' + (skipped.unavailable - report.unavailablePaths.length));
  }
  if (summary) {
    lines.push('Missing installs: ' + summary.missing + ' · skipped installs: ' + summary.skippedInstalls +
      ' · flagged for review: ' + summary.review,
      'Lockfiles: ' + Object.entries(summary.lockfiles).map(([name, count]) => name + ' ' + count).join(', '));
  }
  const filtered = report.matchedProjects !== undefined;
  if (filtered) lines.push('Package filter: ' + (totals?.matchedFolders ?? 0) + ' physical folders in ' +
    report.matchedProjects + ' projects. Sizes cover matching files only.');
  const copies = ranking?.by === 'extraCopyBytes';
  const storeCopies = ranking?.by === 'onlyHereStoreCopyBytes';
  if (ranking) lines.push('Showing ' + projects.length + ' installed projects by ' +
    (copies ? 'independent extra copies. ' : storeCopies ? 'separate copies matching the store. ' :
      'bytes linked only within one project. ') +
    ranking.omitted + ' rows omitted · ' + ranking.review + ' flagged for review across all projects.');
  for (const row of projects) {
    const label = row.path === undefined ? row.id : row.id + ' ' + JSON.stringify(row.path);
    const size = row.files === undefined ? '' : ' · ' + bytes(row.uniqueFileBytes) + ' by ID, ' + bytes(row.onlyHereBytes) + ' only here';
    const matches = row.matchedFolders === undefined ? '' : ' · matching folders: ' + row.matchedFolders;
    lines.push(label + ' · ' + row.lockfile + ' · ' + row.state + (row.review ? ' · review' : '') + matches + size);
    if (row.onlyHereStoreSharedBytes !== undefined) {
      lines.push('  Only here' + storeSizes(row.onlyHereStoreSharedBytes, row.onlyHereStoreCopyBytes));
    }
    if (copies) lines.push('  Extra copies: ' + bytes(row.extraCopyBytes));
    if (row.onlyHereLinks) lines.push('  Of those only here, ' + linkSummary(row.onlyHereLinks));
  }
  if (totals) {
    lines.push((filtered ? 'Unique matching file bytes' : 'Unique node_modules file bytes') + ' across projects: ' + bytes(totals.uniqueFileBytes));
    appendAllocation(lines, totals);
    lines.push('Shared across projects: ' + bytes(totals.sharedAcrossProjects.bytes));
    if (totals.sameVolumeDuplicateBytes !== null) lines.push('Separate equal-content bytes: ' + bytes(totals.sameVolumeDuplicateBytes));
    if (copies) lines.push('Assigned across all projects: ' + bytes(ranking.assignedBytes) +
      ' · unassigned: ' + bytes(ranking.unassignedBytes) + '. One baseline per content group.');
    if (totals.storeLookup) {
      appendStoreComparison(lines, totals);
      const group = totals.sharedAcrossProjects;
      lines.push('  Shared across projects' + storeSizes(group.storeSharedBytes, group.storeCopyBytes));
      if (storeCopies) lines.push('  Store copies in just one project: ' + bytes(ranking.assignedBytes) +
        ' · across multiple projects: ' + bytes(ranking.unassignedBytes));
    }
    appendPackageRanks(lines, totals);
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
  catch (error) {
    rethrowReadLimit(error);
    const store = options.lookupStore ? ' Use an existing pnpm 10 store on the same volume.' : '';
    const excluded = options.exclude ? ' Check for distinct, existing --exclude folders under the scan root.' : '';
    throw new Error('Scan failed.' + store + excluded + ' Check physical folders and access. Pause installers and retry.');
  }
  if (options.html) {
    const { scanHtml } = await import('../audit/scan-html.mjs');
    console.log(scanHtml(report, process.env.N27_LANG));
  } else console.log(options.json ? JSON.stringify(report, null, 2) : format(report));
  if (report.partial) process.exitCode = 2;
}
