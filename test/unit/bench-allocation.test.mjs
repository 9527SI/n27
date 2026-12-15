import assert from 'node:assert/strict';
import { linkSync, lstatSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { allocationMeter } from '../../bench/allocation.mjs';
import { audit } from '../../src/audit/index.mjs';
import { createScratch } from '../../src/scratch.mjs';

test('file allocation counts aliases once within and across projects and the store', async t => {
  const { path, cleanup } = createScratch('n27-allocation-');
  t.after(cleanup);
  const roots = ['first', 'second'].map(name => join(path, name));
  const [a, b] = roots.map(root => join(root, 'node_modules'));
  const store = join(path, 'store');
  const files = join(store, 'v10', 'files'), index = join(store, 'v10', 'index');
  for (const dir of [a, b, files, index]) mkdirSync(dir, { recursive: true });
  const shared = join(files, 'shared'), copy = join(a, 'copy'), metadata = join(index, 'entry');
  for (const file of [shared, copy]) writeFileSync(file, Buffer.alloc(65537, 42));
  for (const alias of [join(a, 'pkg'), join(b, 'pkg'), join(files, 'alias')]) linkSync(shared, alias);
  writeFileSync(metadata, Buffer.alloc(4097, 7));
  writeFileSync(join(store, 'outside'), Buffer.alloc(16384));

  const meter = allocationMeter();
  const options = { linksOnly: true, includeStore: store, redact: true };
  const report = await audit(roots, { ...options, scanEntry: meter.scanEntry });
  assert.deepEqual(report, await audit(roots, options));
  const bytes = file => lstatSync(file, { bigint: true }).blocks * 512n;
  const [common, extra, overhead] = [shared, copy, metadata].map(bytes);
  assert.deepEqual(meter.report(report), {
    projectsBytes: String(common + extra), storeBytes: String(common + overhead),
    sharedBytes: String(common), combinedBytes: String(common + extra + overhead),
  });
});

const sample = {
  dev: 1n, ino: 2n, nlink: 1n, size: 17n, blocks: 0n, blksize: 4096n,
  isDirectory: () => false, isFile: () => true,
};

test('allocation keeps zero blocks, distinct devices and integers beyond Number precision', () => {
  const meter = allocationMeter();
  const blocks = 2n ** 54n + 1n;
  meter.scanEntry(sample, 0);
  meter.scanEntry({ ...sample, dev: 2n, blocks });
  const bytes = String(blocks * 512n);
  assert.deepEqual(meter.report({
    uniqueFileBytes: '17', store: { uniqueFileBytes: '17', sharedBytes: '0' },
  }), { projectsBytes: '0', storeBytes: bytes, sharedBytes: '0', combinedBytes: bytes });
});

test('the benchmark rejects unreliable allocation and keeps the directory guard', () => {
  for (const invalid of [{ blocks: undefined }, { blocks: -1n }, { ino: 0n }, { nlink: 0n }]) {
    assert.throws(() => allocationMeter().scanEntry({ ...sample, ...invalid }, 0), /required/);
  }
  const meter = allocationMeter();
  meter.scanEntry({ ...sample, nlink: 2n }, 0);
  assert.throws(() => meter.scanEntry({ ...sample, nlink: 2n, blocks: 8n }), /allocation changed/);
  const directory = { ...sample, ino: 3n, isDirectory: () => true, isFile: () => false };
  meter.scanEntry(directory, 0);
  assert.throws(() => meter.scanEntry(directory), /Repeated directory/);
});
