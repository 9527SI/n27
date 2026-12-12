import assert from 'node:assert/strict';
import { linkSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { performance } from 'node:perf_hooks';
import { audit } from '../src/audit/index.mjs';

const groups = Number(process.argv[2] ?? 256);
if (!Number.isInteger(groups) || groups < 1 || groups > 2048 || process.argv.length > 3) {
  throw new Error('Usage: npm run bench:audit -- [1-2048]');
}
const tmp = realpathSync(tmpdir());
const base = mkdtempSync(join(tmp, 'n27-audit-bench-'));
const roots = ['web', 'api', 'worker'].map(name => join(base, name));
const modes = {
  linksOnly: { linksOnly: true },
  full: {},
  ranked: { top: 100 },
};
const times = { linksOnly: [], full: [], ranked: [] };
let bytes = 0;

function fixture() {
  for (let i = 0; i < groups; i++) {
    const size = 1024 + i % 16;
    bytes += size;
    const content = Buffer.alloc(size);
    content.writeUInt32BE(i);
    let original;
    for (const [project, root] of roots.entries()) {
      const dir = join(root, 'node_modules', 'pkg-' + i);
      mkdirSync(dir, { recursive: true });
      const shared = join(dir, 'shared.js');
      if (!project) {
        content[4] = 0;
        writeFileSync(shared, content, { flag: 'wx' });
        original = shared;
      } else linkSync(original, shared);
      content[4] = 1;
      writeFileSync(join(dir, 'copy.js'), content, { flag: 'wx' });
      content[4] = 2 + project;
      writeFileSync(join(dir, 'different.js'), content, { flag: 'wx' });
    }
  }
}

async function measure(mode) {
  const start = performance.now();
  const result = await audit(roots, modes[mode]);
  const elapsed = performance.now() - start;
  assert.equal(result.logicalBytes, String(9 * bytes));
  assert.equal(result.uniqueFileBytes, String(7 * bytes));
  assert.equal(result.hardlinkReuseBytes, String(2 * bytes));
  assert.equal(result.sameVolumeDuplicateBytes, mode === 'linksOnly' ? null : String(2 * bytes));
  assert.deepEqual(result.projects.map(p => p.files), roots.map(() => groups * 3));
  if (mode === 'ranked') {
    assert.equal(result.topDuplicates.length, Math.min(100, groups));
    assert(result.topDuplicates.every(group => group.copies === 3 && group.example.endsWith('/copy.js')));
  }
  times[mode].push(Number(elapsed.toFixed(2)));
}

try {
  fixture();
  // Rotate the starting mode to balance filesystem cache effects.
  const order = Object.keys(modes);
  for (let round = 0; round < order.length; round++) {
    for (const mode of order) await measure(mode);
    order.push(order.shift());
  }
  // Every synthetic package has two extra copies of exactly one file.
  const byPackage = await audit(roots, { topPackages: 100 });
  assert.equal(byPackage.unattributedDuplicateBytes, '0');
  assert.equal(byPackage.topPackages.length, Math.min(100, groups));
  assert(byPackage.topPackages.every(p => p.duplicateGroups === 1 && p.extraFiles === 2));
  const rankedBytes = byPackage.topPackages.reduce((n, p) => n + BigInt(p.duplicateBytes), 0n);
  assert.equal(rankedBytes + BigInt(byPackage.otherPackageDuplicateBytes), 2n * BigInt(bytes));
  const measurements = {};
  for (const [mode, runsMs] of Object.entries(times)) {
    const medianMs = [...runsMs].sort((a, b) => a - b)[1];
    measurements[mode] = { runsMs, medianMs, pathsPerSecond: Math.round(9000 * groups / medianMs) };
  }
  console.log(JSON.stringify({
    node: process.version, platform: process.platform, arch: process.arch,
    filePaths: 9 * groups, uniqueFiles: 7 * groups, logicalBytes: 9 * bytes,
    hardlinkReuseBytes: 2 * bytes, duplicateBytes: 2 * bytes, measurements,
  }, null, 2));
} finally {
  assert.match(relative(tmp, realpathSync(base)), /^n27-audit-bench-[a-z0-9]+$/i);
  rmSync(base, { recursive: true, force: true, maxRetries: 4 });
}
