import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { audit, backups, doctor } from 'n27';

test('public API accepts explicit arrays and leaves its inputs unchanged', async t => {
  const tmp = await realpath(tmpdir());
  const root = await mkdtemp(join(tmp, 'n27-public-'));
  t.after(async () => {
    assert.match(relative(tmp, await realpath(root)), /^n27-public-[a-z0-9]+$/i);
    await rm(root, { recursive: true, force: true, maxRetries: 4 });
  });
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
