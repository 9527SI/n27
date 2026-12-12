import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { linkSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { audit } from '../src/audit/index.mjs';
import { scan } from '../src/index.mjs';
import { createScratch } from '../src/scratch.mjs';

const unrelated = Number(process.argv[2] ?? 4096);
if (process.argv.length > 3 || !Number.isInteger(unrelated) || unrelated < 0 || unrelated > 20000) {
  throw new Error('Usage: npm run bench:lookup -- [0-20000]');
}
const { path: parent, cleanup } = createScratch('n27-lookup-bench-');
const project = join(parent, 'app');
const pkg = join(project, 'node_modules', 'selected');
const store = join(parent, 'store', 'v10');
const options = { lookup: { lookupStore: store }, full: { includeStore: store, compareStore: true } };
const timings = { lookup: [], full: [] };
const results = {};
try {
  mkdirSync(pkg, { recursive: true });
  writeFileSync(join(project, 'package.json'), '{}', { flag: 'wx' });
  mkdirSync(join(store, 'index'), { recursive: true });
  for (let i = 0; i < unrelated + 64; i++) {
    const bytes = Buffer.alloc(1024);
    bytes.writeUInt32LE(i);
    const address = createHash('sha512').update(bytes).digest('hex');
    const shard = join(store, 'files', address.slice(0, 2));
    mkdirSync(shard, { recursive: true });
    const path = join(shard, address.slice(2));
    writeFileSync(path, bytes, { flag: 'wx' });
    if (i < 16) linkSync(path, join(pkg, String(i)));
    else if (i < 64) writeFileSync(join(pkg, String(i)), bytes, { flag: 'wx' });
  }

  // Warm both paths once, then alternate which is measured first.
  for (let run = 0; run < 6; run++) {
    for (const name of run % 2 ? ['full', 'lookup'] : ['lookup', 'full']) {
      const start = performance.now();
      const r = await audit([project], { ...options[name], package: 'selected', redact: true });
      const elapsed = performance.now() - start;
      if (run) timings[name].push(elapsed);
      const measured = r.store ?? r.storeLookup;
      assert.equal(measured.files, name === 'lookup' ? 64 : 64 + unrelated);
      assert.equal(measured.sharedFiles, 16);
      assert.equal(measured.sharedBytes, '16384');
      assert.deepEqual(measured.separateCopies, { files: 48, bytes: '49152' });
      results[name] = { storeFiles: measured.files };
    }
  }
  for (const [name, times] of Object.entries(timings)) {
    results[name].medianMs = Number(times.sort((a, b) => a - b)[2].toFixed(2));
  }
  // The store is under the selected parent. Discover only the app and
  // probe the same 64 files even if the store has many unrelated entries.
  const found = await scan(parent, {
    mode: 'duplicates', lookupStore: join(parent, 'store'), package: 'selected', topStoreCopies: 1,
  });
  assert.equal(found.partial, false);
  assert.equal(found.directories, 2);
  assert.equal(found.installed, 1);
  assert.equal(found.totals.storeLookup.files, results.lookup.storeFiles);
  assert.equal(found.totals.storeLookup.sharedBytes, '16384');
  assert.equal(found.totals.sameVolumeDuplicateBytes, '0');
  assert.equal(found.ranking.assignedBytes, '49152');
  assert.equal(found.ranking.unassignedBytes, '0');
  results.scan = {
    directories: found.directories, storeFiles: found.totals.storeLookup.files,
    projectDuplicateBytes: found.totals.sameVolumeDuplicateBytes, storeCopyBytes: found.ranking.assignedBytes,
  };
  console.log(JSON.stringify({ node: process.version, platform: process.platform, unrelated, ...results }));
} finally {
  cleanup();
}
