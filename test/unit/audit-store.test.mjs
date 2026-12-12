import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { link, mkdir, readdir, symlink, utimes, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { shortPaths } from '../../scripts/fixture-windows.mjs';
import { audit } from '@9527si/n27';
import { parseAuditArgs } from '../../src/cli/audit.mjs';
import { createScratch } from '../../src/scratch.mjs';

const cli = fileURLToPath(new URL('../../bin/n27.mjs', import.meta.url));
const kind = process.platform === 'win32' ? 'junction' : 'dir';

async function fixture(t) {
  const { path: base, cleanup } = createScratch('n27-store-audit-');
  t.after(cleanup);
  const roots = ['web', 'api'].map(name => join(base, name));
  const [a, b] = roots.map(root => join(root, 'node_modules', 'private-pkg'));
  const store = join(base, 'private store');
  const version = join(store, 'v10');
  const files = join(version, 'files', 'ab');
  const index = join(version, 'index');
  const projects = join(version, 'projects');
  for (const root of [a, b, files, index, projects]) await mkdir(root, { recursive: true });
  const shared = join(files, 'shared');
  await writeFile(shared, 'abcde');
  await link(shared, join(a, 'a'));
  await link(shared, join(b, 'b'));
  await link(shared, join(files, 'alias'));
  await writeFile(join(a, 'copy'), 'abcde');
  await writeFile(join(index, 'manifest'), 'index!');
  await link(join(index, 'manifest'), join(projects, 'linked-in-store'));
  await writeFile(join(projects, 'project'), '123');
  // These paths must stay out of both selections.
  await writeFile(join(version, 'ignored'), 'ignored');
  await writeFile(join(store, 'parent'), 'ignored');
  await symlink(a, join(index, 'linked-project'), kind);
  return { base, store, roots, version, files, index, projects };
}

test('a metadata-only store scan detects a changed timestamp on a project alias', async t => {
  const { roots, store, files } = await fixture(t);
  const target = join(files, 'shared');
  const options = { linksOnly: true, includeStore: store };
  const before = await audit(roots, options);
  await assert.rejects(audit(roots, {
    ...options,
    async onProgress({ phase }) {
      if (phase === 'store') await utimes(target, 946684800, 946684800);
    },
  }), /Hard links changed/);
  // A new, consistent measurement can still count the shared ID.
  assert.deepEqual(await audit(roots, options), before);
});

test('a store scan counts internal aliases and overlap with projects only once', async t => {
  const { roots, store, version } = await fixture(t);
  const options = { linkScope: true, projectSharing: true, top: 3, topPackages: 2, largestPackages: 3, redact: true };
  const baseline = await audit(roots, options);
  assert.deepEqual(baseline.largestPackages, [{ files: 2, uniqueFileBytes: '10' }]);
  assert.equal(baseline.logicalBytes, '15');
  assert.equal(baseline.uniqueFileBytes, '10');
  assert.equal(baseline.sameVolumeDuplicateBytes, '5');
  assert.equal(baseline.linkScope.alsoOutside.bytes, '5');
  const expected = {
    files: 5, logicalBytes: '25', uniqueFileBytes: '14',
    sharedFiles: 1, sharedBytes: '5', combinedUniqueFileBytes: '19',
  };
  for (const input of [store, version]) {
    const report = await audit(roots, { ...options, includeStore: input });
    assert.deepEqual(report, {
      ...baseline, store: expected,
      projects: baseline.projects.map(p => ({ ...p, sharing: { ...p.sharing, onlyHereStoreSharedBytes: '0' } })),
      sharedAcrossProjects: { ...baseline.sharedAcrossProjects, storeSharedBytes: '5' },
      largestPackages: [{ files: 2, uniqueFileBytes: '10', storeSharedBytes: '5' }],
      otherPackageStoreSharedBytes: '0', unattributedStoreSharedBytes: '0',
    });
    const fast = await audit(roots, { linksOnly: true, includeStore: input });
    assert.deepEqual(fast.store, expected);
    assert(!('linkScope' in fast));
    assert.equal(fast.sameVolumeDuplicateBytes, null);
    assert.doesNotMatch(JSON.stringify(report), /private|manifest|n27-store-audit/);
  }
  const one = await audit([roots[0]], { linksOnly: true, includeStore: store, projectSharing: true });
  assert.equal(one.store.sharedBytes, '5');
  assert.deepEqual(one.sharedAcrossProjects, { files: 0, bytes: '0', storeSharedBytes: '0' });
  assert.equal(one.projects[0].sharing.onlyHereStoreSharedBytes, '5');
  assert.equal(one.projects[0].sharing.onlyHereBytes, '10');
  const missing = await audit(roots, { package: 'absent', includeStore: store });
  assert.equal(missing.store.sharedBytes, '0');
  assert.equal(missing.store.combinedUniqueFileBytes, '14');
  assert.equal(missing.store.uniqueFileBytes, '14');
  assert.equal(missing.uniqueFileBytes, '0');
});

test('store overlap splits between visible, remaining and mixed package names only after resolving all aliases', async t => {
  const { roots, store, files, index, projects } = await fixture(t);
  const large = join(roots[0], 'node_modules', 'large');
  const small = join(roots[1], 'node_modules', 'small');
  for (const path of [large, small]) await mkdir(path);
  await link(join(files, 'shared'), join(small, 'cross-name'));
  await link(join(index, 'manifest'), join(large, 'shared'));
  await link(join(projects, 'project'), join(small, 'shared'));
  await writeFile(join(large, 'own'), '1234567');
  for (const paths of [roots, roots.toReversed()]) {
    for (const linksOnly of [false, true]) {
      const report = await audit(paths, { linksOnly, largestPackages: 1, includeStore: store });
      assert.equal(report.uniqueFileBytes, '26');
      assert.equal(report.store.sharedBytes, '14');
      assert.deepEqual(report.largestPackages, [
        { name: 'large', files: 2, uniqueFileBytes: '13', storeSharedBytes: '6' },
      ]);
      assert.equal(report.otherPackageUniqueFileBytes, '8');
      assert.equal(report.otherPackageStoreSharedBytes, '3');
      assert.equal(report.unattributedUniqueFileBytes, '5');
      assert.equal(report.unattributedStoreSharedBytes, '5');
    }
  }
});

test('store checks stay opt-in and explicit paths cannot widen the scan through directory links', async t => {
  const { roots, base, store, files } = await fixture(t);
  const absent = join(base, 'new-store');
  const alias = join(base, 'store-alias');
  await symlink(store, alias, kind);
  const incomplete = join(base, 'incomplete', 'v10');
  await mkdir(join(incomplete, 'files'), { recursive: true });
  const linked = join(base, 'linked', 'v10');
  await mkdir(join(linked, 'index'), { recursive: true });
  await symlink(files, join(linked, 'files'), kind);
  await mkdir(join(files, 'nested', 'node_modules'), { recursive: true });
  const before = await readdir(base);
  for (const path of [absent, alias, base, incomplete, linked, roots[1], join(roots[1], 'node_modules')]) {
    await assert.rejects(audit(roots, { includeStore: path, redact: true }), /^Error: Audit failed\./);
  }
  await assert.rejects(audit([join(files, 'nested')], { includeStore: store }), /overlap/);
  assert.deepEqual(await readdir(base), before);
  for (const bad of [null, true, 1, '', ' ', 'x\0y']) {
    await assert.rejects(audit(roots, { includeStore: bad }), TypeError);
  }
  for (const args of [[], ['--json'], [''], [' '], [store, '--include-store', store]]) {
    assert.throws(() => parseAuditArgs(['--include-store', ...args]), /--include-store/);
  }
});

test('store overlap checks compare physical roots even when given a Windows short path', {
  skip: process.platform !== 'win32',
}, async t => {
  const { store, files, roots } = await fixture(t);
  const [short] = shortPaths(store);
  if (!short || !relative(store, short)) return t.skip('Windows short names unavailable');
  const nested = join(files, 'nested');
  await mkdir(join(nested, 'node_modules'), { recursive: true });
  await assert.rejects(audit([nested], { includeStore: short }), /overlap/);
  const read = includeStore => audit(roots, { linksOnly: true, includeStore, redact: true });
  assert.deepEqual(await read(short), await read(store));
});

test('the CLI accepts relative store paths, separates project and combined budgets and redacts failures', async t => {
  const { base, roots, store } = await fixture(t);
  const run = (...args) => spawnSync(process.execPath, [cli, 'audit', '--redact', ...args, ...roots], {
    cwd: base, encoding: 'utf8', windowsHide: true, env: { ...process.env, N27_STORE_DIR: store, N27_LANG: 'en' },
  });
  const normal = run('--json');
  assert.equal(normal.status, 0, normal.stderr);
  assert(!('store' in JSON.parse(normal.stdout)));
  const included = ['--include-store', 'private store'];
  const flag = '--max-combined-bytes';
  const exact = run(...included, '--json', '--max-unique-file-bytes', '10', '--max-duplicate-bytes', '5', flag, '19');
  assert.equal(exact.status, 0, exact.stderr);
  assert.equal(JSON.parse(exact.stdout).store.combinedUniqueFileBytes, '19');
  assert.equal(run(...included, '--links-only', '--max-unique-file-bytes', '9').status, 2);
  const over = run(...included, '--json', flag, '18');
  assert.equal(over.status, 2);
  assert.equal(over.stdout, exact.stdout);
  assert.match(over.stderr, /Combined project and store budget exceeded \(19 > 18\)/);
  const all = run(...included, flag, '0', '--max-unique-file-bytes', '0', '--max-duplicate-bytes', '0', '--json');
  assert.equal(all.status, 2);
  assert.equal(all.stdout, exact.stdout);
  assert.equal(all.stderr.match(/budget exceeded/g).length, 3);
  // The filter selects zero project files. The explicit store still counts.
  const filtered = run('--package', 'absent', '--links-only', flag, '13', ...included, '--json');
  assert.equal(filtered.status, 2);
  assert.equal(JSON.parse(filtered.stdout).uniqueFileBytes, '0');
  assert.match(filtered.stderr, /14 > 13/);
  const unset = run('--json', flag, '0');
  assert.equal(unset.status, 1);
  assert.equal(unset.stdout, '');
  assert.match(unset.stderr, /requires --include-store/);
  for (const value of ['', '-1', '01', '1.5', '10MB', '9'.repeat(31), undefined]) {
    assert.throws(() => parseAuditArgs([...included, flag, value]), /nonnegative/);
  }
  assert.throws(() => parseAuditArgs([...included, flag, '0', flag, '1']), /once/);
  const text = run(...included, '--largest-packages', '2', '--links-only');
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /#1  10 B  files: 2  also in store: 5 B/);
  const html = run(...included, '--html', '--largest-packages', '2');
  assert.equal(html.status, 0, html.stderr);
  assert.match(html.stdout, /id="store-summary"/);
  assert.match(html.stdout, /id="largest-packages"[^]+Shared by both[^]+5\sB/);
  const marked = run(...included, '--links-only', '--html', flag, '18');
  assert.equal(marked.status, 2);
  assert.match(marked.stdout, /Budget exceeded[^]+Combined project and store limit/);
  const failed = run('--include-store', 'private-absent', flag, '1');
  assert.equal(failed.status, 1);
  for (const result of [text, html, exact, failed, over, all, filtered, unset, marked]) assert.doesNotMatch(result.stdout + result.stderr, /private|n27-store-audit/);
});
