import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { realpath } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { releaseFiles } from './release-files.mjs';
import { listInstalled } from '../src/engine/pnpm.mjs';
import { isolatedEnvironment } from '../src/engine/isolated-environment.mjs';
import { createScratch } from '../src/scratch.mjs';

const cli = fileURLToPath(new URL('../bin/n27.mjs', import.meta.url));
const npm = process.env.npm_execpath;
if (!npm) throw new Error('Run this integration check with npm run test:typescript.');
const { path: work, cleanup } = createScratch('n27-typescript-');
const original = join(work, 'original');
const second = join(work, 'offline copy');
const fixture = {
  name: 'n27-typescript-example',
  version: '1.0.0',
  private: true,
  devDependencies: { typescript: '5.9.3' },
};
const compiler = join('node_modules', 'typescript', 'bin', 'tsc');

let env;
function run(cwd, args, checkProgress) {
  const result = spawnSync(process.execPath, args, {
    cwd, windowsHide: true, encoding: 'utf8', timeout: 120000,
    env,
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stdout + result.stderr);
  if (checkProgress) {
    const summary = result.stderr.match(/\[complete\].*bytes read for hashing (\d+)/);
    assert(summary, 'Expected a final hash byte count.');
    checkProgress(BigInt(summary[1]));
  }
  return result.stdout.trim();
}

function compile(cwd, output = 'build') {
  assert.equal(run(cwd, [compiler, '--version']), 'Version ' + fixture.devDependencies.typescript);
  run(cwd, [compiler, '--strict', '--target', 'es2022', '--module', 'commonjs', '--outDir', output, 'index.ts']);
  assert.equal(run(cwd, [join(output, 'index.js')]), '42');
  return readFileSync(join(cwd, output, 'index.js'));
}

// The compiler command, package list and project-local entry must all
// resolve to the same installation. Keep assertion details path-free.
async function checkCompilerPath(root) {
  const canonical = await realpath(root);
  const [tree] = listInstalled(canonical, env);
  const listed = tree.devDependencies?.typescript?.path;
  assert.equal(typeof listed, 'string', 'Expected a listed TypeScript development dependency.');
  const modules = join(canonical, 'node_modules');
  const runtime = await realpath(join(modules, 'typescript'));
  const resolved = await realpath(listed);
  const inside = relative(join(modules, '.pnpm'), resolved);
  assert(inside && inside !== '..' && !inside.startsWith('..' + sep) && !isAbsolute(inside),
    'Resolved compiler directory left the project virtual store.');
  assert(!relative(runtime, resolved), 'Runtime and dependency list resolve to different directories.');
}

try {
  env = { ...isolatedEnvironment(work, { online: true }), N27_STORE_DIR: join(work, 'pnpm-store') };
  mkdirSync(original);
  mkdirSync(second);
  writeFileSync(join(original, 'package.json'), JSON.stringify(fixture, null, 2) + '\n');
  writeFileSync(join(original, 'index.ts'), 'function twice(n: number): number { return n * 2; }\nconsole.log(twice(21));\n');
  run(original, [npm, 'install', '--no-fund', '--no-audit', '--ignore-scripts']);
  const before = compile(original, 'baseline');
  const auditTypeScript = (...roots) => JSON.parse(run(original, [
    cli, 'audit', '--package', 'typescript', '--redact', '--json', ...roots,
  ]));
  const fromNpm = auditTypeScript(original);
  const tree = (...paths) => JSON.parse(run(original, [
    cli, 'audit', '--links-only', '--json', '--redact', ...paths,
  ]));
  const initialTree = tree(original);
  assert.equal(fromNpm.matchedFolders, 1);
  assert(BigInt(fromNpm.logicalBytes) > 0n);
  const npmLock = readFileSync(join(original, 'package-lock.json'));
  const preflight = JSON.parse(run(original, [cli, 'doctor', '--json', '--redact']));
  assert.equal(preflight.projects[0].migration, true);
  const migrationOutput = run(original, [cli, 'install', '--migrate', '--import-method', 'hardlink', '--report-reuse']);
  assert(migrationOutput.includes('Linked to the store: ' + fromNpm.logicalBytes + ' B'));
  assert.match(migrationOutput, /Separate files matching the store: 0 B/);
  assert.deepEqual(readFileSync(join(original, 'package-lock.json')), npmLock);
  const backups = readdirSync(original).filter(name => name.startsWith('.n27-migration-'));
  assert.equal(backups.length, 1);
  const backup = join(original, backups[0]);
  assert.deepEqual(readFileSync(join(backup, 'npm-lock.original')), npmLock);
  const saved = JSON.parse(run(original, [cli, 'backups', '--compare', '--json', '--redact']));
  assert.equal(saved.needsAttention, false);
  assert.equal(saved.backups[0].integrity, 'verified');
  assert.equal(saved.backups[0].lockfile, 'package-lock.json');
  assert(BigInt(saved.originals.logicalBytes) >= BigInt(fromNpm.logicalBytes));
  const activeTree = tree(original), combinedTrees = tree(original, backup);
  for (const field of ['logicalBytes', 'uniqueFileBytes', 'hardlinkReuseBytes']) {
    assert.equal(saved.originals[field], initialTree[field]);
    assert.equal(saved.comparison.active[field], activeTree[field]);
  }
  assert.equal(saved.comparison.active.files, activeTree.projects[0].files);
  assert.equal(saved.comparison.sharedBytes, '0');
  assert.equal(saved.comparison.onlyBackupBytes, initialTree.uniqueFileBytes);
  assert.equal(saved.comparison.onlyActiveBytes, activeTree.uniqueFileBytes);
  assert.equal(saved.comparison.combinedUniqueFileBytes, combinedTrees.uniqueFileBytes);
  console.log('Migration file ID bytes (active, shared, backup, combined): ' + [
    saved.comparison.onlyActiveBytes, saved.comparison.sharedBytes,
    saved.comparison.onlyBackupBytes, saved.comparison.combinedUniqueFileBytes,
  ].join(', '));
  assert.equal(run(backup, [compiler, '--version']), 'Version ' + fixture.devDependencies.typescript);
  const packed = JSON.parse(run(original, [npm, 'pack', '--ignore-scripts', '--offline', '--dry-run', '--json']));
  assert(!packed[0].files.some(f => f.path.startsWith(backups[0] + '/')), 'npm would pack migration backups');
  assert.deepEqual(compile(original), before);
  for (const file of ['index.ts', 'package.json', 'pnpm-lock.yaml']) {
    copyFileSync(join(original, file), join(second, file));
  }
  run(second, [cli, 'install', '--offline', '--frozen-lockfile', '--import-method', 'hardlink']);
  assert.deepEqual(compile(second), before);
  // Resolve the same declaration entry a package consumer would get.
  const consumer = join(work, 'typed consumer');
  const installed = join(consumer, 'node_modules', '@9527si', 'n27');
  mkdirSync(join(installed, 'src'), { recursive: true });
  for (const file of ['package.json', 'src/index.d.mts']) {
    copyFileSync(join(dirname(cli), '..', file), join(installed, file));
  }
  writeFileSync(join(consumer, 'example.mts'), [
    "import { audit, doctor, type AuditReport, type DoctorReport, type DirectCheck, type LinkScope, type ProjectSharing, type AuditProgress } from '@9527si/n27'",
    "import { backups, type BackupReport, type BackupComparisonIssue } from '@9527si/n27'",
    "import { scan, type ScanOptions, type ScanReport, type ScanProgress } from '@9527si/n27'",
    "const observe = async (p: ScanProgress) => { if (p.phase === 'discovery') console.log(p.directories); else BigInt(p.contentBytesRead) }",
    "const query: ScanOptions = { mode: 'measure', package: 'typescript', summary: true, maxDirs: 1000, onProgress: observe }",
    "const overview: ScanReport = await scan('..', query)",
    "const knownLocks: number = overview.summary?.lockfiles.npm ?? 0",
    "const sharedFiles: number = overview.totals?.sharedAcrossProjects.files ?? 0",
    "const ranked = await scan('..', { mode: 'duplicates', topCopies: 3, paths: true, signal: AbortSignal.timeout(1000) })",
    "await scan('..', { exclude: ['archive', 'team/drafts'] as const, summary: true })",
    "// @ts-expect-error exclusions must be an array of relative paths",
    "await scan('..', { exclude: 'archive' })",
    "const sizes = await scan('..', { mode: 'measure', summary: true, largestPackages: 3 })",
    "const names = await scan('..', { mode: 'duplicates', topPackages: 3, topCopies: 2, packageNames: true })",
    "const owner: string | undefined = names.totals?.topPackages?.[0]?.name",
    "const largest: bigint = BigInt(sizes.totals?.largestPackages?.[0]?.uniqueFileBytes ?? 0)",
    "const found = await scan('..', { mode: 'duplicates', lookupStore: '../store', topStoreCopies: 3, paths: true })",
    "const overlap: bigint = BigInt(found.totals?.copyBreakdown?.overlapBytes ?? 0)",
    "const storeFiles: number = found.totals?.storeLookup?.addresses ?? 0",
    "const storeMatch: bigint = BigInt(found.projects[0]?.onlyHereStoreCopyBytes ?? 0)",
    "const storeAliases: bigint = BigInt(found.totals?.sharedAcrossProjects.storeSharedBytes ?? 0)",
    "// @ts-expect-error compare store files only with permission to read content",
    "await scan('..', { mode: 'measure', lookupStore: '../store' })",
    "// @ts-expect-error an explicit store is required to rank verified store matches",
    "await scan('..', { mode: 'duplicates', topStoreCopies: 1 })",
    "// @ts-expect-error store rankings require project rows",
    "await scan('..', { mode: 'duplicates', lookupStore: '../store', topStoreCopies: 2, summary: true })",
    "// @ts-expect-error use only one project ranking",
    "await scan('..', { mode: 'duplicates', lookupStore: '../store', topStoreCopies: 1, topCopies: 1 })",
    "// @ts-expect-error package rankings do not accept a single package filter",
    "await scan('..', { mode: 'duplicates', topPackages: 3, package: 'typescript' })",
    "// @ts-expect-error metadata does not establish duplicate contents",
    "await scan('..', { mode: 'measure', topPackages: 3 })",
    "const extraBytes: bigint = BigInt(ranked.projects[0]?.extraCopyBytes ?? 0)",
    "const linked: bigint = BigInt(ranked.projects[0]?.onlyHereLinks?.alsoOutsideBytes ?? 0)",
    "const missingBytes: bigint = BigInt(ranked.ranking?.unassignedBytes ?? 0)",
    "// @ts-expect-error scan needs one explicit directory",
    "await scan(['..'])",
    "// @ts-expect-error discovery cannot filter package contents",
    "await scan('..', { package: 'typescript' })",
    "// @ts-expect-error independent copies require explicit content comparison",
    "await scan('..', { mode: 'measure', topCopies: 1 })",
    "// @ts-expect-error no project paths in summary mode",
    "await scan('..', { summary: true, paths: true })",
    "// @ts-expect-error progress never includes a private path",
    "await scan('..', { onProgress(p) { console.log(p.path) } })",
    "const saved: BackupReport = await backups('../original', { compare: true, signal: AbortSignal.timeout(2000) })",
    "const backupBytes: bigint = BigInt(saved.comparison?.onlyBackupBytes ?? 0)",
    "const issue: BackupComparisonIssue | undefined = saved.comparisonIssue",
    "// @ts-expect-error require one explicit path",
    "backups(['../original'])",
    "const roots = ['../original', '../offline copy'] as const",
    "const status: DoctorReport = doctor(roots, { redact: true, production: true })",
    "const mode: true | undefined = status.production",
    "const verifiedDirect: DirectCheck | undefined = doctor(roots, { installed: true }).projects[0].direct",
    "const problem: string | undefined = verifiedDirect?.problems[0]?.reason",
    "const reduced: true | undefined = doctor(roots, { production: true, omitOptional: true }).omitOptional",
    "const result: AuditReport = await audit(roots, { package: 'typescript', top: 5, signal: new AbortController().signal })",
    "const folders: number | undefined = result.matchedFolders",
    "const show = async (event: AuditProgress) => { const read: bigint = BigInt(event.contentBytesRead) }",
    "await audit(roots, { onProgress: show, maxReadBytes: 1048576n })",
    "await scan('..', { mode: 'duplicates', maxReadBytes: 1234 })",
    "// @ts-expect-error read limits require a content comparison",
    "await scan('..', { mode: 'measure', maxReadBytes: 0 })",
    "// @ts-expect-error the API requires a number or bigint",
    "await audit(roots, { maxReadBytes: '1048576' })",
    "// @ts-expect-error progress snapshots never contain paths",
    "await audit(roots, { onProgress(event) { console.log(event.path) } })",
    "const scope: LinkScope | undefined = (await audit(roots, { linksOnly: true, linkScope: true })).linkScope",
    "const external: bigint = BigInt(scope?.alsoOutside.bytes ?? 0)",
    "const full = await audit(roots, { linksOnly: true, includeStore: '../pnpm-store', largestPackages: 5, projectSharing: true, allocation: true, linkScope: true })",
    "const project: ProjectSharing | undefined = full.projects[0]?.sharing",
    "const across: bigint = BigInt(full.sharedAcrossProjects?.bytes ?? 0)",
    "const here: bigint = BigInt(project?.onlyHereBytes ?? 0)",
    "const confined: bigint = BigInt(project?.onlyHereLinks?.withinScanBytes ?? 0)",
    "const localBlocks: string | null | undefined = project?.withinProjectAllocatedBytes",
    "const measuredFolder = await scan('..', { mode: 'measure', allocation: true })",
    "const folderBlocks: typeof localBlocks = measuredFolder.projects[0]?.withinProjectAllocatedBytes",
    "const bytes: bigint = BigInt(full.largestPackages?.[0]?.uniqueFileBytes ?? 0)",
    "const sharedBytes: bigint = BigInt(full.largestPackages?.[0]?.storeSharedBytes ?? 0)",
    "const otherBytes: bigint = BigInt(full.otherPackageUniqueFileBytes ?? 0) + BigInt(full.unattributedUniqueFileBytes ?? 0)",
    "const combined: bigint = BigInt(full.store?.combinedUniqueFileBytes ?? 0)",
    "const verified = await audit(roots, { includeStore: '../pnpm-store', compareStore: true, largestPackages: 3, projectSharing: true })",
    "const sharedWithStore: bigint = BigInt(verified.sharedAcrossProjects?.storeSharedBytes ?? 0)",
    "const commonCopies: bigint = BigInt(verified.sharedAcrossProjects?.storeCopyBytes ?? 0)",
    "const privateMatch: bigint = BigInt(verified.projects[0]?.sharing?.onlyHereStoreCopyBytes ?? 0)",
    "const privateShared: bigint = BigInt(verified.projects[0]?.sharing?.onlyHereStoreSharedBytes ?? 0)",
    "const copied: bigint = BigInt(verified.largestPackages?.[0]?.storeCopyBytes ?? 0)",
    "const rest: bigint = BigInt(verified.otherPackageStoreCopyBytes ?? 0) + BigInt(verified.unattributedStoreCopyBytes ?? 0)",
    "const copies: bigint = BigInt(verified.store?.separateCopies?.bytes ?? 0)",
    "const byPackage = await audit(roots, { topPackages: 10 })",
    "const name: string | undefined = byPackage.topPackages?.[0]?.name",
    "const extra: bigint = BigInt(byPackage.unattributedDuplicateBytes ?? 0)",
    "if (result.sameVolumeDuplicateBytes !== null) BigInt(result.sameVolumeDuplicateBytes)",
    "// @ts-expect-error require explicit project arrays",
    "doctor('.')",
  ].join('\n'));
  // Check the exact same consumer against the optional standalone declaration.
  const { version } = JSON.parse(readFileSync(join(installed, 'package.json')));
  const [inspect, types] = releaseFiles(version);
  copyFileSync(join(installed, 'src', 'index.d.mts'), join(consumer, types));
  const example = readFileSync(join(consumer, 'example.mts'), 'utf8');
  assert(example.includes("from '@9527si/n27'"));
  writeFileSync(join(consumer, 'standalone.mts'), example.replaceAll("from '@9527si/n27'", "from './" + inspect + "'"));
  run(consumer, [join(second, compiler), '--strict', '--target', 'es2022', '--module', 'nodenext',
    '--noEmit', 'example.mts', 'standalone.mts']);
  assert.deepEqual(readFileSync(join(second, 'pnpm-lock.yaml')), readFileSync(join(original, 'pnpm-lock.yaml')));
  const report = JSON.parse(run(second, [cli, 'audit', '--links-only', '--json', '--redact', original, second]));
  assert.equal(report.projects.length, 2);
  const measured = auditTypeScript(original, second);
  await checkCompilerPath(original);
  const why = JSON.parse(run(original, [cli, 'refs', '--why', 'typescript', '--json']));
  const reference = why.packages[0].projects[0];
  assert.equal(reference.verified, true, 'TypeScript reference failed: ' + reference.issues?.join(', '));
  assert.deepEqual(reference.via, [
    { section: 'devDependencies', names: ['typescript'], omitted: 0 },
  ]);
  assert.equal(measured.matchedFolders, 2);
  assert.deepEqual(measured.projects.map(p => p.matchedFolders), [1, 1]);
  assert.equal(measured.projects[0].files, measured.projects[1].files);
  assert.equal(measured.projects[0].logicalBytes, measured.projects[1].logicalBytes);
  assert.equal(measured.hardlinkReuseBytes, measured.projects[0].logicalBytes);
  const isolated = join(work, 'independent');
  mkdirSync(isolated);
  for (const file of ['index.ts', 'package.json', 'pnpm-lock.yaml']) {
    copyFileSync(join(original, file), join(isolated, file));
  }
  const offlineOutput = run(isolated, [cli, 'install', '--offline', '--frozen-lockfile', '--import-method', 'clone-or-copy', '--report-reuse']);
  assert(offlineOutput.includes('Separate files matching the store: ' + fromNpm.logicalBytes + ' B'));
  assert.match(offlineOutput, /Linked to the store: 0 B/);
  assert.deepEqual(compile(isolated), before);
  assert.equal(auditTypeScript(isolated).sameVolumeDuplicateBytes, '0');
  const separate = auditTypeScript(original, isolated);
  assert.equal(separate.logicalBytes, measured.logicalBytes);
  assert.equal(separate.hardlinkReuseBytes, '0');
  assert.equal(separate.sameVolumeDuplicateBytes, measured.hardlinkReuseBytes);
  // A full folder scan includes generated metadata as well as the compiler.
  // It must rank the independent installation ahead of the two linked ones.
  const rankedProjects = JSON.parse(run(original, [
    cli, 'scan', work, '--duplicates', '--top-copies', '1', '--paths', '--json',
    '--largest-packages', '1', '--top-packages', '1', '--package-names',
  ]));
  assert.equal(rankedProjects.partial, false);
  assert.equal(rankedProjects.installed, 3);
  assert.equal(rankedProjects.totals.topPackages[0].name, 'typescript');
  assert.equal(rankedProjects.totals.topPackages[0].duplicateBytes, separate.sameVolumeDuplicateBytes);
  assert.equal(rankedProjects.totals.largestPackages[0].name, 'typescript');
  assert.equal(rankedProjects.totals.largestPackages[0].uniqueFileBytes, separate.uniqueFileBytes);
  assert.equal(rankedProjects.projects[0].path, 'independent');
  assert(BigInt(rankedProjects.projects[0].extraCopyBytes) >= BigInt(separate.sameVolumeDuplicateBytes));
  assert.equal(BigInt(rankedProjects.ranking.assignedBytes) + BigInt(rankedProjects.ranking.unassignedBytes),
    BigInt(rankedProjects.totals.sameVolumeDuplicateBytes));
  console.log('The independent project ranked first, including ' + separate.sameVolumeDuplicateBytes +
    ' TypeScript bytes. All duplicate bytes accounted for.');
  // Narrow the inventory to compiler files. Generated metadata must no
  // longer affect the duplicate ranking or the combined file size.
  const focused = JSON.parse(run(original, [
    cli, 'scan', work, '--package', 'typescript', '--duplicates', '--top-copies', '1', '--paths', '--json',
  ]));
  assert.equal(focused.matchedProjects, 3);
  assert.equal(focused.totals.matchedFolders, 3);
  assert.equal(focused.totals.uniqueFileBytes, separate.uniqueFileBytes);
  assert.equal(focused.totals.hardlinkReuseBytes, measured.hardlinkReuseBytes);
  assert.equal(focused.totals.sameVolumeDuplicateBytes, separate.sameVolumeDuplicateBytes);
  assert.equal(focused.projects[0].path, 'independent');
  assert.equal(focused.projects[0].extraCopyBytes, separate.sameVolumeDuplicateBytes);
  assert.equal(focused.ranking.unassignedBytes, '0');
  console.log('Package scan matched three TypeScript folders. Shared ' + focused.totals.hardlinkReuseBytes +
    ' B, independent copies ' + focused.ranking.assignedBytes + ' B.');
  // Check each project in isolation. No store or peer paths are passed.
  const linkScope = root => JSON.parse(run(root, [
    cli, 'audit', '--package', 'typescript', '--links-only', '--link-scope', '--redact', '--json',
  ]));
  const shared = linkScope(original), independent = linkScope(isolated);
  for (const only of [shared, independent]) {
    assert.equal(only.projects.length, 1);
    assert.equal(only.hardlinkReuseBytes, '0');
    assert.equal(only.linkScope.unknown.files, 0);
    assert.equal(only.sameVolumeDuplicateBytes, null);
    assert.equal(only.uniqueFileBytes, measured.hardlinkReuseBytes);
  }
  assert.equal(shared.linkScope.alsoOutside.bytes, shared.uniqueFileBytes);
  assert.equal(independent.linkScope.alsoOutside.bytes, '0');
  assert.equal(independent.linkScope.withinScan.bytes, independent.uniqueFileBytes);
  console.log('TypeScript files also hard-linked outside each single-project scan: ' +
    shared.linkScope.alsoOutside.files + ' with hardlink, ' + independent.linkScope.alsoOutside.files + ' with clone-or-copy.');
  const three = JSON.parse(run(original, [
    cli, 'audit', '--project-sharing', '--package', 'typescript', '--links-only', '--redact', '--json',
    original, isolated, second,
  ]));
  const linked = { uniqueFileBytes: shared.uniqueFileBytes, sharedBytes: shared.uniqueFileBytes, onlyHereBytes: '0' };
  const independentCopy = { uniqueFileBytes: shared.uniqueFileBytes, sharedBytes: '0', onlyHereBytes: shared.uniqueFileBytes };
  assert.deepEqual(three.projects.map(p => p.sharing), [linked, independentCopy, linked]);
  assert.deepEqual(three.sharedAcrossProjects, shared.linkScope.alsoOutside);
  assert.equal(three.uniqueFileBytes, separate.uniqueFileBytes);
  assert.equal(three.sameVolumeDuplicateBytes, null);
  console.log('TypeScript bytes shared by two projects: ' + three.sharedAcrossProjects.bytes +
    '. Bytes unique to the third installation: ' + three.projects[1].sharing.onlyHereBytes);
  const inStore = root => JSON.parse(run(root, [
    cli, 'audit', '--package', 'typescript', '--links-only', '--include-store', join(work, 'pnpm-store'), '--redact', '--json',
  ])).store;
  const pair = JSON.parse(run(original, [
    cli, 'audit', '--project-sharing', '--link-scope', '--allocation', '--package', 'typescript', '--links-only',
    '--redact', '--json', original, isolated,
  ]));
  const pairLinks = pair.projects.map(p => p.sharing.onlyHereLinks);
  assert.equal(pair.projects[0].sharing.withinProjectAllocatedBytes, '0');
  assert.match(pair.projects[1].sharing.withinProjectAllocatedBytes, /^\d+$/);
  assert.deepEqual(pairLinks, [
    { withinScanBytes: '0', alsoOutsideBytes: shared.uniqueFileBytes, unknownBytes: '0' },
    { withinScanBytes: independent.uniqueFileBytes, alsoOutsideBytes: '0', unknownBytes: '0' },
  ]);
  console.log('TypeScript bytes with all links inside one checkout: ' + pairLinks[0].withinScanBytes +
    ' with hardlink, ' + pairLinks[1].withinScanBytes + ' with clone-or-copy.');
  const combined = inStore(original), separateStore = inStore(isolated);
  assert.equal(combined.sharedBytes, shared.uniqueFileBytes);
  assert.equal(combined.sharedFiles, shared.linkScope.alsoOutside.files);
  assert.equal(combined.combinedUniqueFileBytes, combined.uniqueFileBytes);
  assert.equal(separateStore.sharedFiles, 0);
  assert.equal(BigInt(separateStore.combinedUniqueFileBytes) - BigInt(separateStore.uniqueFileBytes),
    BigInt(independent.uniqueFileBytes));
  console.log('TypeScript bytes also observed in the explicit store: ' + combined.sharedBytes +
    ' with hardlink, ' + separateStore.sharedBytes + ' with clone-or-copy.');
  const compare = (...roots) => JSON.parse(run(original, [
    cli, 'audit', '--package', 'typescript', '--compare-store', '--include-store', join(work, 'pnpm-store'),
    '--redact', '--json', ...roots,
  ])).store;
  assert.deepEqual(compare(original).separateCopies, { files: 0, bytes: '0' });
  const independentCopies = compare(isolated).separateCopies;
  assert.equal(independentCopies.bytes, independent.uniqueFileBytes);
  assert.equal(independentCopies.files, independent.projects[0].files);
  assert.deepEqual(compare(original, isolated, second).separateCopies, independentCopies);
  const distinctBytes = BigInt(three.uniqueFileBytes);
  const readLimit = ['--max-read-bytes', String(distinctBytes)];
  const hashReads = [];
  const recordBytes = bytes => hashReads.push(bytes);
  const mixed = JSON.parse(run(original, [
    cli, 'audit', '--package', 'typescript', '--project-sharing', '--compare-store', '--include-store',
    join(work, 'pnpm-store'), '--redact', '--json', '--progress', ...readLimit, original, isolated, second,
  ], recordBytes));
  assert.equal(mixed.sharedAcrossProjects.storeSharedBytes, shared.uniqueFileBytes);
  assert.equal(mixed.sharedAcrossProjects.storeCopyBytes, '0');
  assert.deepEqual(mixed.projects.map(p => p.sharing.onlyHereStoreCopyBytes), ['0', independentCopies.bytes, '0']);
  const selective = JSON.parse(run(original, [
    cli, 'audit', '--package', 'typescript', '--project-sharing', '--lookup-store',
    join(work, 'pnpm-store'), '--redact', '--json', '--progress', ...readLimit, original, isolated, second,
  ], recordBytes));
  assert.equal(selective.store, undefined);
  assert.deepEqual(selective.storeLookup.separateCopies, independentCopies);
  const once = {
    projectDuplicatesOnlyBytes: '0', storeMatchesOnlyBytes: '0',
    overlapBytes: independentCopies.bytes, totalBytes: independentCopies.bytes,
  };
  assert.deepEqual(mixed.copyBreakdown, once);
  assert.deepEqual(selective.copyBreakdown, once);
  assert.deepEqual(selective.sharedAcrossProjects, mixed.sharedAcrossProjects);
  assert.deepEqual(selective.projects, mixed.projects);
  assert(selective.storeLookup.files < mixed.store.files);
  // Two distinct installations by ID. The third project and every store
  // file are aliases of an ID already hashed in the project pass.
  assert.deepEqual(hashReads, [distinctBytes, distinctBytes]);
  console.log('TypeScript bytes hashed for shared and independent installs: full ' +
    hashReads[0] + ', lookup ' + hashReads[1] + '.');
  const scanArgs = [
    cli, 'scan', work, '--package', 'typescript', '--duplicates', '--lookup-store', join(work, 'pnpm-store'),
    '--top-store-copies', '1', '--paths', '--json',
  ];
  const inventory = JSON.parse(run(original, [...scanArgs, ...readLimit]));
  const limited = spawnSync(process.execPath, [...scanArgs, '--max-read-bytes', String(distinctBytes - 1n)], {
    cwd: original, env, encoding: 'utf8', windowsHide: true, timeout: 120000,
  });
  if (limited.error) throw limited.error;
  assert.equal(limited.status, 1);
  assert.equal(limited.stdout, '');
  assert.match(limited.stderr, /--max-read-bytes/);
  console.log('TypeScript scan completed at ' + distinctBytes + ' bytes and stopped with one byte less.');
  assert.equal(inventory.partial, false);
  assert.equal(inventory.matchedProjects, 3);
  assert.deepEqual(inventory.totals.storeLookup, selective.storeLookup);
  assert.deepEqual(inventory.totals.copyBreakdown, once);
  console.log('Project duplicates and store matches overlap by ' + once.overlapBytes +
    ' TypeScript bytes. Counted once: ' + once.totalBytes + '.');
  assert.deepEqual(inventory.totals.sharedAcrossProjects, selective.sharedAcrossProjects);
  assert.equal(inventory.ranking.by, 'onlyHereStoreCopyBytes');
  assert.equal(inventory.ranking.assignedBytes, independentCopies.bytes);
  assert.equal(inventory.ranking.unassignedBytes, '0');
  assert.equal(inventory.projects[0].path, 'independent');
  assert.equal(inventory.projects[0].onlyHereStoreCopyBytes, independentCopies.bytes);
  console.log('Folder lookup matched the explicit TypeScript audit and ranked the separate installation first.');
  console.log('TypeScript lookup checked ' + selective.storeLookup.files + ' of ' + mixed.store.files + ' store files.');
  console.log('Separate TypeScript files matching the store by content: ' + independentCopies.files +
    ' files, ' + independentCopies.bytes + ' bytes.');
  const sizes = [cli, 'audit', '--links-only', '--largest-packages', '1', '--json', '--include-store', join(work, 'pnpm-store')];
  const big = JSON.parse(run(second, [...sizes, original, second]));
  assert.equal(big.sameVolumeDuplicateBytes, null);
  assert.deepEqual(big.largestPackages, [{
    name: 'typescript', files: measured.projects[0].files, uniqueFileBytes: measured.uniqueFileBytes,
    storeSharedBytes: combined.sharedBytes,
  }]);
  const alone = JSON.parse(run(isolated, sizes));
  assert.equal(alone.largestPackages[0].name, 'typescript');
  assert.equal(alone.largestPackages[0].storeSharedBytes, '0');
  const ranked = JSON.parse(run(second, [
    cli, 'audit', '--top-packages', '5', '--largest-packages', '1', '--json',
    '--include-store', join(work, 'pnpm-store'), '--compare-store', original, isolated,
  ]));
  assert.equal(ranked.largestPackages[0].storeSharedBytes, combined.sharedBytes);
  assert.equal(ranked.largestPackages[0].storeCopyBytes, independentCopies.bytes);
  assert.equal(ranked.largestPackages[0].name, 'typescript');
  assert.equal(ranked.largestPackages[0].uniqueFileBytes, separate.uniqueFileBytes);
  console.log('Mixed TypeScript installs ranked first with ' + ranked.largestPackages[0].storeSharedBytes +
    ' bytes shared with the store and ' + ranked.largestPackages[0].storeCopyBytes + ' in separate copies.');
  assert.equal(ranked.topPackages[0].name, 'typescript');
  assert.equal(ranked.topPackages[0].duplicateBytes, separate.sameVolumeDuplicateBytes);
  const accounted = ranked.topPackages.reduce((sum, p) => sum + BigInt(p.duplicateBytes),
    BigInt(ranked.otherPackageDuplicateBytes) + BigInt(ranked.unattributedDuplicateBytes));
  assert.equal(String(accounted), ranked.sameVolumeDuplicateBytes);
  // Use the compiled output in a fresh runtime directory. The compiler is
  // needed by the build checkout only and the shared store remains intact.
  const runtime = join(work, 'runtime');
  const preview = JSON.parse(run(original, [cli, 'runtime', runtime, '--import-method', 'hardlink', '--check', '--json']));
  assert.equal(preview.mode, 'check');
  assert.equal(preview.store.targetVolume, 'same');
  assert.equal(preview.declarations.devDependencies, 1);
  assert.equal(preview.packagesVerified, false);
  assert(!existsSync(runtime));
  const runtimeReport = run(original, [cli, 'runtime', runtime, '--import-method', 'hardlink', '--report-size']);
  const buildOnly = BigInt(runtimeReport.match(/Build only: (\d+) B/)[1]);
  assert(buildOnly >= BigInt(fromNpm.logicalBytes));
  const runtimeBytes = BigInt(runtimeReport.match(/Runtime: (\d+) B/)[1]);
  assert(runtimeBytes < BigInt(fromNpm.logicalBytes));
  console.log('Build-only file bytes: ' + buildOnly + '. Runtime dependency file bytes: ' + runtimeBytes + '.');
  for (const file of ['package-lock.json', '.npmrc', 'index.ts', 'build', 'node_modules/typescript']) {
    assert(!existsSync(join(runtime, file)));
  }
  for (const file of ['package.json', 'pnpm-lock.yaml']) {
    assert.deepEqual(readFileSync(join(runtime, file)), readFileSync(join(original, file)));
  }
  copyFileSync(join(original, 'build', 'index.js'), join(runtime, 'index.js'));
  assert.equal(run(runtime, ['index.js']), '42');
  const frozen = readFileSync(join(runtime, 'pnpm-lock.yaml'));
  const ready = JSON.parse(run(runtime, [cli, 'doctor', '--installed', '--prod', '--redact', '--json']));
  assert.equal(ready.blocked, false);
  assert.equal(ready.projects[0].direct.required, 0);
  const check = JSON.parse(run(original, [cli, 'doctor', '--installed', '--redact', '--json', original, second, isolated]));
  assert.deepEqual(check.projects.map(p => p.direct.verified), [1, 1, 1]);
  run(runtime, [cli, 'install', '--prod', '--offline']);
  assert.equal(run(runtime, ['index.js']), '42');
  const skipped = auditTypeScript(runtime);
  const runtimeWhy = JSON.parse(run(runtime, [cli, 'refs', '--why', 'typescript', '--json']));
  assert.deepEqual(runtimeWhy.packages, []);
  assert.equal(skipped.logicalBytes, '0');
  assert.equal(skipped.matchedFolders, 0);
  const sizeCheck = JSON.parse(run(runtime, [cli, 'audit', '--json', '--redact', '--links-only',
    '--package', 'typescript', '--max-unique-file-bytes', '0']));
  assert.equal(sizeCheck.uniqueFileBytes, '0');
  assert.equal(sizeCheck.sameVolumeDuplicateBytes, null);
  assert.deepEqual(readFileSync(join(runtime, 'pnpm-lock.yaml')), frozen);
  assert.equal(run(original, [compiler, '--version']), 'Version ' + fixture.devDependencies.typescript);
  console.log('TypeScript devDependency bytes in the build and runtime directories: ' + measured.projects[0].logicalBytes + ' and 0.');
  console.log('Independent file IDs with clone-or-copy. Shared TypeScript bytes with hardlink: ' + measured.hardlinkReuseBytes);
  console.log('TypeScript package folders found before and after migration: 1 npm, 2 pnpm.');
  console.log('TypeScript ' + fixture.devDependencies.typescript +
    ' compiled identical JavaScript before migration, after migration and in an offline copy.');
  console.log('Shared hard-linked bytes across the two installations: ' + report.hardlinkReuseBytes);
} finally {
  cleanup();
}
