import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { link, lstat, mkdir, readFile, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { audit } from 'n27';
import { StoreCopies } from '../../src/audit/store-copies.mjs';
import { parseAuditArgs } from '../../src/cli/audit.mjs';
import { createScratch } from '../../src/scratch.mjs';

const cli = fileURLToPath(new URL('../../bin/n27.mjs', import.meta.url));
const kind = process.platform === 'win32' ? 'junction' : 'dir';
const sha = data => createHash('sha512').update(data).digest('hex');

async function setup(t) {
  const { path: root, cleanup } = createScratch('n27-blob-check-');
  t.after(cleanup);
  const store = join(root, 'private store', 'v10');
  const projects = ['first', 'second'].map(name => join(root, name));
  const [a, b] = projects.map(path => join(path, 'node_modules', 'private-pkg'));
  for (const path of [a, b, join(store, 'files'), join(store, 'index')]) await mkdir(path, { recursive: true });
  async function blob(data, { suffix = '', contents = data, base = 'files' } = {}) {
    const hash = sha(data);
    const dir = join(store, base, hash.slice(0, 2));
    await mkdir(dir, { recursive: true });
    const path = join(dir, hash.slice(2) + suffix);
    await writeFile(path, contents, { flag: 'wx' });
    return path;
  }
  const options = { includeStore: store, compareStore: true, redact: true };
  return { store, projects, a, b, blob, options };
}

test('a unique size skips project reads if already shared or absent from eligible store blobs', async t => {
  const { projects, a, blob, options } = await setup(t);
  const shared = await blob(Buffer.alloc(2 * 1024 * 1024, 37));
  await link(shared, join(a, 'already-in-store'));
  await writeFile(join(a, 'size-only-in-project'), 'project-only');
  await blob('project-only', { base: 'index' });
  await blob('project-only', { suffix: '-extra' });
  const reads = t.mock.method(StoreCopies.prototype, 'project');
  const report = await audit(projects, options);
  assert.equal(reads.mock.callCount(), 0);
  assert.equal(report.store.sharedBytes, '2097152');
  assert.deepEqual(report.store.separateCopies, { files: 0, bytes: '0' });

  await blob('project-only');
  const matched = await audit(projects, options);
  assert.equal(reads.mock.callCount(), 1);
  assert.deepEqual(matched.store.separateCopies, { files: 1, bytes: '12' });
});

test('concurrent store variants use one deferred project read and honor a later shared ID', async t => {
  const { store, a, blob } = await setup(t);
  const name = join(a, 'script');
  await writeFile(name, 'payload');
  const files = await Promise.all([blob('payload'), blob('payload', { suffix: '-exec' })]);
  const snapshots = await Promise.all(files.map(path => lstat(path, { bigint: true })));
  for (const shared of [false, true]) {
    const check = new StoreCopies();
    const row = { separate: 0n };
    const file = { path: name, ...await lstat(name, { bigint: true }), attribution: { row } };
    check.defer(file);
    const reads = t.mock.method(check, 'project');
    const jobs = files.map((path, i) => check.candidate(join(store, 'files'), path, snapshots[i]));
    if (shared) check.shared(file);
    await Promise.all(jobs);
    assert.equal(reads.mock.callCount(), 1);
    assert.deepEqual(await check.report(), shared ? { files: 0, bytes: '0' } : { files: 1, bytes: '7' });
    assert.equal(row.separate, shared ? 0n : 7n);
  }
});

test('a deferred read rejects a changed project, respects abort and ignores another volume', async t => {
  const { store, a, blob } = await setup(t);
  const path = join(a, 'file');
  const entry = await blob('before');
  const snapshot = await lstat(entry, { bigint: true });
  const folder = join(store, 'files');
  await writeFile(path, 'before');
  const file = { path, ...await lstat(path, { bigint: true }) };
  const check = new StoreCopies();
  check.defer(file);
  assert.equal(check.candidate(folder, entry, { ...snapshot, dev: snapshot.dev + 1n }), undefined);
  const cancelled = new StoreCopies();
  cancelled.defer({ ...file });
  await assert.rejects(cancelled.candidate(folder, entry, snapshot, AbortSignal.abort()), { name: 'AbortError' });
  await writeFile(path, 'after change');
  await assert.rejects(check.candidate(folder, entry, snapshot), /changed during audit/);
});

test('one project can have no internal duplicates and still have separate copies in the store', async t => {
  const { projects, a, blob, options } = await setup(t);
  const sample = Buffer.alloc(1024 * 1024 + 19, 21);
  const path = await blob(sample, { suffix: '-exec' });
  await writeFile(join(a, 'large'), sample);
  await link(join(a, 'large'), join(a, 'alias'));
  await writeFile(join(a, 'script'), 'hello');
  await blob('hello');
  await blob('hello', { suffix: '-exec' });
  await writeFile(join(a, 'empty'), '');
  await blob('');
  const check = await audit(projects, options);
  const baseline = await audit(projects, { ...options, compareStore: false });
  assert.equal(check.sameVolumeDuplicateBytes, '0');
  assert.equal(check.store.sharedBytes, '0');
  assert.deepEqual(check.store.separateCopies, { files: 2, bytes: String(sample.length + 5) });
  assert.deepEqual(check, { ...baseline, store: { ...baseline.store, separateCopies: check.store.separateCopies } });
  assert.doesNotMatch(JSON.stringify(check), /private|n27-blob-check|[0-9a-f]{32}/);
  assert.deepEqual(await readFile(path), sample);
});

test('each matching project file ID counts once and linked IDs never count as separate', async t => {
  const { projects, a, b, blob, options } = await setup(t);
  const path = await blob('alpha');
  await link(path, join(a, 'already-shared'));
  await link(path, join(b, 'also-shared'));
  await link(path, join(options.includeStore, 'index', 'alias'));
  await writeFile(join(a, 'new'), 'alpha');
  await link(join(a, 'new'), join(b, 'same'));
  await writeFile(join(b, 'extra'), 'alpha');
  await mkdir(join(a, 'node_modules/other'), { recursive: true });
  await writeFile(join(a, 'node_modules/other', 'extra'), 'alpha');
  for (const paths of [projects, projects.toReversed()]) {
    const settings = { ...options, top: 5, topPackages: 3, largestPackages: 4, linkScope: true, projectSharing: true };
    const check = await audit(paths, settings);
    const baseline = await audit(paths, { ...settings, compareStore: false });
    assert.deepEqual(check.store.separateCopies, { files: 3, bytes: '15' });
    assert.equal(check.store.sharedBytes, '5');
    assert.equal(check.sameVolumeDuplicateBytes, '15');
    assert.deepEqual(check, {
      ...baseline, store: { ...baseline.store, separateCopies: check.store.separateCopies },
      largestPackages: [
        { ...baseline.largestPackages[0], storeCopyBytes: '10' },
        { ...baseline.largestPackages[1], storeCopyBytes: '5' },
      ],
      otherPackageStoreCopyBytes: '0', unattributedStoreCopyBytes: '0',
    });
    const one = await audit(paths, { ...options, package: 'private-pkg' });
    assert.deepEqual(one.store.separateCopies, { files: 2, bytes: '10' });
    assert.equal(one.matchedFolders, 2);
    const empty = await audit(paths, { ...options, package: 'missing' });
    assert.deepEqual(empty.store.separateCopies, { files: 0, bytes: '0' });
  }
});

test('a digest-shaped name alone, metadata and linked store shards are never evidence', async t => {
  const { projects, a, blob, store, options } = await setup(t);
  for (const value of ['wrong', 'index', 'link', 'suffix', 'same size']) await writeFile(join(a, value), value);
  await blob('wrong', { contents: 'other' });
  await blob('index', { base: 'index' });
  await blob('suffix', { suffix: '-extra' });
  await blob('same size', { contents: 'partial' });
  const hash = sha('link');
  const external = join(store, 'ignored');
  await mkdir(external);
  await writeFile(join(external, hash.slice(2)), 'link');
  await symlink(external, join(store, 'files', hash.slice(0, 2)), kind);
  const check = await audit(projects, options);
  assert.deepEqual(check.store.separateCopies, { files: 0, bytes: '0' });
  await blob('wrong', { suffix: '-exec' });
  assert.deepEqual((await audit(projects, options)).store.separateCopies, { files: 1, bytes: '5' });
});

test('store matches respect device identity and reject files replaced after discovery', async t => {
  const { a, store, blob } = await setup(t);
  const name = join(a, 'payload'), file = await blob('payload');
  await writeFile(name, 'payload');
  const project = { path: name, ...await lstat(name, { bigint: true }) };
  const source = join(store, 'files');
  const snapshot = await lstat(file, { bigint: true });
  const other = new StoreCopies(), local = new StoreCopies();
  for (const check of [other, local]) await check.project({ ...project }, Buffer.alloc(128));
  other.candidate(source, file, { ...snapshot, dev: snapshot.dev + 1n });
  other.candidate(source, file, { ...snapshot, ino: 0n });
  local.candidate(source, file, snapshot);
  await writeFile(file, 'changed contents');
  assert.deepEqual(await other.report(), { files: 0, bytes: '0' });
  await assert.rejects(local.report(), /changed during audit/);
});

test('store content comparison always requires an explicit store and full audit', async t => {
  const { projects, store, options } = await setup(t);
  const flag = '--compare-store';
  for (const args of [[flag], [flag, '--include-store', store, '--links-only'], [flag, flag, '--include-store', store]]) {
    assert.throws(() => parseAuditArgs(args), /--compare-store/);
  }
  await assert.rejects(audit(projects, { compareStore: 'yes' }), /compareStore/);
  await assert.rejects(audit(projects, { compareStore: true, redact: true }), /includeStore/);
  await assert.rejects(audit(projects, { ...options, linksOnly: true }), /linksOnly/);
  await assert.rejects(audit(projects, { ...options, signal: AbortSignal.abort() }), { name: 'AbortError' });
});

test('the CLI keeps redaction, HTML and project budgets separate from store copies', async t => {
  const { projects, store, a, blob } = await setup(t);
  await writeFile(join(a, 'local'), 'abcd');
  await blob('abcd');
  const run = (...args) => {
    const result = spawnSync(process.execPath, [cli, 'audit', '--include-store', store, '--compare-store',
      '--package', 'private-pkg', '--redact', '--max-duplicate-bytes', '0', ...args, ...projects],
    { encoding: 'utf8', env: { ...process.env, N27_LANG: 'en' } });
    assert.doesNotMatch(result.stdout + result.stderr, /private|n27-blob-check|[0-9a-f]{64}/);
    return result;
  };
  const json = run('--json');
  assert.equal(json.status, 0, json.stderr);
  assert.deepEqual(JSON.parse(json.stdout).store.separateCopies, { files: 1, bytes: '4' });
  const flag = '--max-store-copy-bytes';
  const exact = run('--json', flag, '4');
  assert.equal(exact.status, 0, exact.stderr);
  assert.equal(exact.stdout, json.stdout);
  const strict = run('--json', flag, '0');
  assert.equal(strict.status, 2);
  assert.equal(strict.stdout, json.stdout);
  assert.match(strict.stderr, /4 > 0/);
  const both = run('--html', flag, '3', '--max-unique-file-bytes', '2');
  assert.equal(both.status, 2);
  assert.equal(both.stdout.match(/class="status over"/g).length, 2);
  assert.throws(() => parseAuditArgs(['--include-store', store, flag, '0']), /--compare-store/);
  assert.equal(run(flag, '0', flag, '0').status, 1);
  assert.equal(run(flag, '-1').status, 1);
  const limited = run('--json', '--max-combined-bytes', '7');
  assert.equal(limited.status, 2);
  assert.equal(limited.stdout, json.stdout);
  assert.match(run().stdout, /Separate project copies.*1.*4 B/);
  assert.match(run('--html').stdout, /Separate project copies/);
});

test('store copies split by physical owner, cutoff and ambiguous aliases without extra hashes', async t => {
  const { projects, a, b, blob, store, options } = await setup(t);
  const other = join(b, 'node_modules', '@scope', 'small');
  await mkdir(other, { recursive: true });
  await blob('equal');
  await blob('equal', { suffix: '-exec' });
  await blob('unique');
  await blob('same contents');
  await blob('local', { contents: 'wrong' });
  await writeFile(join(a, 'one'), 'equal');
  await writeFile(join(other, 'two'), 'equal');
  await writeFile(join(b, 'three'), 'unique');
  await writeFile(join(a, 'mismatch'), 'local');
  await writeFile(join(a, 'ambiguous'), 'equal');
  await link(join(a, 'ambiguous'), join(other, 'alias'));
  await writeFile(join(a, '..', '.unknown'), 'same contents');
  // The store walk finds this ID in the index only after seeing a valid
  // content match in files/. Do not charge it as a separate copy too.
  await writeFile(join(a, 'shared'), 'equal');
  await link(join(a, 'shared'), join(store, 'index', 'record'));
  for (const paths of [projects, projects.toReversed()]) {
    const measure = async (largestPackages, redact) => {
      let bytes;
      const report = await audit(paths, { ...options, largestPackages, redact, onProgress(e) { bytes = e.contentBytesRead; } });
      assert.deepEqual(report.store.separateCopies, { files: 5, bytes: '34' });
      return { report, bytes };
    };
    const { bytes } = await measure(0, true);
    assert(BigInt(bytes) > 0n);
    const ranked = await measure(1, false);
    assert.equal(ranked.bytes, bytes);
    assert.deepEqual(ranked.report.largestPackages, [
      { name: 'private-pkg', files: 4, uniqueFileBytes: '21', storeSharedBytes: '5', storeCopyBytes: '11' },
    ]);
    assert.equal(ranked.report.otherPackageStoreCopyBytes, '5');
    assert.equal(ranked.report.unattributedStoreCopyBytes, '18');
    const all = await measure(4, true);
    assert.equal(all.bytes, bytes);
    assert.deepEqual(all.report.largestPackages.map(row => row.storeCopyBytes), ['11', '5']);
    assert.equal(all.report.otherPackageStoreCopyBytes, '0');
    assert.equal(all.report.unattributedStoreCopyBytes, '18');
    assert.doesNotMatch(JSON.stringify(all.report), /private|n27-blob-check|@scope|\.unknown|[0-9a-f]{32}/);
  }
  const run = (...args) => spawnSync(process.execPath, [cli, 'audit', '--include-store', store,
    '--compare-store', '--largest-packages', '1', ...args, ...projects], { encoding: 'utf8', windowsHide: true });
  const cliResult = run();
  assert.equal(cliResult.status, 0, cliResult.stderr);
  assert.match(cliResult.stdout, /private-pkg.*also in store: 5 B.*separate store copies: 11 B/);
  assert.match(cliResult.stdout, /Other packages.*separate store copies: 5 B/);
  assert.match(cliResult.stdout, /Mixed or unknown names.*separate store copies: 18 B/);
  const redacted = run('--redact');
  assert.equal(redacted.status, 0);
  assert.doesNotMatch(redacted.stdout, /private|n27-blob-check|@scope|\.unknown/);
});
