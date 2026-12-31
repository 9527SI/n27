import assert from 'node:assert/strict';
import { linkSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { addedFootprint, allocationMeter } from '../../bench/allocation.mjs';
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
  const options = { linksOnly: true, includeStore: store, allocation: true, redact: true, projectSharing: true, linkScope: true };
  const report = await audit(roots, { ...options, scanEntry: meter.scanEntry });
  assert.deepEqual(report, await audit(roots, options));
  const bytes = file => lstatSync(file, { bigint: true }).blocks * 512n;
  const [common, extra, overhead] = [shared, copy, metadata].map(bytes);
  assert.deepEqual(meter.verify(report, report.projects), {
    projectsBytes: String(common + extra), storeBytes: String(common + overhead),
    sharedBytes: String(common), combinedBytes: String(common + extra + overhead),
  });
  const changed = structuredClone(report.projects);
  changed[1].sharing.withinProjectAllocatedBytes = '512';
  assert.throws(() => meter.verify(report, changed), assert.AssertionError);
  for (const [scope, field] of [
    [report, 'bytes'], [report.store, 'bytes'], [report.store, 'sharedBytes'], [report.store, 'combinedBytes'],
  ]) {
    const saved = scope.allocation;
    scope.allocation = { ...saved, [field]: String(BigInt(saved[field]) + 512n) };
    assert.throws(() => meter.verify(report), assert.AssertionError);
    scope.allocation = saved;
  }
  assert.throws(() => meter.verify({ ...report, allocation: null }), /Missing file allocation/);
  assert.throws(() => meter.verify({ ...report, store: { ...report.store, allocation: null } }), /Missing file allocation/);
});

test('a second checkout adds only new IDs, including new store files and their overlap', async t => {
  const { path, cleanup } = createScratch('n27-growth-');
  t.after(cleanup);
  const [a, b, store] = ['first', 'second', 'store'].map(name => join(path, name));
  const files = join(store, 'v10', 'files'), index = join(store, 'v10', 'index');
  for (const dir of [files, index, join(a, 'node_modules'), join(b, 'node_modules')]) {
    mkdirSync(dir, { recursive: true });
  }
  async function snapshot(...apps) {
    const meter = allocationMeter();
    const report = await audit(apps, {
      linksOnly: true, includeStore: store, redact: true, scanEntry: meter.scanEntry,
    });
    return { ...report, allocation: meter.report(report) };
  }
  const bytes = file => lstatSync(file, { bigint: true }).blocks * 512n;
  const common = join(files, 'common'), extra = join(files, 'new'), metadata = join(index, 'entry');
  writeFileSync(common, Buffer.alloc(65537, 42));
  linkSync(common, join(a, 'node_modules', 'pkg'));
  const first = await snapshot(a);
  linkSync(common, join(b, 'node_modules', 'pkg'));
  assert.deepEqual(addedFootprint(first, await snapshot(a, b)), {
    logicalBytes: '65537', uniqueFileBytes: '0', combinedUniqueFileBytes: '0',
    allocation: { projectsBytes: '0', storeBytes: '0', sharedBytes: '0', combinedBytes: '0' },
  });
  writeFileSync(extra, Buffer.alloc(8193, 3));
  writeFileSync(metadata, Buffer.alloc(4097, 7));
  linkSync(extra, join(b, 'node_modules', 'new'));
  const shared = String(bytes(extra)), combined = String(bytes(extra) + bytes(metadata));
  assert.deepEqual(addedFootprint(first, await snapshot(a, b)), {
    logicalBytes: '73730', uniqueFileBytes: '8193', combinedUniqueFileBytes: '12290',
    allocation: { projectsBytes: shared, storeBytes: combined, sharedBytes: shared, combinedBytes: combined },
  });
});

test('one-byte changes remain exact above Number precision and inconsistent totals fail', () => {
  const snapshot = size => ({
    logicalBytes: String(size), uniqueFileBytes: String(size), store: { combinedUniqueFileBytes: String(size) },
    allocation: { projectsBytes: String(size), storeBytes: '0', sharedBytes: '0', combinedBytes: String(size) },
  });
  const base = snapshot(2n ** 54n), pair = snapshot(2n ** 54n + 1n);
  assert.equal(addedFootprint(base, pair).uniqueFileBytes, '1');
  assert.equal(addedFootprint(base, pair).allocation.combinedBytes, '1');
  pair.allocation.sharedBytes = '1';
  assert.throws(() => addedFootprint(base, pair), assert.AssertionError);
});

test('both guides distinguish the extra checkout from the full two-version total', () => {
  const read = file => readFileSync(new URL('../../' + file, import.meta.url), 'utf8');
  const rows = section => section.replaceAll('**', '').split(/\r?\n/).filter(line => /^\| [^|]+ \| [\d,]+ \|/.test(line))
    .map(line => line.split('|').slice(2, -1).map(n => BigInt(n.replaceAll(',', ''))));
  let expected;
  for (const [prefix, intro, heading, prior] of [
    ['', 'README.md', 'Adding a second project', 'Two TypeScript versions'],
    ['zh-CN/', 'docs/i18n/zh-CN.md', '新增第二个项目', '两个 TypeScript 版本'],
  ]) {
    const guide = read('docs/' + prefix + 'performance.md'), readme = read(intro);
    const section = label => guide.split('## ' + label)[1].split(/\r?\n## /)[0];
    const example = section(heading);
    const values = rows(example);
    expected ??= values;
    assert.deepEqual(values, expected);
    assert.equal(values.length, 7);
    const [logical, unique, combinedLengths, projects, store, overlap, total] = values;
    for (const i of [0, 1, 2, 3]) {
      assert.equal(total[i], projects[i] + store[i] - overlap[i]);
      assert(unique[i] <= logical[i] && combinedLengths[i] >= unique[i]);
      const display = total[i] < 1048576n ? Number(total[i]) / 1024 + ' KiB' :
        (Number(total[i]) / 1048576).toFixed(2) + ' MiB';
      assert(example.includes(display));
      if (i !== 2) assert(readme.includes(display));
    }
    const baseline = [...example.split('|')[0].matchAll(/\b\d{1,3}(?:,\d{3})+\b/g)]
      .map(m => BigInt(m[0].replaceAll(',', '')));
    assert.deepEqual(baseline.map((n, i) => n + total[i + 2]), rows(section(prior)).at(-1));
    assert(example.includes('npm run --silent bench:versions'));
    assert(readme.includes('performance.md#' + heading.toLowerCase().replaceAll(' ', '-')));
  }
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
