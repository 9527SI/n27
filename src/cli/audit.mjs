import { rethrowReadLimit } from '../audit/progress.mjs';
import { audit } from '../audit/index.mjs';
import { budgetFlags, checkBudgets, checkFolders, parseBudget, validateFolderRule } from '../audit/budget.mjs';
import { childProjects } from './children.mjs';
import { isPackageName } from '../package-name.mjs';
import { usage } from './inspect-topics.mjs';

export const auditUsage = usage.audit;

export function parseAuditArgs(args) {
  const paths = [];
  const ranks = { '--top': 0, '--top-packages': 0, '--largest-packages': 0 };
  const limits = {};
  let allocation = false;
  let packageName, includeStore, lookupStore, expectFolder, compareStore = false;
  let json = false, html = false, progress = false, linksOnly = false, linkScope = false, projectSharing = false, redact = false, children = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--json') json = true;
    else if (arg === '--html') html = true;
    else if (arg === '--children') children = true;
    else if (arg === '--redact') redact = true;
    else if (arg === '--links-only') linksOnly = true;
    else if (arg === '--allocation' && !allocation) allocation = true;
    else if (arg === '--progress') {
      if (progress) throw new Error('Pass --progress only once.');
      progress = true;
    }
    else if (arg === '--link-scope') {
      if (linkScope) throw new Error('Pass --link-scope only once.');
      linkScope = true;
    }
    else if (arg === '--project-sharing') {
      if (projectSharing) throw new Error('Pass --project-sharing only once.');
      projectSharing = true;
    }
    else if (arg === '--compare-store') {
      if (compareStore) throw new Error('Pass --compare-store only once.');
      compareStore = true;
    }
    else if (arg === '--include-store' || arg === '--lookup-store') {
      const path = args[++i];
      const prior = arg === '--lookup-store' ? lookupStore : includeStore;
      if (prior !== undefined || !path?.trim() || path.startsWith('-') || path.includes('\0')) {
        throw new Error('Pass one explicit directory path to ' + arg + '.');
      }
      if (arg === '--lookup-store') lookupStore = path;
      else includeStore = path;
    }
    else if (arg === '--expect-folder') {
      if (expectFolder !== undefined) throw new Error('Pass --expect-folder only once.');
      expectFolder = args[++i] ?? '';
    }
    else if (arg === '--package') {
      if (packageName || !isPackageName(args[i + 1])) throw new Error('Pass one exact package name to --package.');
      packageName = args[++i];
    }
    else if (arg === '--max-read-bytes') {
      if (limits.maxReadBytes !== undefined) throw new Error('Pass --max-read-bytes only once.');
      limits.maxReadBytes = parseBudget(args[++i]);
    }
    else if (Object.hasOwn(budgetFlags, arg)) {
      const name = budgetFlags[arg];
      if (limits[name] !== undefined) throw new Error('Pass ' + arg + ' only once.');
      limits[name] = parseBudget(args[++i]);
    }
    else if (Object.hasOwn(ranks, arg)) {
      if (ranks[arg] || !/^(?:[1-9][0-9]?|100)$/.test(args[i + 1] ?? '')) {
        throw new Error('Pass one integer from 1 to 100 to ' + arg + '.');
      }
      ranks[arg] = Number(args[++i]);
    } else if (arg === '--') {
      paths.push(...args.slice(i + 1));
      break;
    } else if (arg.startsWith('-')) throw new Error('Usage: ' + auditUsage);
    else paths.push(arg);
  }
  const { '--top': top, '--top-packages': topPackages, '--largest-packages': largestPackages } = ranks;
  const { limit, combinedLimit, storeCopyLimit, packageLimit, packageDuplicateLimit } = limits;
  if (packageName && (packageLimit !== undefined || packageDuplicateLimit !== undefined)) {
    throw new Error('For --package, use --max-unique-file-bytes or --max-duplicate-bytes.');
  }
  if (linksOnly && limits.maxReadBytes !== undefined) throw new Error('Use --max-read-bytes without --links-only.');
  if (linksOnly && packageDuplicateLimit !== undefined) {
    throw new Error('--max-package-duplicate-bytes requires a full audit. Omit --links-only.');
  }
  validateFolderRule(expectFolder, packageName);
  if (lookupStore && (includeStore || compareStore || linksOnly)) {
    throw new Error('Use --lookup-store PATH without --include-store, --compare-store or --links-only.');
  }
  if (compareStore && (!includeStore || linksOnly)) {
    throw new Error('--compare-store requires --include-store PATH and a full audit. Omit --links-only.');
  }
  if (storeCopyLimit !== undefined && !compareStore && !lookupStore) {
    throw new Error('--max-store-copy-bytes requires --compare-store or --lookup-store.');
  }
  if (combinedLimit !== undefined && !includeStore) throw new Error('--max-combined-bytes requires --include-store PATH.');
  if (html && json) throw new Error('Choose one output format, --html or --json.');
  if (linksOnly && top) throw new Error('--top requires a full audit. Omit --links-only.');
  if (linksOnly && topPackages) throw new Error('--top-packages requires a full audit. Omit --links-only.');
  if (packageName && topPackages) throw new Error('Choose --package or --top-packages.');
  if (packageName && largestPackages) throw new Error('Choose --package or --largest-packages.');
  if (linksOnly && limit !== undefined) throw new Error('--max-duplicate-bytes requires a full audit. Omit --links-only.');
  if (children && !paths.length) throw new Error('--children requires an explicit parent directory.');
  return { paths: paths.length ? paths : [process.cwd()], children, json, html, progress, allocation, linksOnly, linkScope, projectSharing,
    redact: redact || html, top, topPackages: topPackages || Number(packageDuplicateLimit !== undefined),
    largestPackages: largestPackages || Number(packageLimit !== undefined), ...limits,
    includeStore, ...(lookupStore && { lookupStore }), compareStore, expectFolder, package: packageName };
}

export function bytes(value) {
  let n = BigInt(value);
  if (n < 1024n) return n + ' B';
  const units = ['KiB', 'MiB', 'GiB', 'TiB', 'PiB'];
  let i = 0;
  n = n * 10n / 1024n;
  while (n >= 10240n && i < units.length - 1) {
    i++;
    n /= 1024n;
  }
  return value + ' B (' + n / 10n + '.' + n % 10n + ' ' + units[i] + ')';
}

const label = s => s.replace(/[\u0000-\u001f\u007f-\u009f]/g, '\ufffd');

export const storeSizes = (shared, copies) => shared === undefined ? '' :
  '  also in store: ' + bytes(shared) + (copies === undefined ? '' : '  separate store copies: ' + bytes(copies));

export function linkSummary({ withinScanBytes, alsoOutsideBytes, unknownBytes }, allocated) {
  const blocks = allocated === undefined ? '' : ' (allocated: ' + (allocated === null ? 'unavailable' : bytes(allocated)) + ')';
  return 'all links here: ' + bytes(withinScanBytes) + blocks + '  linked outside: ' + bytes(alsoOutsideBytes) +
    '  unknown: ' + bytes(unknownBytes);
}

export function appendStoreComparison(lines, report) {
  if (report.storeLookup) {
    const { addresses, files, sharedFiles, sharedBytes, separateCopies } = report.storeLookup;
    lines.push('', 'Targeted pnpm 10 lookup (no store total)');
    lines.push('  Content addresses: ' + addresses + '  store files found: ' + files);
    lines.push('  Shared file IDs: ' + sharedFiles + ' files  ' + bytes(sharedBytes));
    lines.push('  Separate project copies matching the store: ' + separateCopies.files + ' files  ' + bytes(separateCopies.bytes));
    lines.push('  Selected nonempty files on the same volume only. Matches may overlap project duplicates.');
  }
  const counts = report.copyBreakdown;
  if (counts === null) lines.push('  No combined figure because some file IDs are unavailable.');
  else if (counts) {
    lines.push('', 'Extra copies counted once · ' + bytes(counts.totalBytes),
      '  Project duplicates only · ' + bytes(counts.projectDuplicatesOnlyBytes),
      '  Store matches only · ' + bytes(counts.storeMatchesOnlyBytes),
      '  Overlap · ' + bytes(counts.overlapBytes));
  }
}

export function appendPackageRanks(lines, report) {
  if (report.largestPackages) {
    lines.push('', 'Largest packages by unique file ID');
    for (const [index, row] of report.largestPackages.entries()) {
      lines.push('  ' + (row.name ? label(row.name) : '#' + (index + 1)) + '  ' + bytes(row.uniqueFileBytes) +
        '  files: ' + row.files + storeSizes(row.storeSharedBytes, row.storeCopyBytes));
    }
    lines.push('  Other packages: ' + bytes(report.otherPackageUniqueFileBytes) +
      storeSizes(report.otherPackageStoreSharedBytes, report.otherPackageStoreCopyBytes));
    lines.push('  Mixed or unknown names: ' + bytes(report.unattributedUniqueFileBytes) +
      storeSizes(report.unattributedStoreSharedBytes, report.unattributedStoreCopyBytes));
  }
  if (report.topPackages) {
    lines.push('', 'Duplicate bytes by package (groups with one unambiguous name)');
    for (const [index, row] of report.topPackages.entries()) {
      lines.push('  ' + (row.name ? label(row.name) : '#' + (index + 1)) + '  ' + bytes(row.duplicateBytes) +
        '  extra files: ' + row.extraFiles + '  groups: ' + row.duplicateGroups);
    }
    lines.push('  Other packages: ' + bytes(report.otherPackageDuplicateBytes));
    lines.push('  Mixed or unknown names: ' + bytes(report.unattributedDuplicateBytes));
  }
}

export function appendAllocation(lines, { allocation }) {
  if (allocation !== undefined) lines.push(allocation === null ? 'Project file allocation unavailable.' :
    'Allocated in project files: ' + bytes(allocation.bytes) + ' across ' + allocation.uniqueFiles + ' unique file IDs.');
}

export function printAudit(report) {
  const lines = report.projects.map((p, i) => 'project-' + (i + 1) +
    (p.root === 'project-' + (i + 1) ? '' : '  ' + label(p.root)) +
    (p.matchedFolders === undefined ? '' : '  matching folders: ' + p.matchedFolders) +
    '  ' + p.files + ' files  ' + bytes(p.logicalBytes));
  if (report.matchedFolders !== undefined) lines.push('Matching physical package folders: ' + report.matchedFolders);
  lines.push('Logical: ' + bytes(report.logicalBytes) + ' | unique file IDs: ' + bytes(report.uniqueFileBytes));
  appendAllocation(lines, report);
  lines.push('Already hard-linked within the scan: ' + bytes(report.hardlinkReuseBytes));
  if (report.sameVolumeDuplicateBytes === null) lines.push('Content comparison skipped (--links-only).');
  else lines.push('Identical content in separate files on the same volume: ' + bytes(report.sameVolumeDuplicateBytes));
  if (report.sharedAcrossProjects) {
    const { files, bytes: total } = report.sharedAcrossProjects;
    lines.push('', 'Shared across selected projects: ' + files + ' files  ' + bytes(total));
    for (const [i, p] of report.projects.entries()) {
      const { uniqueFileBytes, sharedBytes, onlyHereBytes } = p.sharing;
      lines.push('  project-' + (i + 1) + '  by file ID: ' + bytes(uniqueFileBytes) +
        '  also in other projects: ' + bytes(sharedBytes) + '  only here: ' + bytes(onlyHereBytes));
      if (p.sharing.onlyHereLinks) lines.push('    Of those only here, ' +
        linkSummary(p.sharing.onlyHereLinks, p.sharing.withinProjectAllocatedBytes));
    }
    lines.push('  Only the selected projects are compared. Links elsewhere may still exist.');
  }
  if (report.linkScope) {
    const { withinScan, alsoOutside, unknown } = report.linkScope;
    lines.push('', 'Hard-link scope by unique file ID');
    for (const [title, row] of [['All names in this scan', withinScan],
      ['Also linked outside the scan', alsoOutside], ['Unknown', unknown]]) {
      lines.push('  ' + title + ': ' + row.files + ' files  ' + bytes(row.bytes));
    }
    lines.push('  This breakdown uses link counts from the project selection only.');
  }
  if (report.store) {
    const store = report.store;
    lines.push('', 'Selected pnpm 10 store (files, index and projects)');
    lines.push('  ' + store.files + ' paths  ' + bytes(store.logicalBytes) + ' logical');
    lines.push('  Store by unique file ID: ' + bytes(store.uniqueFileBytes));
    lines.push('  Also in selected projects: ' + store.sharedFiles + ' files  ' + bytes(store.sharedBytes));
    lines.push('  Projects and store combined by unique file ID: ' + bytes(store.combinedUniqueFileBytes));
    const a = store.allocation;
    if (a === null) lines.push('  Store and combined allocation unavailable.');
    else if (a) {
      lines.push('  Allocated in store files: ' + bytes(a.bytes) + ' across ' + a.uniqueFiles + ' unique file IDs.');
      lines.push('  Allocation shared with projects: ' + bytes(a.sharedBytes));
      lines.push('  Combined allocation for projects and store (shared IDs counted once): ' + bytes(a.combinedBytes));
    }
    if (store.separateCopies) {
      const { files, bytes: size } = store.separateCopies;
      lines.push('  Separate project copies matching the store: ' + files + ' files  ' + bytes(size));
      lines.push('  These same-volume copies can overlap with project duplicates. Do not add the two totals.');
    }
    lines.push('  The combined total includes the entire selected store, even packages outside the project filter.');
  }
  appendStoreComparison(lines, report);
  const common = report.sharedAcrossProjects;
  if (common?.storeSharedBytes !== undefined) {
    lines.push('', 'Store matches by project (each file ID counts in one row)');
    for (const [i, { sharing: s }] of report.projects.entries()) {
      lines.push('  project-' + (i + 1) + ' only: ' + bytes(s.onlyHereBytes) +
        storeSizes(s.onlyHereStoreSharedBytes, s.onlyHereStoreCopyBytes));
    }
    lines.push('  Shared across projects: ' + bytes(common.bytes) + storeSizes(common.storeSharedBytes, common.storeCopyBytes));
  }
  appendPackageRanks(lines, report);
  if (report.topDuplicates?.length) {
    lines.push('', 'Largest duplicate groups (one example per group)');
    for (const group of report.topDuplicates) {
      lines.push('  ' + bytes(group.duplicateBytes) + ' extra across ' + group.copies + ' separate files' +
        (group.example ? '  ' + label(group.example) : ''));
    }
  }
  lines.push('Read-only. Project totals exclude the store. File sizes do not measure reclaimable space or copy-on-write sharing.');
  return lines.join('\n');
}

function printProgress({ phase, projectFiles, storeFiles, contentBytesRead }) {
  console.error('N27 [' + phase + '] project files ' + projectFiles +
    ' · store files ' + storeFiles + ' · bytes read for hashing ' + contentBytesRead);
}

export async function runAudit(args) {
  const options = parseAuditArgs(args);
  let result;
  try {
    const roots = options.children ? childProjects(options.paths, { installed: true }) : options.paths;
    result = await audit(roots, { ...options, onProgress: options.progress ? printProgress : undefined });
  }
  catch (err) {
    if (!options.redact) throw err;
    rethrowReadLimit(err);
    throw new Error('Audit failed. Check paths, access and concurrent changes. Omit --redact and --html locally for details.');
  }
  if (options.html) {
    const { auditHtml } = await import('../audit/html.mjs');
    console.log(auditHtml(result, { language: process.env.N27_LANG, ...options }));
  } else console.log(options.json ? JSON.stringify(result, null, 2) : printAudit(result));
  const budgets = checkBudgets(result, options);
  if (budgets.duplicate) {
    console.error('Duplicate byte budget exceeded (' + result.sameVolumeDuplicateBytes + ' > ' + options.limit + ').');
  }
  if (budgets.unique) {
    console.error('Unique file byte budget exceeded (' + result.uniqueFileBytes + ' > ' + options.uniqueLimit + ').');
  }
  if (budgets.packageSize?.over) {
    console.error('Per-package file budget exceeded (' + budgets.packageSize.bytes + ' > ' + options.packageLimit + ').');
  }
  if (budgets.packageDuplicates?.over) {
    console.error('Per-package duplicate budget exceeded (' + budgets.packageDuplicates.bytes +
      ' > ' + options.packageDuplicateLimit + ').');
  }
  if (budgets.combined) {
    console.error('Combined project and store budget exceeded (' + result.store.combinedUniqueFileBytes +
      ' > ' + options.combinedLimit + ').');
  }
  if (budgets.storeCopies) {
    console.error('Separate store copy budget exceeded (' + (result.store ?? result.storeLookup).separateCopies.bytes +
      ' > ' + options.storeCopyLimit + ').');
  }
  const folders = checkFolders(result, options.expectFolder);
  if (folders?.count) {
    console.error('Expected package folder ' + options.expectFolder + '. Failed in ' + folders.count +
      ' of ' + result.projects.length + ' projects (' + folders.examples + ').');
  }
  if (budgets.over || folders?.count) process.exitCode = 2;
}
