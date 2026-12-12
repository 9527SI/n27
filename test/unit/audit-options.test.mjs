import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { link, lstat, mkdir, rmdir, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { audit } from '../../src/audit/index.mjs';
import { screenLargeFiles } from '../../src/audit/candidates.mjs';
import { digest, digestSample } from '../../src/audit/digest.mjs';
import { parseAuditArgs, printAudit } from '../../src/cli/audit.mjs';
import { checkBudgets, checkFolders } from '../../src/audit/budget.mjs';
import { createScratch } from '../../src/scratch.mjs';

const cli = fileURLToPath(new URL('../../bin/n27.mjs', import.meta.url));
const cliAudit = (...args) => spawnSync(process.execPath, [cli, 'audit', ...args], { encoding: 'utf8' });

async function setup(t) {
  const { path: dir, cleanup } = createScratch('n27-scan-');
  t.after(cleanup);
  const roots = ['alpha-private', 'beta-private'].map(s => join(dir, s));
  const [a, b] = roots.map(s => join(s, 'node_modules'));
  for (const d of [a, b]) await mkdir(d, { recursive: true });
  return { dir, roots, a, b };
}

test('a folder expectation checks each physical project even for empty packages and repeated roots', async t => {
  const { roots, a, b } = await setup(t);
  const pkg = '@private/tool';
  const run = (rule, ...options) => cliAudit('--package', pkg, '--expect-folder', rule, '--links-only',
    '--redact', ...options, ...roots, roots[0]);
  const empty = run('absent', '--json');
  assert.equal(empty.status, 0, empty.stderr);
  assert.equal(JSON.parse(empty.stdout).matchedFolders, 0);
  const required = run('present', '--json');
  assert.equal(required.status, 2);
  assert.equal(required.stdout, empty.stdout);
  assert.match(required.stderr, /2 of 2/);
  await mkdir(join(a, pkg), { recursive: true });
  await mkdir(join(a, 'sub/node_modules', pkg), { recursive: true });
  await mkdir(join(b, '@private'));
  await symlink(join(a, pkg), join(b, pkg), process.platform === 'win32' ? 'junction' : 'dir');
  const partial = run('present', '--json', '--max-unique-file-bytes', '0');
  const json = JSON.parse(partial.stdout);
  assert.equal(json.matchedFolders, 2);
  assert.deepEqual(json.projects.map(p => p.matchedFolders), [2, 0]);
  assert.equal(json.uniqueFileBytes, '0');
  assert.equal(partial.status, 2);
  assert.match(partial.stderr, /1 of 2.*project-2/);
  assert.doesNotMatch(partial.stderr + partial.stdout, /private|n27-scan/);
  const forbidden = run('absent', '--html');
  assert.equal(forbidden.status, 2);
  assert.match(forbidden.stderr, /1 of 2.*project-1/);
  assert.match(forbidden.stdout, /class="status over"/);
  assert.doesNotMatch(forbidden.stdout + forbidden.stderr, /private|n27-scan/);
  await mkdir(join(b, '.pnpm/other/node_modules', pkg), { recursive: true });
  const pass = run('present', '--html');
  assert.equal(pass.status, 0, pass.stderr);
  assert.doesNotMatch(pass.stdout, /class="status over"/);
  assert.match(pass.stdout, /class="status"/);
  await writeFile(join(a, pkg, 'index.cjs'), 'hello');
  const both = run('absent', '--max-unique-file-bytes', '0');
  assert.equal(both.status, 2);
  assert.match(both.stderr, /5 > 0/);
  assert.match(both.stderr, /2 of 2/);
});

test('folder checks count every failure but bound the list of numbered examples', () => {
  const projects = Array.from({ length: 24 }, (_, i) => ({ matchedFolders: i % 2 }));
  const report = { projects, matchedFolders: 12 };
  const failures = checkFolders(report, 'present');
  assert.equal(failures.count, 12);
  assert.match(failures.examples, /^project-1, project-3, .*project-19 …$/);
  assert.doesNotMatch(failures.examples, /project-21/);
  assert.throws(() => checkFolders({ ...report, projects: [] }, 'absent'), /requires a project/);
  projects[23].matchedFolders = null;
  assert.throws(() => checkFolders(report, 'absent'), /Missing folder/);
});

test('folder checks reject missing filters, unknown rules and duplicate flags before scanning', () => {
  const flag = '--expect-folder';
  for (const args of [[flag, 'present'], ['--package', 'pkg', flag], ['--package', 'pkg', flag, 'Present'],
    ['--package', 'pkg', flag, 'any'], [flag, 'present', '--package', 'pkg', flag, 'absent']]) {
    assert.throws(() => parseAuditArgs(args), /--expect-folder/);
  }
  const args = parseAuditArgs([flag, 'present', '--package', 'pkg', '--', flag]);
  assert.equal(args.expectFolder, 'present');
  assert.deepEqual(args.paths, [flag]);
});

test('ranks duplicate groups by extra bytes and excludes already shared links', async t => {
  const { roots, a, b } = await setup(t);
  await writeFile(join(a, 'large'), '12345');
  await writeFile(join(b, 'large'), '12345');
  await writeFile(join(b, 'different'), 'abcde');
  await link(join(a, 'large'), join(b, 'shared'));
  for (const path of [join(a, 'x'), join(a, 'y'), join(b, 'z')]) await writeFile(path, '123');
  const report = await audit(roots, { top: 2 });
  assert.equal(report.sameVolumeDuplicateBytes, '11');
  assert.equal(report.hardlinkReuseBytes, '5');
  assert.deepEqual(report.topDuplicates, [
    { fileBytes: '3', duplicateBytes: '6', copies: 3, example: 'project-1/node_modules/x' },
    { fileBytes: '5', duplicateBytes: '5', copies: 2, example: 'project-1/node_modules/large' },
  ]);
  const smaller = await audit(roots, { top: 1 });
  assert.deepEqual(smaller.topDuplicates, report.topDuplicates.slice(0, 1));
  assert.equal(smaller.sameVolumeDuplicateBytes, report.sameVolumeDuplicateBytes);
  assert.match(printAudit(report), /6 B extra across 3/);
});

test('links-only skips content comparison, including for files larger than a hash buffer', async t => {
  const { roots, a, b } = await setup(t);
  const bytes = Buffer.alloc(270000, 7);
  await writeFile(join(a, 'big'), bytes);
  await writeFile(join(b, 'big'), bytes);
  bytes[bytes.length - 1]++;
  await writeFile(join(b, 'other'), bytes);
  await link(join(a, 'big'), join(b, 'big-link'));
  const fast = await audit(roots, { linksOnly: true });
  const full = await audit(roots);
  assert.equal(full.sameVolumeDuplicateBytes, '270000');
  assert.deepEqual(fast, { ...full, sameVolumeDuplicateBytes: null });
  assert.match(printAudit(fast), /skipped/);
  assert.equal(fast.hardlinkReuseBytes, '270000');
});

test('redacted output hides project and file names on success and failure', async t => {
  const { roots, a, b } = await setup(t);
  for (const dir of [a, b]) await writeFile(join(dir, 'private-lib'), '1234');
  const run = cliAudit(roots[0], '--top', '2', '--redact', roots[1], '--json');
  assert.equal(run.status, 0, run.stderr);
  assert.doesNotMatch(run.stdout, /private|n27-scan/);
  const report = JSON.parse(run.stdout);
  assert.deepEqual(report.projects.map(p => p.root), ['project-1', 'project-2']);
  assert.deepEqual(report.topDuplicates, [{ fileBytes: '4', duplicateBytes: '4', copies: 2 }]);
  const fail = cliAudit('--redact', join(a, 'private-missing'));
  assert.equal(fail.status, 1);
  assert.doesNotMatch(fail.stderr, /private|n27-scan/);
  assert.match(fail.stderr, /Audit failed/);
});

test('rejects overlapping roots and linked node_modules, deduplicates project aliases', async t => {
  const { roots, a, b, dir } = await setup(t);
  const nested = join(a, 'nested');
  await mkdir(join(nested, 'node_modules'), { recursive: true });
  await assert.rejects(audit([roots[0], nested]), /overlap/);
  await assert.rejects(audit([nested, roots[0]]), /overlap/);
  const kind = process.platform === 'win32' ? 'junction' : 'dir';
  const alias = join(dir, 'alias');
  await symlink(roots[0], alias, kind);
  assert.equal((await audit([roots[0], alias])).projects.length, 1);
  await rmdir(b);
  await symlink(a, b, kind);
  await assert.rejects(audit([roots[1]]), /physical node_modules/);
});

test('audit flags can follow paths and reject incompatible or unbounded requests', () => {
  for (const value of ['1.1', '0', '101', '-1', '1e1', '2junk', undefined]) {
    assert.throws(() => parseAuditArgs(['--top', value]), /integer/);
  }
  assert.throws(() => parseAuditArgs(['--top', '5', '--links-only']), /full audit/);
  assert.throws(() => parseAuditArgs(['--delete']), /Usage/);
  assert.deepEqual(parseAuditArgs(['a', '--json', '--', '-b']).paths, ['a', '-b']);
});

test('file-ID budgets count hard links once and distinguish skipped hashing from zero', async t => {
  const { roots, a, b } = await setup(t);
  await writeFile(join(a, 'private'), 'abc');
  await link(join(a, 'private'), join(b, 'alias'));
  await writeFile(join(b, 'copy'), 'abc');
  const flag = '--max-unique-file-bytes';
  const run = (...args) => cliAudit('--redact', '--json', ...roots, ...args);
  const exact = run('--links-only', flag, '6');
  assert.equal(exact.status, 0, exact.stderr);
  const result = JSON.parse(exact.stdout);
  assert.equal(result.logicalBytes, '9');
  assert.equal(result.uniqueFileBytes, '6');
  assert.equal(result.sameVolumeDuplicateBytes, null);
  const over = run(flag, '5', '--links-only');
  assert.equal(over.status, 2);
  assert.equal(over.stdout, exact.stdout);
  assert.match(over.stderr, /6 > 5/);
  assert.doesNotMatch(over.stderr, /private|n27-scan/);
  const both = run(flag, '0', '--max-duplicate-bytes', '0');
  assert.equal(both.status, 2);
  assert.match(both.stderr, /3 > 0/);
  assert.match(both.stderr, /6 > 0/);
  const filtered = run(flag, '0', '--package', 'absent', '--links-only');
  assert.equal(filtered.status, 0);
  assert.equal(JSON.parse(filtered.stdout).matchedFolders, 0);
  for (const value of ['', '01', '1.1', '-1', '1KiB', '1e9', '9'.repeat(31), undefined]) {
    assert.throws(() => parseAuditArgs([flag, value]), /nonnegative/);
  }
  assert.throws(() => parseAuditArgs([flag, '0', flag, '1']), /once/);
  assert.throws(() => checkBudgets(result, { limit: 0n }), /full audit/);
  const large = { uniqueFileBytes: '9007199254740993', sameVolumeDuplicateBytes: '0' };
  assert.deepEqual(checkBudgets(large, { uniqueLimit: 9007199254740992n, limit: 0n }),
    { unique: true, duplicate: false, combined: false, storeCopies: false, over: true });
  assert.throws(() => checkBudgets(large, { combinedLimit: 0n }), /store measurement/);
  large.store = { combinedUniqueFileBytes: '9007199254740993' };
  assert.deepEqual(checkBudgets(large, { combinedLimit: 9007199254740992n }),
    { unique: false, duplicate: false, combined: true, storeCopies: false, over: true });
});

test('audit distinguishes duplicate budget overruns from scan failures and preserves JSON', async t => {
  const { roots, a, b } = await setup(t);
  await writeFile(join(a, 'private'), 'aaa');
  await writeFile(join(b, 'private'), 'aaa');
  const limit = '--max-duplicate-bytes';
  const run = value => cliAudit('--json', '--redact', ...roots, limit, value);
  const exact = run('3'), exceeded = run('2');
  assert.equal(exact.status, 0, exact.stderr);
  assert.equal(exceeded.status, 2);
  assert.equal(exceeded.stdout, exact.stdout);
  assert.equal(JSON.parse(exceeded.stdout).sameVolumeDuplicateBytes, '3');
  assert.match(exceeded.stderr, /3 > 2/);
  assert.doesNotMatch(exceeded.stderr, /private/);
  assert.equal(cliAudit('--redact', roots[0], limit, '0').status, 0);
  assert.equal(parseAuditArgs([limit, '9007199254740993']).limit, 9007199254740993n);
  for (const value of ['', undefined, '1e3', '01', '1MiB', '-1', '1.1', '9'.repeat(31)]) {
    assert.throws(() => parseAuditArgs([limit, value]), /nonnegative/);
  }
  assert.throws(() => parseAuditArgs([limit, '0', limit, '2']), /once/);
  assert.throws(() => parseAuditArgs([limit, '0', '--links-only']), /full audit/);
});

test('parallel scans rank ties and hardlink aliases deterministically', async t => {
  const { roots, a, b } = await setup(t);
  const original = join(a, 'z', 'linked');
  for (const folder of ['a', 'b', 'c', 'z']) await mkdir(join(a, folder));
  await writeFile(original, 'duplicate');
  await link(original, join(a, 'a', 'linked'));
  await writeFile(join(b, 'copy'), 'duplicate');
  const expected = [{ fileBytes: '9', duplicateBytes: '9', copies: 2, example: 'project-1/node_modules/a/linked' }];
  for (let i = 0; i < 16; i++) {
    const name = 'group-' + String(i).padStart(2, '0');
    const data = Buffer.alloc(2 + i % 4, i);
    const copies = 2 + i % 5;
    const dir = join(a, i % 2 ? 'b' : 'c');
    for (let j = 0; j < copies; j++) await writeFile(join(dir, name + '-' + j), data);
    expected.push({
      fileBytes: String(data.length), duplicateBytes: String(data.length * (copies - 1)), copies,
      example: 'project-1/node_modules/' + (i % 2 ? 'b' : 'c') + '/' + name + '-0',
    });
  }
  expected.sort((x, y) => Number(y.duplicateBytes) - Number(x.duplicateBytes) || (x.example < y.example ? -1 : 1));
  for (const top of [3, 10, 100, 3]) {
    const result = await audit(roots, { top });
    assert.deepEqual(result.topDuplicates, expected.slice(0, top));
    assert.equal(result.hardlinkReuseBytes, '9');
    assert.equal(result.sameVolumeDuplicateBytes, String(expected.reduce((sum, group) => sum + Number(group.duplicateBytes), 0)));
  }
});

test('large-file screening preserves full SHA-256 proof, stable rankings and exact links across projects', async t => {
  const { roots, a, b } = await setup(t);
  const size = 1024 * 1024;
  const data = Buffer.alloc(size, 73);
  const [first, second] = [a, b].map(p => join(p, 'package'));
  for (const dir of [first, second]) await mkdir(dir);
  for (const dir of [first, second]) await writeFile(join(dir, 'same'), data);
  await link(join(first, 'same'), join(first, 'alias'));
  data[size - 1]++;
  await writeFile(join(first, 'different-tail'), data);
  data[0]++;
  for (const dir of [first, second]) await writeFile(join(dir, 'another'), data);
  await writeFile(join(second, 'third'), data);
  // The first mismatch occurs exactly beyond the opening sample.
  data[8192]++;
  await writeFile(join(second, 'same-prefix'), data);
  data[0]++;
  await writeFile(join(second, 'distinct'), data);
  // A small group shares the first 16 KiB but must stay separate by length.
  for (const dir of [first, second]) await writeFile(join(dir, 'shorter'), data.subarray(0, size - 1));

  const fast = await audit(roots, { linksOnly: true });
  assert.equal(fast.hardlinkReuseBytes, String(size));
  const report = await audit(roots, { top: 10, topPackages: 3 });
  assert.equal(report.logicalBytes, String(11 * size - 2));
  assert.equal(report.uniqueFileBytes, String(10 * size - 2));
  assert.equal(report.sameVolumeDuplicateBytes, String(4 * size - 1));
  assert.deepEqual(report.topDuplicates.map(g => [g.example, g.copies, g.duplicateBytes]), [
    ['project-1/node_modules/package/another', 3, String(size * 2)],
    ['project-1/node_modules/package/alias', 2, String(size)],
    ['project-1/node_modules/package/shorter', 2, String(size - 1)],
  ]);
  assert.deepEqual(report.topPackages, [{
    name: 'package', duplicateBytes: String(4 * size - 1), duplicateGroups: 3, extraFiles: 4,
  }]);
  const reversed = await audit([...roots].reverse(), { redact: true });
  assert.equal(reversed.sameVolumeDuplicateBytes, report.sameVolumeDuplicateBytes);
});

test('screening checks three windows, retains original snapshots and closes files before cancellation', async t => {
  const { a, b } = await setup(t);
  const data = Buffer.alloc(1048576, 7);
  const buffers = [Buffer.alloc(32768), Buffer.alloc(7777), Buffer.alloc(1301)];
  async function snapshot(path) {
    await writeFile(path, data);
    return { path, ...await lstat(path, { bigint: true }) };
  }
  const first = await snapshot(join(a, 'original'));
  data[8192]++;
  data[data.length - 8193]++;
  const sameHeader = await snapshot(join(b, 'middle'));
  data[8191]++;
  const differentStart = await snapshot(join(b, 'first-block'));
  data[8191]--;
  data[data.length / 2 - 2048]++;
  const differentMiddle = await snapshot(join(b, 'center-block'));
  data[data.length / 2 - 2048]--;
  data[data.length - 8192]++;
  const different = await snapshot(join(b, 'last-block'));
  const small = [{ size: 1048575n }, { size: 1048575n }];
  const groups = [[first, different, differentStart, differentMiddle, sameHeader], small];
  await screenLargeFiles(groups, buffers);
  assert.equal(groups.length, 2);
  assert.equal(groups[0], small);
  assert.deepEqual(new Set(groups[1]), new Set([first, sameHeader]));
  const sampleHash = bytes => {
    const middle = Math.floor(bytes.length / 2);
    return createHash('sha256').update(bytes.subarray(0, 8192))
      .update(bytes.subarray(middle - 2048, middle + 2048)).update(bytes.subarray(-8192)).digest('hex');
  };
  const expected = sampleHash(data);
  const odd = Buffer.alloc(data.length + 1);
  for (let i = 0; i < odd.length; i++) odd[i] = i % 251;
  const path = join(a, 'odd-length');
  await writeFile(path, odd);
  const oddFile = { path, ...await lstat(path, { bigint: true }) };
  for (const buffer of buffers) assert.equal(await digestSample(oddFile, buffer), sampleHash(odd));
  for (const buffer of buffers) assert.equal(await digestSample(different, buffer), expected);
  assert.notEqual(await digest(first, buffers[0]), await digest(sameHeader, buffers[0]));
  const controller = new AbortController();
  const reason = new Error('cancel candidate filtering');
  const pending = screenLargeFiles([[first, sameHeader, different]], buffers, controller.signal);
  controller.abort(reason);
  await assert.rejects(pending, error => error === reason);
  await writeFile(first.path, 'changed');
  await assert.rejects(digest(first, buffers[0]), /File changed/);
  await assert.rejects(screenLargeFiles([[sameHeader, first]], buffers), /File changed/);
  assert.equal(await digestSample(different, buffers[1]), expected);
});

test('per-package budgets cover every version, separate ownership gaps and keep full rankings', async t => {
  const { roots, a, b } = await setup(t);
  const first = join(a, '@private', 'lib');
  const second = join(b, '.pnpm', '@private+lib@2', 'node_modules', '@private', 'lib');
  const large = join(a, 'private-large');
  for (const path of [first, second, large]) await mkdir(path, { recursive: true });
  await writeFile(join(first, 'x'), 'code');
  await link(join(first, 'x'), join(second, 'alias'));
  await writeFile(join(second, 'x'), 'code');
  await writeFile(join(large, 'file'), '0123456789');
  // Ambiguous hard links and duplicate root files lack a single package owner.
  await writeFile(join(first, 'shared'), 'ab');
  await link(join(first, 'shared'), join(large, 'shared'));
  for (const dir of [a, b]) await writeFile(join(dir, 'metadata'), 'x');
  const run = (...args) => cliAudit(...args, '--redact', ...roots);
  const size = '--max-package-bytes', duplicates = '--max-package-duplicate-bytes';
  const exact = run(size, '10', duplicates, '4', '--json');
  assert.equal(exact.status, 0, exact.stderr);
  assert.doesNotMatch(exact.stdout, /private/);
  const report = JSON.parse(exact.stdout);
  assert.deepEqual(report.largestPackages, [{ files: 1, uniqueFileBytes: '10' }]);
  assert.equal(report.topPackages[0].duplicateBytes, '4');
  assert.equal(report.otherPackageUniqueFileBytes, '8');
  assert.equal(report.unattributedUniqueFileBytes, '4');
  assert.equal(report.unattributedDuplicateBytes, '1');
  assert.equal(report.sameVolumeDuplicateBytes, '5');
  assert.equal(report.uniqueFileBytes, '22');
  const over = run(size, '9', duplicates, '3', '--json');
  assert.equal(over.status, 2);
  assert.match(over.stderr, /Per-package file budget exceeded \(10 > 9\)/);
  assert.match(over.stderr, /Per-package duplicate budget exceeded \(4 > 3\)/);
  assert.deepEqual(JSON.parse(over.stdout), report);
  const expanded = run(size, '9', '--links-only', '--largest-packages', '5', '--json');
  assert.equal(expanded.status, 2);
  assert.equal(JSON.parse(expanded.stdout).largestPackages.length, 2);
  assert.equal(JSON.parse(expanded.stdout).sameVolumeDuplicateBytes, null);
  const html = run(size, '10', duplicates, '3', '--html');
  assert.equal(html.status, 2);
  assert.match(html.stdout, /File size limit per package/);
  assert.match(html.stdout, /Duplicate byte limit per package/);
  assert.doesNotMatch(html.stdout + html.stderr, /private/);
});

test('package limits require the right measurement and use exact byte arithmetic', async t => {
  const size = '--max-package-bytes', duplicates = '--max-package-duplicate-bytes';
  for (const flag of [size, duplicates]) {
    for (const value of ['', '-1', '2.5', '01', '1e4', '1'.repeat(31)]) {
      assert.throws(() => parseAuditArgs([flag, value]), /nonnegative/);
    }
    assert.throws(() => parseAuditArgs([flag, '0', flag, '1']), /once/);
    assert.throws(() => parseAuditArgs([flag, '1', '--package', 'lib']), /--package/);
  }
  assert.throws(() => parseAuditArgs([duplicates, '0', '--links-only']), /full audit/);
  assert.throws(() => checkBudgets({}, { packageLimit: 0n }), /ranking/);
  assert.throws(() => checkBudgets({}, { packageDuplicateLimit: 0n }), /ranking/);
  const value = '9007199254740993';
  const result = checkBudgets({ largestPackages: [{ uniqueFileBytes: value }], topPackages: [] },
    { packageLimit: BigInt(value) - 1n, packageDuplicateLimit: 0n });
  assert.equal(result.over, true);
  assert.deepEqual(result.packageSize, { bytes: value, over: true });
  assert.deepEqual(result.packageDuplicates, { bytes: '0', over: false });
  const { a, roots } = await setup(t);
  await writeFile(join(a, 'metadata'), 'outside');
  const empty = cliAudit(size, '0', duplicates, '0', '--json', '--redact', ...roots);
  assert.equal(empty.status, 0, empty.stderr);
  assert.equal(JSON.parse(empty.stdout).unattributedUniqueFileBytes, '7');
  const global = cliAudit(size, '0', '--max-unique-file-bytes', '6', '--json', '--redact', ...roots);
  assert.equal(global.status, 2);
  assert.match(global.stderr, /Unique file byte budget exceeded/);
});
