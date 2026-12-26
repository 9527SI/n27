import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { link, lstat, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { audit } from '@9527si/n27';
import { audit as measure } from '../../src/audit/index.mjs';
import { createScratch } from '../../src/scratch.mjs';

async function fixture(t) {
  const { path, cleanup } = createScratch('n27-store-blocks-');
  t.after(cleanup);
  const roots = ['web', 'api'].map(name => join(path, name));
  const [web, api] = roots.map(root => join(root, 'node_modules', 'private-pkg'));
  const store = join(path, 'private-store', 'v10');
  const files = join(store, 'files');
  const index = join(store, 'index');
  for (const dir of [web, api, files, index]) await mkdir(dir, { recursive: true });
  return { roots, web, api, store, files, index };
}

const allocated = async path => (await lstat(path, { bigint: true })).blocks * 512n;

test('project and store allocation counts one copy per ID, including store-only aliases and independent matches', async t => {
  const { roots, web, api, store, files, index } = await fixture(t);
  const shared = join(files, 'shared');
  await writeFile(shared, Buffer.alloc(8193, 1));
  for (const dir of [web, api, index]) await link(shared, join(dir, 'alias'));
  const record = join(index, 'record');
  await writeFile(record, Buffer.alloc(4097, 2));
  await link(record, join(files, 'alias'));
  const payload = Buffer.alloc(16385, 3);
  const key = createHash('sha512').update(payload).digest('hex');
  const shard = join(files, key.slice(0, 2));
  await mkdir(shard);
  const original = join(shard, key.slice(2));
  const copy = join(web, 'copy');
  await writeFile(original, payload);
  await writeFile(copy, payload);
  const overlap = await allocated(shared);
  const storeBytes = overlap + await allocated(record) + await allocated(original);
  const projectBytes = overlap + await allocated(copy);
  const options = { includeStore: store, allocation: true, redact: true };
  for (const mode of [{ linksOnly: true }, {}, { compareStore: true }]) {
    const report = await audit(roots, { ...options, ...mode });
    assert.deepEqual(report.allocation, { uniqueFiles: 2, bytes: String(projectBytes) });
    assert.deepEqual(report.store.allocation, {
      uniqueFiles: 3, bytes: String(storeBytes), sharedBytes: String(overlap),
      combinedBytes: String(projectBytes + storeBytes - overlap),
    });
    if (mode.compareStore) assert.deepEqual(report.store.separateCopies, { files: 1, bytes: String(payload.length) });
    assert.doesNotMatch(JSON.stringify(report), /private|n27-store-blocks/);
  }
  const filtered = await audit(roots, { ...options, package: 'missing' });
  assert.deepEqual(filtered.store.allocation, {
    uniqueFiles: 3, bytes: String(storeBytes), sharedBytes: '0', combinedBytes: String(storeBytes),
  });
  const plain = await audit(roots, { includeStore: store });
  assert(!('allocation' in plain.store));
  const lookup = await audit(roots, { allocation: true, lookupStore: store });
  assert(!('allocation' in lookup.storeLookup));
  assert.deepEqual(lookup.allocation, { uniqueFiles: 2, bytes: String(projectBytes) });
});

test('empty stores, zero blocks and very large block counts are exact', async t => {
  const { roots, web, store, index } = await fixture(t);
  const options = { allocation: true, includeStore: store, linksOnly: true };
  const empty = await audit(roots, options);
  assert.deepEqual(empty.store.allocation, { uniqueFiles: 0, bytes: '0', sharedBytes: '0', combinedBytes: '0' });
  await writeFile(join(web, 'data'), 'project');
  await writeFile(join(index, 'data'), 'store');
  await writeFile(join(index, 'empty'), '');
  const blocks = 9007199254740993n;
  const report = await measure(roots, {
    ...options,
    scanEntry(stat, project) {
      if (stat.isFile()) stat.blocks = project === undefined && stat.size ? blocks : 0n;
      return true;
    },
  });
  assert.deepEqual(report.allocation, { uniqueFiles: 1, bytes: '0' });
  const bytes = String(blocks * 512n);
  assert.deepEqual(report.store.allocation, { uniqueFiles: 2, bytes, sharedBytes: '0', combinedBytes: bytes });
});

test('missing metadata leaves combined allocation unknown without losing available project totals', async t => {
  const { roots, web, store, index } = await fixture(t);
  await writeFile(join(web, 'data'), 'project');
  await writeFile(join(index, 'data'), 'store');
  for (const project of [0, undefined]) {
    for (const fields of [{ ino: 0n }, { nlink: 0n }, { blocks: undefined }, { blocks: -1n }]) {
      const report = await measure(roots, {
        includeStore: store, allocation: true, linksOnly: true,
        scanEntry(stat, index) {
          if (stat.isFile() && project === index) Object.assign(stat, fields);
          return true;
        },
      });
      assert.equal(report.allocation === null, project === 0);
      assert.equal(report.store.allocation, null);
      assert.equal(report.store.combinedUniqueFileBytes, '12');
    }
  }
});

test('changed allocation on project, store or cross-tree aliases stops only the requested combined measurement', async t => {
  const { roots, web, api, store, files, index } = await fixture(t);
  const source = join(web, 'data');
  await writeFile(source, 'data');
  for (const dir of [api, files, index]) await link(source, join(dir, 'link'));
  // Project walks precede the store, whose files tree precedes its index.
  for (const changed of [2, 3, 4]) {
    let seen = 0;
    const run = (allocation, blocks) => {
      seen = 0;
      return measure(roots, {
        includeStore: store, allocation, linksOnly: true,
        scanEntry(stat) {
          if (stat.isFile()) stat.blocks = ++seen === changed ? blocks : 0n;
          return true;
        },
      });
    };
    await assert.rejects(run(true, 8n), /allocation changed/);
    assert.equal((await run(true, undefined)).store.allocation, null);
    assert.equal((await run(false, 8n)).store.sharedBytes, '4');
  }
});
