import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, parse } from 'node:path';
import { tmpdir } from 'node:os';
import { audit, backups, doctor, scan } from '@9527si/n27';
import { createScratch } from '../../src/scratch.mjs';

test('public API accepts explicit arrays and leaves its inputs unchanged', async t => {
  const { path: root, cleanup } = createScratch('n27-public-');
  t.after(cleanup);
  const modules = join(root, 'node_modules');
  await mkdir(modules);
  await writeFile(join(root, 'package.json'), '{}');
  await writeFile(join(modules, '.modules.yaml'), JSON.stringify({
    layoutVersion: 5, nodeLinker: 'isolated', virtualStoreDir: '.pnpm', storeDir: join(root, 'store', 'v10'),
    included: { dependencies: true, devDependencies: true, optionalDependencies: true },
  }));
  await writeFile(join(modules, 'a'), 'identical');
  await writeFile(join(modules, 'b'), 'identical');
  const roots = Object.freeze([root]);
  const preflight = doctor(roots, { redact: true, store: '' });
  assert.equal(preflight.blocked, false);
  assert.equal(preflight.projects[0].included.devDependencies, true);
  assert.doesNotMatch(JSON.stringify(preflight), /n27-public-/);
  const report = await audit(roots, Object.freeze({ redact: true, top: 1 }));
  assert.equal(report.sameVolumeDuplicateBytes, '9');
  assert.equal(report.topDuplicates[0].copies, 2);
  assert.doesNotMatch(JSON.stringify([preflight, report]), /n27-public/);
  assert.equal((await audit(roots, { linksOnly: true })).sameVolumeDuplicateBytes, null);
  const controller = new AbortController();
  const pending = audit(roots, { signal: controller.signal, redact: true });
  controller.abort(new Error('private-n27-abort'));
  await assert.rejects(pending, err => err.name === 'AbortError' && !err.message.includes('private'));
  assert.equal((await audit(roots)).sameVolumeDuplicateBytes, '9');
  const saved = join(root, '.n27-migration-private');
  await mkdir(join(saved, 'node_modules'), { recursive: true });
  await writeFile(join(saved, 'package.json'), '{}');
  await writeFile(join(saved, 'npm-lock.original'), '{}');
  await writeFile(join(saved, 'node_modules', 'old'), 'hello');
  const inventory = await backups(root, Object.freeze({ redact: true, compare: true }));
  assert.equal(inventory.comparison.onlyBackupBytes, '5');
  assert.equal(inventory.comparison.onlyActiveBytes, report.uniqueFileBytes);
  assert.doesNotMatch(JSON.stringify(inventory), /private|n27-public/);
  const abort = new AbortController();
  const inFlight = backups(root, { redact: true, compare: true, signal: abort.signal });
  abort.abort(new Error('private-n27-abort'));
  await assert.rejects(inFlight, err => err.name === 'AbortError' && !err.message.includes('private'));
  assert.equal((await backups(root, { measure: true })).originals.logicalBytes, '5');
  assert.equal((await backups(root)).originals, undefined);
});

test('API validation rejects implicit scans, string iteration, and invalid options', async () => {
  for (const paths of [undefined, [], new Array(1), '', '.', [''], [null], ['a\0b']]) {
    await assert.rejects(audit(paths), TypeError);
    assert.throws(() => doctor(paths), TypeError);
  }
  await assert.rejects(audit(['.'], { linksOnly: true, top: 3 }), RangeError);
  await assert.rejects(audit(['.'], { redact: 'false' }), TypeError);
  await assert.rejects(audit(['.'], { signal: {} }), TypeError);
  const reason = new Error('cancelled before scanning');
  await assert.rejects(audit(['.'], { signal: AbortSignal.abort(reason) }), e => e === reason);
  assert.throws(() => doctor(['.'], { store: true }), TypeError);
  assert.throws(() => doctor(['.'], { installed: 'true' }), TypeError);
  assert.throws(() => doctor(['.'], { production: 'true' }), TypeError);
  assert.throws(() => doctor(['.'], { omitOptional: 'true' }), TypeError);
  const missing = join(tmpdir(), 'private-n27-missing-' + process.pid);
  for (const value of [undefined, null, [], ['.'], '', ' ', 'a\0b']) await assert.rejects(backups(value), TypeError);
  for (const options of [{ signal: true }, { measure: 1 }, { compare: 'true' }, { redact: null }]) {
    await assert.rejects(backups(missing, options), TypeError);
  }
  await assert.rejects(backups(missing, { signal: AbortSignal.abort(reason) }), e => e === reason);
  await assert.rejects(backups(missing, { redact: true }), err =>
    err.message.includes('Cannot inspect') && !err.message.includes('private-n27-missing'));
  await assert.rejects(audit([missing], { redact: true }), err =>
    err.message.includes('Audit failed') && !err.message.includes('private-n27-missing'));
});

test('scan returns an anonymous inventory and awaits immutable progress snapshots', async t => {
  const { path: root, cleanup } = createScratch('n27-scan-api-');
  t.after(cleanup);
  for (const app of ['private-a', 'private-b']) {
    const dir = join(root, app), pkg = join(dir, 'node_modules', 'private-lib');
    await mkdir(pkg, { recursive: true });
    await writeFile(join(dir, 'package.json'), '{unparsed');
    await writeFile(join(dir, 'package-lock.json'), '{}');
    await writeFile(join(pkg, 'file'), 'identical');
  }
  const discovery = await scan(root);
  assert.equal(discovery.mode, 'discover');
  assert.equal(discovery.totals, undefined);
  assert.equal(discovery.installed, 2);
  assert.deepEqual(discovery.projects.map(p => p.id), ['project-1', 'project-2']);
  const snapshots = [];
  let busy = false;
  const options = Object.freeze({
    mode: 'duplicates', package: 'private-lib', topCopies: 1,
    async onProgress(event) {
      assert(!busy);
      assert(Object.isFrozen(event));
      busy = true;
      await new Promise(done => setImmediate(done));
      snapshots.push(event);
      busy = false;
    },
  });
  const ranked = await scan(root, options);
  assert.equal(busy, false);
  assert.deepEqual(snapshots[0], { phase: 'discovery', directories: 0, projects: 0 });
  assert.equal(snapshots.at(-1).phase, 'complete');
  assert.equal(ranked.projects[0].extraCopyBytes, '9');
  assert.equal(ranked.ranking.assignedBytes, '9');
  assert.equal(ranked.matchedProjects, 2);
  const compact = await scan(root, { mode: 'duplicates', summary: true, package: 'private-lib' });
  assert.deepEqual(compact.totals, ranked.totals);
  assert.equal(compact.summary.lockfiles.npm, 2);
  assert.deepEqual(compact.projects, []);
  assert.doesNotMatch(JSON.stringify([snapshots, discovery, ranked, compact]), /private|n27-scan-api-/);
  const ranks = await scan(root, { mode: 'duplicates', topCopies: 1, topPackages: 1, largestPackages: 1 });
  assert.doesNotMatch(JSON.stringify(ranks), /private/);
  assert.equal(ranks.totals.topPackages[0].duplicateBytes, '9');
  assert.equal(ranks.totals.largestPackages[0].uniqueFileBytes, '18');
  assert.equal(ranks.ranking.assignedBytes, '9');
  const named = await scan(root, { mode: 'measure', summary: true, largestPackages: 1, packageNames: true });
  assert.equal(named.totals.largestPackages[0].name, 'private-lib');
  assert.doesNotMatch(JSON.stringify(named), /private-[ab]/);
  const selected = await scan(root, { mode: 'measure', top: 1, paths: true });
  assert.equal(selected.projects[0].path, 'private-a');
  assert.equal(selected.totals.sameVolumeDuplicateBytes, null);
  assert.equal(selected.totals.uniqueFileBytes, '18');
  for (const limits of [{ maxDepth: 0 }, { maxDirs: 1 }, { maxProjects: 1 }]) {
    const partial = await scan(root, { ...limits, summary: true });
    assert.equal(partial.partial, true);
    assert(partial.summary.discovered < 2);
  }
});

test('scan rejects invalid or ambiguous options before opening directories', async () => {
  for (const path of [undefined, false, null, ['.'], '', ' ', 'a\0b', 'one\ntwo']) {
    await assert.rejects(scan(path), TypeError);
  }
  const missing = join(tmpdir(), 'private-n27-missing-' + process.pid);
  for (const settings of [null, true, [], 'measure', new Map(), { mode: 'full' }, { volume: 1 }, { paths: 1 },
    { packageNames: true }, { packageNames: 1 }, { mode: 'measure', topPackages: 1 },
    { mode: 'duplicates', package: 'a', topPackages: 1 }, { largestPackages: 1 },
    { maxDepths: 1 }, { signal: {} }, { onProgress: 2 }, { summary: 'true' }, { duplicates: true },
    { mode: 'measure', package: '../private' }, { top: 2 }, { mode: 'measure', topCopies: 2 },
    { paths: true, summary: true }, { mode: 'duplicates', summary: true, top: 1 },
    { package: 'private' }, { mode: 'duplicates', top: 1, topCopies: 1 }]) {
    await assert.rejects(scan(missing, settings), TypeError);
  }
  for (const settings of [{ top: '2' }, { maxDirs: 0 }, { maxDirs: 1000001 }, { maxDepth: 129 },
    { maxDepth: -1 }, { maxProjects: 5001 }, { maxProjects: 2.5 }, { top: 0 }, { topCopies: 101 }]) {
    await assert.rejects(scan(missing, { mode: 'duplicates', ...settings }), RangeError);
  }
  await assert.rejects(scan(parse(missing).root), /volume/);
  await assert.rejects(scan(missing, { volume: true }), /volume/);
  await assert.rejects(scan(join(missing, 'node_modules')), /local project parent/);
  await assert.rejects(scan(missing, { paths: true }), e => e.message.includes('Scan failed') && !e.message.includes('private'));
});

test('scan stops on cancellation and callback failure without exposing error details', async t => {
  const { path: root, cleanup } = createScratch('n27-scan-api-');
  t.after(cleanup);
  await writeFile(join(root, 'package.json'), '{}');
  await mkdir(join(root, 'node_modules'));
  const reason = new Error('private-cause');
  const safeAbort = e => e.name === 'AbortError' && !e.message.includes('private');
  await assert.rejects(scan(join(root, 'missing'), { signal: AbortSignal.abort(reason) }), safeAbort);
  for (const phase of ['discovery', 'projects', 'complete']) {
    const control = new AbortController();
    const onProgress = async event => {
      await Promise.resolve();
      if (event.phase === phase) control.abort(reason);
    };
    await assert.rejects(scan(root, { mode: 'measure', signal: control.signal, onProgress }), safeAbort);
    await assert.rejects(scan(root, { mode: 'measure', async onProgress(event) {
      if (event.phase === phase) throw reason;
    } }), e => e.message.includes('Scan failed') && !e.message.includes('private'));
  }
  assert.equal((await scan(root)).installed, 1);
});
