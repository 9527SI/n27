import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { performance } from 'node:perf_hooks';
import { audit } from '../src/index.mjs';

const tmp = realpathSync(tmpdir());
const work = mkdtempSync(join(tmp, 'n27-large-'));
const count = 8, size = 2 * 1024 * 1024;
const modes = ['distinct', 'copies', 'mixed'];
const times = Object.fromEntries(modes.map(mode => [mode, []]));

function fixture(mode) {
  const directory = join(work, mode, 'node_modules', 'sample');
  mkdirSync(directory, { recursive: true });
  const data = Buffer.alloc(size, 42);
  for (let i = 0; i < count; i++) {
    // In mixed mode 0 and 1 are identical. File 2 has the same header
    // but differs at the very end. Other headers are all distinct.
    data[0] = mode === 'copies' || (mode === 'mixed' && i < 3) ? 0 : i;
    data[size - 1] = mode === 'mixed' && i === 2 ? 1 : 0;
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
  for (const mode of modes) fixture(mode);
  for (let i = 0; i < 9; i++) {
    for (const mode of modes) await measure(mode);
    modes.push(modes.shift());
  }
  const medianMs = {};
  for (const [mode, values] of Object.entries(times)) medianMs[mode] = [...values].sort((a, b) => a - b)[4];
  console.log(JSON.stringify({ node: process.version, platform: process.platform, count, size, medianMs, times }, null, 2));
} finally {
  assert.match(relative(tmp, realpathSync(work)), /^n27-large-[a-z0-9]+$/i);
  rmSync(work, { recursive: true, force: true, maxRetries: 4 });
}
