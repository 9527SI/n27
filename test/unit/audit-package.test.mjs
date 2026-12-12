import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { link, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { audit } from 'n27';
import { parseAuditArgs, printAudit } from '../../src/cli/audit.mjs';
import { PackageTotals } from '../../src/audit/packages.mjs';

const cli = fileURLToPath(new URL('../../bin/n27.mjs', import.meta.url));

async function fixture(t) {
  const tmp = await realpath(tmpdir());
  const root = await mkdtemp(join(tmp, 'n27-package-scan-'));
  t.after(async () => {
    assert.match(relative(tmp, await realpath(root)), /^n27-package-scan-[a-z0-9]+$/i);
    await rm(root, { recursive: true, force: true, maxRetries: 3 });
  });
  const projects = ['web', 'api'].map(name => join(root, name));
  const [a, b] = projects.map(dir => join(dir, 'node_modules'));
  const npm = join(a, 'typescript');
  const pnpm = join(b, '.pnpm', 'typescript@5.9.3', 'node_modules', 'typescript');
  const nested = join(a, 'outer', 'node_modules', 'typescript');
  const other = join(npm, 'node_modules', 'other');
  const scoped = join(b, '.pnpm', '@private+pkg@1', 'node_modules', '@private', 'pkg');
  for (const dir of [npm, pnpm, nested, other, scoped]) await mkdir(dir, { recursive: true });
  await writeFile(join(npm, 'index.js'), 'typescript');
  await link(join(npm, 'index.js'), join(pnpm, 'index.js'));
  await writeFile(join(nested, 'index.js'), 'typescript');
  await writeFile(join(other, 'index.js'), 'typescript');
  await writeFile(join(scoped, 'index.js'), 'only');
  await writeFile(join(scoped, 'copy.js'), 'only');
  await symlink(pnpm, join(b, 'typescript'), process.platform === 'win32' ? 'junction' : 'dir');
  return projects;
}

test('package audit counts npm, nested and virtual folders without counting links or child dependencies', async t => {
  const projects = await fixture(t);
  const result = await audit(projects, { package: 'typescript', top: 2 });
  assert.equal(result.matchedFolders, 3);
  assert.deepEqual(result.projects.map(p => p.matchedFolders), [2, 1]);
  assert.deepEqual(result.projects.map(p => p.files), [2, 1]);
  assert.equal(result.logicalBytes, '30');
  assert.equal(result.uniqueFileBytes, '20');
  assert.equal(result.hardlinkReuseBytes, '10');
  assert.equal(result.sameVolumeDuplicateBytes, '10');
  assert.equal(result.topDuplicates.length, 1);
  const empty = await audit(projects, { package: 'missing', linksOnly: true });
  assert.equal(empty.matchedFolders, 0);
  assert.equal(empty.logicalBytes, '0');
  assert.equal(empty.sameVolumeDuplicateBytes, null);
  const all = await audit(projects);
  assert(!('matchedFolders' in all));
  assert.equal(all.logicalBytes, '48');
});

test('package audit respects scoped names, CLI budgets and redaction', async t => {
  const projects = await fixture(t);
  const run = spawnSync(process.execPath, [cli, 'audit', '--package', '@private/pkg', '--redact',
    '--top', '1', '--max-duplicate-bytes', '3', '--json', ...projects], { encoding: 'utf8' });
  assert.equal(run.status, 2, run.stdout + run.stderr);
  assert.doesNotMatch(run.stdout + run.stderr, /private|n27-package-scan/);
  const result = JSON.parse(run.stdout);
  assert.equal(result.matchedFolders, 1);
  assert.equal(result.sameVolumeDuplicateBytes, '4');
  assert.equal(result.logicalBytes, '8');
  assert.deepEqual(result.projects.map(p => p.files), [0, 2]);
  for (const name of ['', '.', '../web', 'a/b', '@org/', '@org/package@2', '*.js', '--redact', 'a\\b', 7, null]) {
    await assert.rejects(audit(projects, { package: name }), /package name/);
  }
});

test('a ranking charges each same-volume content group to at most one physical package name', async t => {
  const projects = await fixture(t);
  const a = join(projects[0], 'node_modules');
  const b = join(projects[1], 'node_modules');
  const npm = join(a, 'typescript');
  const nested = join(a, 'outer', 'node_modules', 'typescript');
  const pnpm = join(b, '.pnpm', 'typescript@5.9.3', 'node_modules', 'typescript');
  for (const folder of [npm, nested, pnpm]) {
    await writeFile(join(folder, 'lib.js'), 'abcde');
    await writeFile(join(folder, 'shared-content.js'), 'abc');
  }
  // Include a hard link within a name, and another group with a cross-name alias.
  await link(join(pnpm, 'lib.js'), join(npm, 'lib-link.js'));
  await writeFile(join(npm, 'other.js'), 'cross!');
  await writeFile(join(nested, 'other.js'), 'cross!');
  await link(join(npm, 'other.js'), join(a, 'outer', 'other.js'));
  for (const root of [a, b]) {
    await writeFile(join(root, 'generated.js'), 'meta');
    await mkdir(join(root, '.bin'), { recursive: true });
    await writeFile(join(root, '.bin', 'cli'), 'shim');
  }
  // The original 10-byte duplicate has an additional independent copy under "other".
  const ordinary = await audit(projects, { top: 10 });
  for (const roots of [projects, [...projects].reverse()]) {
    const ranked = await audit(roots, { topPackages: 3, top: 10 });
    assert.equal(ranked.sameVolumeDuplicateBytes, ordinary.sameVolumeDuplicateBytes);
    assert.equal(ranked.hardlinkReuseBytes, ordinary.hardlinkReuseBytes);
    assert.deepEqual(ranked.topPackages, [
      { name: 'typescript', duplicateBytes: '16', duplicateGroups: 2, extraFiles: 4 },
      { name: '@private/pkg', duplicateBytes: '4', duplicateGroups: 1, extraFiles: 1 },
    ]);
    assert.equal(ranked.unattributedDuplicateBytes, '34');
    assert.equal(ranked.otherPackageDuplicateBytes, '0');
    assert.equal(ranked.sameVolumeDuplicateBytes, '54');
    assert.match(printAudit(ranked), /typescript  16 B/);
    if (roots === projects) assert.deepEqual(ranked.topDuplicates, ordinary.topDuplicates);
    const limited = await audit(roots, { topPackages: 1, redact: true });
    assert.deepEqual(limited.topPackages, [{ duplicateBytes: '16', duplicateGroups: 2, extraFiles: 4 }]);
    assert.equal(limited.otherPackageDuplicateBytes, '4');
    assert.equal(limited.unattributedDuplicateBytes, '34');
    assert.doesNotMatch(printAudit(limited) + JSON.stringify(limited), /typescript|@private|outer|n27-package-scan/);
  }
});

test('package ranking keeps ties stable, keeps totals exact above 2^53 and handles empty results', () => {
  const groups = new PackageTotals();
  assert.deepEqual(groups.report(2, 8n, true), {
    topPackages: [], otherPackageDuplicateBytes: '0', unattributedDuplicateBytes: '8',
  });
  const bytes = 9007199254740993n;
  groups.collect([{ owner: 'z', bytes, copies: 2 }, { owner: 'a', bytes, copies: 2 }]);
  groups.collect([{ owner: 'm', bytes: bytes + 1n, copies: 2 }]);
  const report = groups.report(2, bytes * 3n + 3n, false);
  assert.deepEqual(report.topPackages.map(p => p.name), ['m', 'a']);
  assert.equal(report.otherPackageDuplicateBytes, String(bytes));
  assert.equal(report.unattributedDuplicateBytes, '2');
});

test('package ranking CLI respects redaction and the complete duplicate budget', async t => {
  const projects = await fixture(t);
  const args = [cli, 'audit', '--json', '--redact', '--top-packages', '1', '--max-duplicate-bytes', '4'];
  const run = spawnSync(process.execPath, [...args, ...projects], { encoding: 'utf8' });
  assert.equal(run.status, 2, run.stderr);
  assert.doesNotMatch(run.stdout + run.stderr, /@private|typescript|n27-package-scan/);
  const result = JSON.parse(run.stdout);
  assert.equal(result.topPackages[0].duplicateBytes, '4');
  assert.equal(result.unattributedDuplicateBytes, '20');
  assert.equal(result.sameVolumeDuplicateBytes, '24');
  for (const n of [0, -1, '01', 'x', '1.2', 101, undefined]) {
    assert.throws(() => parseAuditArgs(['--top-packages', n]), /integer/);
  }
  for (const options of [{ linksOnly: true }, { package: 'typescript' }, { topPackages: -1 },
    { topPackages: '2' }, { topPackages: Infinity }, { topPackages: 101 }]) {
    await assert.rejects(audit(projects, { redact: true, topPackages: 3, ...options }), RangeError);
  }
  for (const flags of [['--top-packages', '1'], ['--package', 'typescript'], ['--links-only']]) {
    assert.throws(() => parseAuditArgs(['--top-packages', '2', ...flags]), /--top-packages/);
    assert.throws(() => parseAuditArgs([...flags, '--top-packages', '2']), /--top-packages/);
  }
});
