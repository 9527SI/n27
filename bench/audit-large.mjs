import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { audit } from '../src/index.mjs';
import { createScratch } from '../src/scratch.mjs';

const { path: work, cleanup } = createScratch('n27-large-');
const count = 8, size = 2 * 1024 * 1024;
const modes = ['distinct', 'copies', 'mixed', 'same-header', 'same-ends', 'same-windows', 'near-start'];
const contentBytesRead = {};
const times = Object.fromEntries(modes.map(mode => [mode, []]));

function fixture(mode) {
  const directory = join(work, mode, 'node_modules', 'sample');
  mkdirSync(directory, { recursive: true });
  const data = Buffer.alloc(size, 42);
  for (let i = 0; i < count; i++) {
    // In mixed mode 0 and 1 are identical. File 2 has the same header
    // but differs at the very end. Other headers are all distinct.
    data[0] = mode === 'distinct' || (mode === 'mixed' && i >= 3) ? i : 0;
    data[size - 1] = mode === 'same-header' ? i : mode === 'mixed' && i === 2 ? 1 : 0;
    // Keep the earlier 8 KiB ends and verify unsampled differences by full digest.
    data[size / 2] = mode === 'same-ends' ? i : 0;
    data[size / 4] = mode === 'same-windows' ? i : 0;
    data[6144] = mode === 'near-start' ? i : 0;
    writeFileSync(join(directory, i + '.bin'), data, { flag: 'wx' });
  }
}

async function measure(mode) {
  const start = performance.now();
  const result = await audit([join(work, mode)], { topPackages: 1, top: 1, redact: true });
  const elapsed = performance.now() - start;
  const extra = mode === 'copies' ? count - 1 : mode === 'mixed' ? 1 : 0;
  assert.equal(result.uniqueFileBytes, String(count * size));
  assert.equal(result.sameVolumeDuplicateBytes, String(extra * size));
  assert.equal(result.topPackages[0]?.extraFiles ?? 0, extra);
  assert.equal(result.topDuplicates[0]?.copies ?? 1, extra + 1);
  times[mode].push(Number(elapsed.toFixed(2)));
}

try {
  for (const mode of modes) {
    fixture(mode);
    await audit([join(work, mode)], { onProgress(event) {
      if (event.phase === 'complete') contentBytesRead[mode] = Number(event.contentBytesRead);
    } });
  }
  assert.equal(contentBytesRead['same-header'], count * 20480);
  assert.equal(contentBytesRead['same-ends'], count * 20480);
  assert.equal(contentBytesRead['same-windows'], count * (size + 20480));
  assert.equal(contentBytesRead['near-start'], count * 20480);
  for (let i = 0; i < 9; i++) {
    for (const mode of modes) await measure(mode);
    modes.push(modes.shift());
  }
  const medianMs = {};
  for (const [mode, values] of Object.entries(times)) medianMs[mode] = [...values].sort((a, b) => a - b)[4];
  console.log(JSON.stringify({ node: process.version, platform: process.platform, count, size, contentBytesRead, medianMs, times }, null, 2));
} finally {
  cleanup();
}
