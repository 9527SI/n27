import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { inspectHelp } from '../packaging/inspect/main.mjs';
import { auditHtml } from '../src/audit/html.mjs';
import { text } from '../src/audit/html-text.mjs';

const permission = process.allowedNodeEnvironmentFlags.has('--permission') ? '--permission' : '--experimental-permission';

function verifyImports(file, project) {
  // Use the downloaded file as a library in an unrelated process. The
  // host's --version argument must not start Inspect or change its output.
  const program = [
    "import { scan, audit, doctor, backups } from " + JSON.stringify(pathToFileURL(file).href),
    "const folder = await scan('.', { mode: 'duplicates', summary: true, package: 'private-lib' })",
    "const tree = await audit(['.'], { redact: true, linksOnly: true })",
    "const check = doctor(['.'], { redact: true })",
    "const saved = await backups('.', { redact: true })",
    "console.log(JSON.stringify([folder.summary.discovered, folder.totals.sameVolumeDuplicateBytes,",
    "  tree.uniqueFileBytes, tree.hardlinkReuseBytes, check.projects.length, saved.backups.length, process.exitCode ?? 0]))",
  ].join('\n');
  const result = spawnSync(process.execPath, [
    permission, '--allow-fs-read=*', '--input-type=module', '--eval', program, '--', '--version',
  ], { cwd: project, timeout: 15000, windowsHide: true, encoding: 'utf8' });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), '[1,"4","8","4",1,0,0]');
  assert.doesNotMatch(result.stderr, /n27-inspect|private-project|private-inspect|private-lib/);
}

// Three visible paths, two independent files, one set of matching bytes.
// Use the volume's own block counts instead of assuming a cluster size.
function verifyAllocation(parent, run, withStore, withProjects) {
  const folder = mkdtempSync(join(parent, 'private-inspect-blocks-'));
  const roots = ['first', 'second'].map(name => join(folder, name));
  const [first, second] = roots.map(root => {
    const dir = join(root, 'node_modules', 'private-lib');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(root, 'package.json'), '{"private":true}');
    return dir;
  });
  const original = join(first, 'file'), copy = join(second, 'copy');
  const contents = Buffer.alloc(8193, 62);
  writeFileSync(original, contents);
  linkSync(original, join(second, 'link'));
  writeFileSync(copy, contents);
  const blocks = path => statSync(path, { bigint: true }).blocks;
  const expected = { uniqueFiles: 2, bytes: String((blocks(original) + blocks(copy)) * 512n) };
  const measured = ['scan', folder, '--measure', '--allocation'];
  const audit = ['audit', '--links-only', '--allocation', '--redact', ...roots];
  const summary = JSON.parse(run([...measured, '--summary', '--json']));
  const full = JSON.parse(run(['scan', folder, '--duplicates', '--allocation', '--json']));
  for (const result of [summary.totals, full.totals, JSON.parse(run([...audit, '--json']))]) {
    assert.equal(result.logicalBytes, '24579');
    assert.equal(result.uniqueFileBytes, '16386');
    assert.equal(result.hardlinkReuseBytes, '8193');
    assert.deepEqual(result.allocation, expected);
  }
  assert.equal(summary.totals.sameVolumeDuplicateBytes, null);
  assert.equal(full.totals.sameVolumeDuplicateBytes, '8193');
  if (withProjects) {
    const local = String(blocks(copy) * 512n);
    const flags = ['--project-sharing', '--link-scope', '--json'];
    const rows = JSON.parse(run([...audit, ...flags])).projects;
    assert.deepEqual(rows.map(p => p.sharing.withinProjectAllocatedBytes), ['0', local]);
    assert.deepEqual(full.projects.map(p => p.withinProjectAllocatedBytes).sort(), ['0', local].sort());
    assert.match(run([...measured, '--html']), /Allocated for files linked only here/);
  }
  assert.match(run([...measured, '--html'], 0, 'zh-CN'), /项目文件分配量/);
  assert.match(run([...audit, '--html']), /Allocated in project files/);
  if (!withStore) return;

  // Cross-tree hard links appear in both allocations but only once in
  // the union. Check against stat, including a store-only index file.
  const store = join(folder, 'store', 'v10');
  for (const name of ['files', 'index']) mkdirSync(join(store, name), { recursive: true });
  linkSync(original, join(store, 'files', 'data'));
  const record = join(store, 'index', 'record');
  writeFileSync(record, Buffer.alloc(4097, 1));
  const args = [...audit, '--include-store', store];
  const result = JSON.parse(run([...args, '--json']));
  assert.deepEqual(result.allocation, expected);
  assert.deepEqual(result.store.allocation, {
    uniqueFiles: 2, bytes: String((blocks(original) + blocks(record)) * 512n),
    sharedBytes: String(blocks(original) * 512n),
    combinedBytes: String(BigInt(expected.bytes) + blocks(record) * 512n),
  });
  assert.equal(result.sameVolumeDuplicateBytes, null);
  assert.match(run([...args, '--html'], 0, 'zh-CN'), /分配量（按文件 ID 去重）/);
  assert.match(run(args), /Combined allocation for projects and store/);
}

// Both the release builder and the public download check run this fixture.
// The caller owns and removes the temporary parent.
export function verifyInspect(parent, file, version, reference) {
  const project = mkdtempSync(join(parent, 'private-inspect-'));
  const modules = join(project, 'node_modules', 'private-lib');
  mkdirSync(modules, { recursive: true });
  writeFileSync(join(project, 'package.json'), '{"name":"private-project","scripts":{"install":"node absent.cjs"}}');
  writeFileSync(join(project, 'package-lock.json'), '{"lockfileVersion":3}');
  writeFileSync(join(project, '.pnpmfile.cjs'), 'throw Error("unexpected hook")');
  writeFileSync(join(modules, 'a'), 'same');
  writeFileSync(join(modules, 'b'), 'same');
  linkSync(join(modules, 'a'), join(modules, 'link'));
  const snapshot = () => readdirSync(project, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => [entry.name, readFileSync(join(entry.parentPath, entry.name))]);
  const before = snapshot();
  function run(args, status = 0, language = 'en') {
    // Exercise the release with filesystem reads enabled but without a write
    // or child-process grant. Doctor also checks workspace markers in ancestors.
    const execute = path => spawnSync(process.execPath, [permission, '--allow-fs-read=*', path, ...args], {
      cwd: project, timeout: 15000, windowsHide: true, encoding: 'utf8',
      env: { ...process.env, N27_STORE_DIR: '', N27_LANG: language, npm_config_offline: 'true' },
    });
    const result = execute(file);
    if (result.error) throw result.error;
    if (reference) {
      const expected = execute(reference);
      if (expected.error) throw expected.error;
      assert.equal(result.status, expected.status, 'Exit status differs from the unminified program');
      assert.equal(result.stdout, expected.stdout, 'Report differs from the unminified program');
      // Progress is throttled by time. Older Node versions include a PID
      // in the permission model's experimental warning.
      if (!args.includes('--progress')) {
        const diagnostics = s => s.replace(/^\(node:\d+\) /gm, '(node) ');
        assert.equal(diagnostics(result.stderr), diagnostics(expected.stderr), 'Diagnostics differ');
      }
    }
    assert.equal(result.status, status, result.stderr);
    assert.doesNotMatch(result.stdout + result.stderr, /private-project|private-inspect|private-lib/);
    if (args.includes('--progress')) assert.match(result.stderr, /\[complete\].*project files 3.*bytes read for hashing 8/);
    return result.stdout.trim();
  }
  assert.equal(run(['--version']), version);
  assert.match(run(['help', 'audit', 'zh-CN']), /只读统计/);
  assert.match(run(['--help']), /N27 Inspect/);
  if (reference) {
    const locales = Object.keys(text);
    assert.equal(locales.length, 8);
    for (const language of locales) {
      assert.equal(run(['help', language]), inspectHelp(version, undefined, language));
    }
    for (const name of ['scan', 'audit', 'doctor', 'backups']) {
      assert.equal(run(['help', name, 'en']), inspectHelp(version, name, 'en'));
    }
    const args = ['audit', '--top', '1', '--link-scope', '--project-sharing', '--top-packages', '1'];
    const report = JSON.parse(run([...args, '--redact', '--json']));
    for (const language of locales) {
      const actual = run([...args, '--html'], 0, language);
      assert.equal(actual, auditHtml(report, { language }).trim(), 'Localized HTML differs for ' + language);
    }
    run(['scan', '.', '--max-depth', '-1'], 1);
    run(['audit', '--redact', '--links-only']);
  }
  for (const command of ['install', 'add', 'store', 'import', 'lock', 'runtime', 'demo', 'refs', 'skill']) run([command], 1);
  const report = JSON.parse(run(['audit', '--package', 'private-lib', '--json', '--redact', '--max-duplicate-bytes', '3'], 2));
  assert.equal(report.matchedFolders, 1);
  assert.equal(report.logicalBytes, '12');
  assert.equal(report.sameVolumeDuplicateBytes, '4');
  assert.equal(report.hardlinkReuseBytes, '4');
  assert.match(run(['audit', '--html', '--top', '1']), /^<!doctype html>[^]+Largest duplicate groups/);
  // Keep public download checks compatible with each published Inspect.
  const alpha = /^0\.1\.0-alpha\.(\d+)$/.exec(version);
  const revision = alpha ? Number(alpha[1]) : Infinity;
  const [major, minor] = version.split('.').map(Number);
  if (revision >= 21) verifyAllocation(parent, run, major > 0 || minor >= 2, major > 0 || minor >= 3);
  if (revision >= 17) {
    const caps = ['audit', '--max-package-bytes', '8', '--max-package-duplicate-bytes', '4'];
    const packages = JSON.parse(run([...caps, '--json', '--redact']));
    assert.deepEqual(packages.largestPackages, [{ files: 2, uniqueFileBytes: '8' }]);
    assert.equal(packages.topPackages[0].duplicateBytes, '4');
    assert.match(run([...caps, '--html']), /Duplicate byte limit per package/);
    run(['audit', '--links-only', '--max-package-bytes', '7', '--redact'], 2);
    run(['audit', '--max-package-duplicate-bytes', '3', '--redact'], 2);
    run([...caps, '--links-only'], 1);
    const folder = run(['scan', '.', '--duplicates', '--top-copies', '1', '--top-packages', '1', '--html']);
    assert.match(folder, /<h1>Folder scan<\/h1>/);
    assert.match(folder, /Assigned · 4 B/);
    assert.doesNotMatch(folder, /<script|\shref=|\ssrc=|undefined/);
    const summary = run(['scan', '.', '--measure', '--summary', '--html'], 0, 'zh-CN');
    assert.match(summary, /项目目录扫描/);
    assert.doesNotMatch(summary, /project-1/);
    run(['scan', '.', '--html', '--paths'], 1);
  }
  if (revision >= 16) {
    verifyImports(file, project);
    if (reference) verifyImports(reference, project);
    assert.deepEqual(snapshot(), before);
  }
  if (revision >= 15) {
    const result = JSON.parse(run(['scan', '.', '--duplicates', '--top-copies', '1', '--json']));
    assert.equal(result.projects[0].extraCopyBytes, '4');
    assert.equal(result.ranking.assignedBytes, '4');
    assert.equal(result.ranking.unassignedBytes, '0');
    run(['scan', '.', '--measure', '--top-copies', '1'], 1);
    const filtered = JSON.parse(run(['scan', '.', '--package', 'private-lib', '--duplicates', '--json']));
    assert.equal(filtered.matchedProjects, 1);
    assert.equal(filtered.projects[0].matchedFolders, 1);
    assert.equal(filtered.totals.sameVolumeDuplicateBytes, '4');
    const absent = JSON.parse(run(['scan', '.', '--package', 'absent', '--measure', '--top', '5', '--json']));
    assert.equal(absent.matchedProjects, 0);
    assert.deepEqual(absent.projects, []);
    run(['scan', '.', '--package', 'private-lib'], 1);
  }
  if (revision >= 13) {
    const scan = JSON.parse(run(['scan', '.', '--json', '--measure']));
    assert.equal(scan.installed, 1);
    assert.equal(scan.totals.uniqueFileBytes, '8');
    assert.equal(scan.totals.sameVolumeDuplicateBytes, null);
    assert.equal(scan.projects[0].path, undefined);
    if (revision >= 16) {
      const summary = JSON.parse(run(['scan', '.', '--summary', '--measure', '--json']));
      assert.deepEqual(summary.projects, []);
      assert.equal(summary.summary.discovered, scan.projects.length);
      assert.deepEqual(summary.totals, scan.totals);
      run(['scan', '.', '--summary', '--paths'], 1);
      const ranks = JSON.parse(run(['scan', '.', '--duplicates', '--top-packages', '1',
        '--largest-packages', '1', '--top-copies', '1', '--json']));
      assert.deepEqual(ranks.totals.largestPackages, [{ files: 2, uniqueFileBytes: '8' }]);
      assert.deepEqual(ranks.totals.topPackages, [{ duplicateBytes: '4', extraFiles: 1, duplicateGroups: 1 }]);
      assert.equal(ranks.ranking.assignedBytes, '4');
    }
    assert.equal(JSON.parse(run(['scan', '.', '--duplicates', '--json'])).totals.sameVolumeDuplicateBytes, '4');
  }
  if (revision >= 12) {
    const app = mkdtempSync(join(parent, 'private-inspect-deps-'));
    const tree = join(app, 'node_modules');
    const target = join(tree, '.pnpm', 'private-lib@1.0.0', 'node_modules', 'private-lib');
    mkdirSync(target, { recursive: true });
    writeFileSync(join(app, 'package.json'), '{"dependencies":{"private-lib":"1.0.0"}}');
    writeFileSync(join(target, 'package.json'), '{"name":"private-lib","version":"1.0.0"}');
    linkSync(join(target, 'package.json'), join(app, 'store-file'));
    writeFileSync(join(tree, '.modules.yaml'), JSON.stringify({
      layoutVersion: 5, storeDir: join(app, 'store', 'v10'), nodeLinker: 'isolated', virtualStoreDir: '.pnpm',
      included: { dependencies: true, devDependencies: false, optionalDependencies: true },
    }));
    const args = ['doctor', '--installed', '--redact', '--json', app];
    const missing = JSON.parse(run(args, 1)).projects[0];
    assert.deepEqual(missing.direct.problems, [{ reason: 'missing' }]);
    symlinkSync(target, join(tree, 'private-lib'), process.platform === 'win32' ? 'junction' : 'dir');
    const found = JSON.parse(run(args));
    assert.equal(found.installed, true);
    assert.equal(found.projects[0].direct.verified, 1);
    assert.equal(found.blocked, false);
  }
  if (revision >= 11) {
    assert.deepEqual(JSON.parse(run(['audit', '--package', 'private-lib', '--json', '--redact', '--progress'])), report);
    const check = ['audit', '--links-only', '--package', 'private-lib', '--expect-folder'];
    const pass = run([...check, 'present', '--json', '--redact']);
    assert.equal(JSON.parse(pass).matchedFolders, 1);
    assert.equal(run([...check, 'absent', '--json', '--redact'], 2), pass);
    assert.match(run([...check, 'absent', '--html'], 2), /Projects failing the check/);
    run(['audit', '--expect-folder', 'present'], 1);
  }
  if (revision >= 6) {
    const packages = JSON.parse(run(['audit', '--top-packages', '1', '--json', '--redact']));
    assert.deepEqual(packages.topPackages, [{ duplicateBytes: '4', duplicateGroups: 1, extraFiles: 1 }]);
    assert.match(run(['audit', '--top-packages', '1', '--html']), /Extra copies by package/);
    const check = JSON.parse(run(['doctor', '--prod', '--redact', '--json'], 1));
    assert.equal(check.production, true);
    assert.equal(check.projects[0].migration, false);
    assert(check.projects[0].findings.some(f => f.code === 'production-lock'));
  }
  if (revision >= 7) {
    const fast = JSON.parse(run(['audit', '--redact', '--links-only', '--json', '--max-unique-file-bytes', '7'], 2));
    assert.equal(fast.uniqueFileBytes, '8');
    assert.equal(fast.sameVolumeDuplicateBytes, null);
  }
  if (revision >= 8) {
    const scoped = JSON.parse(run(['audit', '--redact', '--links-only', '--link-scope', '--json']));
    assert.deepEqual(scoped.linkScope.withinScan, { files: 2, bytes: '8' });
    assert.deepEqual(scoped.linkScope.alsoOutside, { files: 0, bytes: '0' });
    assert.match(run(['audit', '--link-scope', '--html']), /id="link-scope"/);
    const store = mkdtempSync(join(parent, 'private-inspect-store-'));
    for (const area of ['files', 'index']) mkdirSync(join(store, 'v10', area), { recursive: true });
    linkSync(join(modules, 'a'), join(store, 'v10', 'files', 'shared'));
    const measured = JSON.parse(run(['audit', '--include-store', store, '--links-only', '--redact', '--json']));
    if (revision >= 14) {
      const scan = JSON.parse(run(['scan', '.', '--measure', '--json']));
      const top = JSON.parse(run(['scan', '.', '--measure', '--top', '1', '--json']));
      assert.equal(top.ranking.discovered, 1);
      assert.deepEqual(top.projects, scan.projects);
      assert.deepEqual(top.totals, scan.totals);
      assert.deepEqual(scan.projects[0].onlyHereLinks, { withinScanBytes: '4', alsoOutsideBytes: '4', unknownBytes: '0' });
      assert.match(run(['audit', '--links-only', '--project-sharing', '--link-scope', '--html']), /id="links-by-project"/);
    }
    assert.equal(measured.store.sharedBytes, '4');
    assert.equal(measured.store.combinedUniqueFileBytes, '8');
    if (revision >= 9) {
      const args = ['audit', '--links-only', '--project-sharing', '--largest-packages', '1', '--include-store', store];
      const sizes = JSON.parse(run([...args, '--redact', '--json']));
      assert.deepEqual(sizes.largestPackages, [{ files: 2, uniqueFileBytes: '8', storeSharedBytes: '4' }]);
      assert.equal(sizes.sameVolumeDuplicateBytes, null);
      assert.deepEqual(sizes.sharedAcrossProjects, { files: 0, bytes: '0', ...(revision >= 12 && { storeSharedBytes: '0' }) });
      assert.deepEqual(sizes.projects[0].sharing, {
        uniqueFileBytes: '8', sharedBytes: '0', onlyHereBytes: '8', ...(revision >= 12 && { onlyHereStoreSharedBytes: '4' }),
      });
      const html = run([...args, '--html']);
      assert.match(html, /id="largest-packages"/);
      assert.match(html, /id="project-sharing"/);
    }
    if (revision >= 10) {
      writeFileSync(join(store, 'v10', 'index', 'record'), 'extra');
      const args = ['audit', '--include-store', store, '--links-only', '--max-combined-bytes'];
      const atLimit = run([...args, '13', '--json', '--redact']);
      assert.equal(JSON.parse(atLimit).store.combinedUniqueFileBytes, '13');
      assert.equal(run([...args, '12', '--json', '--redact'], 2), atLimit);
      assert.match(run([...args, '12', '--html'], 2), /Combined project and store limit/);
    }
    if (revision >= 11) {
      const hash = createHash('sha512').update('same').digest('hex');
      const shard = join(store, 'v10', 'files', hash.slice(0, 2));
      mkdirSync(shard, { recursive: true });
      writeFileSync(join(shard, hash.slice(2)), 'same', { flag: 'wx' });
      const compare = ['audit', '--include-store', store, '--compare-store'];
      const report = JSON.parse(run([...compare, '--json', '--redact']));
      assert.deepEqual(report.store.separateCopies, { files: 1, bytes: '4' });
      if (revision >= 18) {
        assert.deepEqual(report.copyBreakdown, {
          projectDuplicatesOnlyBytes: '0', storeMatchesOnlyBytes: '0', overlapBytes: '4', totalBytes: '4',
        });
        assert.match(run([...compare, '--html']), /Extra copies counted once/);
      }
      if (revision >= 12) {
        const rank = [...compare, '--largest-packages', '1', '--project-sharing'];
        const result = JSON.parse(run([...rank, '--json', '--redact']));
        assert.deepEqual(result.largestPackages, [
          { files: 2, uniqueFileBytes: '8', storeSharedBytes: '4', storeCopyBytes: '4' },
        ]);
        assert.equal(result.otherPackageStoreCopyBytes, '0');
        assert.equal(result.unattributedStoreCopyBytes, '0');
        assert.equal(result.sharedAcrossProjects.storeCopyBytes, '0');
        assert.equal(result.projects[0].sharing.onlyHereStoreCopyBytes, '4');
        const html = run([...rank, '--html']);
        assert.match(html, /Store copies/);
        assert.match(html, /Store matches by project/);
      }
      if (revision >= 13) {
        const lookup = ['audit', '--lookup-store', store, '--project-sharing', '--max-store-copy-bytes', '4'];
        // The hard link uses a noncanonical name. Only the two separate
        // project IDs matching the addressed file are in the lookup.
        const report = JSON.parse(run([...lookup, '--json', '--redact'], 2));
        assert.deepEqual(report.storeLookup, {
          addresses: 1, files: 1, sharedFiles: 0, sharedBytes: '0', separateCopies: { files: 2, bytes: '8' },
        });
        assert.equal(report.store, undefined);
        assert.match(run([...lookup, '--html'], 2), /id="store-lookup"/);
        if (revision >= 18) {
          assert.deepEqual(report.copyBreakdown, {
            projectDuplicatesOnlyBytes: '0', storeMatchesOnlyBytes: '4', overlapBytes: '4', totalBytes: '8',
          });
        }
        if (revision >= 17) {
          const args = ['scan', '.', '--duplicates', '--lookup-store', store, '--top-store-copies', '1'];
          const raw = run([...args, '--json']);
          assert(!raw.includes('private-inspect'));
          const found = JSON.parse(raw);
          assert.equal(found.partial, false);
          assert.deepEqual(found.totals.storeLookup, report.storeLookup);
          if (revision >= 19) {
            // Two independent 4-byte IDs and one real store read.
            for (const command of [args, ['audit', '--lookup-store', store, '--redact']]) {
              assert.equal(run([...command, '--max-read-bytes', '11', '--json'], 1), '');
              const exact = JSON.parse(run([...command, '--max-read-bytes', '12', '--json']));
              assert.equal((exact.totals ?? exact).copyBreakdown.totalBytes, '8');
            }
          }
          if (revision >= 18) {
            assert.deepEqual(found.totals.copyBreakdown, report.copyBreakdown);
            assert.match(run([...args, '--html'], 0, 'zh-CN'), /额外副本去重合计/);
          }
          assert.equal(found.projects[0].onlyHereStoreCopyBytes, '8');
          assert.equal(found.ranking.assignedBytes, '8');
          run(['scan', '.', '--measure', '--lookup-store', store], 1);
        }
      }
      assert.match(run([...compare, '--html']), /Separate project copies/);
      const strict = [...compare, '--max-store-copy-bytes', '0'];
      assert.deepEqual(JSON.parse(run([...strict, '--json', '--redact'], 2)), report);
      assert.match(run([...strict, '--html'], 2), /Separate project copies/);
      run([...compare, '--links-only'], 1);
    }
    const optional = JSON.parse(run(['doctor', '--no-optional', '--redact', '--json'], 1));
    assert.equal(optional.omitOptional, true);
    assert(optional.projects[0].findings.some(f => f.code === 'optional-lock'));
  }
  const preflight = JSON.parse(run(['doctor', '--redact', '--json']));
  assert.equal(preflight.projects[0].migration, true);
  const saved = JSON.parse(run(['backups', '--redact', '--measure', '--json']));
  assert.equal(saved.backups.length, 0);
  assert.deepEqual(snapshot(), before);
  if (revision >= 10) {
    const args = ['backups', '--redact', '--compare'];
    const empty = JSON.parse(run([...args, '--json']));
    assert.equal(empty.comparisonIssue, 'no-originals');
    const backup = mkdtempSync(join(project, '.n27-migration-private-'));
    mkdirSync(join(backup, 'node_modules'));
    for (const name of ['package.json', 'npm-lock.original']) writeFileSync(join(backup, name), '{}');
    linkSync(join(modules, 'a'), join(backup, 'node_modules', 'shared'));
    writeFileSync(join(backup, 'node_modules', 'old'), 'hello');
    const retained = snapshot();
    const measured = JSON.parse(run([...args, '--json']));
    assert.equal(measured.backups[0].integrity, 'unverified');
    assert.equal(measured.originals.uniqueFileBytes, '9');
    assert.equal(measured.comparison.onlyActiveBytes, '4');
    assert.equal(measured.comparison.sharedBytes, '4');
    assert.equal(measured.comparison.onlyBackupBytes, '5');
    assert.equal(measured.comparison.combinedUniqueFileBytes, '13');
    assert.match(run(args), /13 B combined/);
    assert.deepEqual(snapshot(), retained);
  }
  if (revision >= 18) {
    const excluded = join(project, 'private-project');
    mkdirSync(excluded);
    writeFileSync(join(excluded, 'package.json'), '{}');
    const report = JSON.parse(run(['scan', '.', '--exclude', 'private-project', '--measure', '--json']));
    assert.equal(report.projects.length, 1);
    assert(report.skipped.excluded >= 2);
    run(['scan', '.', '--exclude', 'private-project/missing'], 1);
  }
}
