import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { audit } from '../src/audit/index.mjs';
import { isolatedEnvironment } from '../src/engine/isolated-environment.mjs';
import { createScratch } from '../src/scratch.mjs';
import { allocationMeter } from './allocation.mjs';

const cli = fileURLToPath(new URL('../bin/n27.mjs', import.meta.url));
const args = process.argv.slice(2);
const detail = args.includes('--detail');
const includeStore = args.includes('--include-store');
const compareStore = args.includes('--compare-store');
const allocation = args.includes('--allocation');
if (((compareStore || allocation) && !includeStore) ||
    args.length !== [detail, includeStore, compareStore, allocation].filter(Boolean).length) {
  throw new Error('Usage: npm run bench:sharing -- [--detail] [--include-store [--compare-store] [--allocation]]');
}
const { path: work, cleanup } = createScratch('n27-sharing-');
let env;
const dependencies = { typescript: '5.9.3', 'is-odd': '3.0.1', 'is-number': '7.0.0' };
const manifest = JSON.stringify({ name: 'sharing-fixture', private: true, dependencies });

function install(name, method, lock) {
  const path = join(work, name);
  mkdirSync(path);
  writeFileSync(join(path, 'package.json'), manifest);
  const args = [cli, 'install', '--import-method', method];
  if (lock) {
    writeFileSync(join(path, 'pnpm-lock.yaml'), lock, { flag: 'wx' });
    args.push('--offline', '--frozen-lockfile');
  }
  const { status, error, stdout, stderr } = spawnSync(process.execPath, args, {
    cwd: path, timeout: 120000, encoding: 'utf8', windowsHide: true, env,
  });
  if (error) throw error;
  assert.equal(status, 0, stdout + stderr);
  assert.equal(readFileSync(join(path, 'package.json'), 'utf8'), manifest);
  if (lock) assert(readFileSync(join(path, 'pnpm-lock.yaml')).equals(lock), 'The frozen lockfile changed.');
  return path;
}

try {
  env = isolatedEnvironment(work, { online: true });
  const seed = install('seed', 'copy');
  const lock = readFileSync(join(seed, 'pnpm-lock.yaml'));
  const result = { platform: process.platform, arch: process.arch, node: process.version, dependencies, projectsPerGroup: 3 };
  if (allocation) {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    result.n27 = pkg.version;
    result.pnpm = pkg.dependencies.pnpm;
    result.lockfileSha256 = createHash('sha256').update(lock).digest('hex');
  }
  // Finish both groups before measuring. Even if the engine updates its store
  // while installing, both scans see the same store contents.
  const cases = ['copy', 'hardlink'].map(method =>
    [method, [1, 2, 3].map(n => install(method + n, method, lock))]);
  for (const [method, roots] of cases) {
    const meter = allocation ? allocationMeter() : null;
    const { projects, ...report } = await audit(roots, {
      redact: true, top: detail ? 5 : 0, topPackages: detail ? 5 : 0, largestPackages: detail ? 5 : 0,
      projectSharing: detail, linkScope: detail && allocation,
      includeStore: includeStore ? env.N27_STORE_DIR : undefined, compareStore,
      allocation, scanEntry: meter?.scanEntry,
    });
    // Keep the benchmark's existing totals alongside the native report
    // fields so the exact same sample can be rendered by auditHtml.
    if (meter) Object.assign(report.allocation, meter.verify(report, detail ? projects : undefined));
    const { projects: selected, ...typescript } = await audit(roots, { package: 'typescript', redact: true });
    assert.equal(typescript.matchedFolders, roots.length);
    if (detail) {
      const common = BigInt(report.sharedAcrossProjects.bytes);
      assert.equal(projects.reduce((sum, p) => sum + BigInt(p.sharing.onlyHereBytes), common),
        BigInt(report.uniqueFileBytes));
      if (method === 'copy') assert.equal(common, 0n);
      else assert(common >= BigInt(typescript.uniqueFileBytes));
      if (includeStore) {
        const across = report.sharedAcrossProjects;
        const sum = (key, initial) => projects.reduce((n, p) => n + BigInt(p.sharing[key]), BigInt(initial));
        assert.equal(sum('onlyHereStoreSharedBytes', across.storeSharedBytes), BigInt(report.store.sharedBytes));
        if (compareStore) {
          const copies = BigInt(report.store.separateCopies.bytes);
          assert.equal(sum('onlyHereStoreCopyBytes', across.storeCopyBytes), copies);
          // Each store file appears independently in all three copies,
          // or already shares an ID in all three hard-link installations.
          const { overlapBytes, totalBytes } = report.copyBreakdown;
          assert.equal(BigInt(overlapBytes), copies - copies / BigInt(roots.length));
          assert.equal(BigInt(totalBytes), BigInt(report.sameVolumeDuplicateBytes) + copies - BigInt(overlapBytes));
          for (const p of projects) {
            assert.equal(BigInt(p.sharing.onlyHereStoreCopyBytes) * BigInt(roots.length),
              BigInt(report.store.separateCopies.bytes));
          }
        }
      }
      const [largest] = report.largestPackages;
      assert.equal(largest.uniqueFileBytes, typescript.uniqueFileBytes);
      if (includeStore) {
        assert.equal(largest.storeSharedBytes, method === 'copy' ? '0' : typescript.uniqueFileBytes);
      }
      if (compareStore) {
        assert.equal(largest.storeCopyBytes, method === 'copy' ? typescript.uniqueFileBytes : '0');
        const rest = BigInt(report.otherPackageStoreCopyBytes) + BigInt(report.unattributedStoreCopyBytes);
        assert.equal(report.largestPackages.reduce((sum, row) => sum + BigInt(row.storeCopyBytes), rest),
          BigInt(report.store.separateCopies.bytes));
      }
    }
    result[method] = {
      ...(detail && { projects }), ...report, files: projects.reduce((total, p) => total + p.files, 0),
      typescript: { ...typescript, files: selected.reduce((total, p) => total + p.files, 0) },
    };
  }
  assert.equal(result.copy.files, result.hardlink.files);
  assert.equal(result.copy.hardlinkReuseBytes, '0');
  assert.equal(result.copy.typescript.files, result.hardlink.typescript.files);
  assert.equal(result.copy.typescript.logicalBytes, result.hardlink.typescript.logicalBytes);
  assert(BigInt(result.hardlink.typescript.hardlinkReuseBytes) > 0n);
  assert(BigInt(result.hardlink.hardlinkReuseBytes) > 0n, 'A volume that supports hard links is required.');
  result.uniqueFileDifferenceBytes = String(BigInt(result.copy.uniqueFileBytes) - BigInt(result.hardlink.uniqueFileBytes));
  if (includeStore) {
    const a = result.copy.store, b = result.hardlink.store;
    assert.equal(a.uniqueFileBytes, b.uniqueFileBytes);
    assert.equal(a.files, b.files);
    assert.equal(a.sharedBytes, '0');
    if (compareStore) {
      assert(BigInt(a.separateCopies.bytes) >= BigInt(result.copy.typescript.uniqueFileBytes));
      assert.equal(b.separateCopies.bytes, '0');
    }
    assert(BigInt(b.sharedBytes) >= BigInt(result.hardlink.typescript.uniqueFileBytes));
    const difference = BigInt(a.combinedUniqueFileBytes) - BigInt(b.combinedUniqueFileBytes);
    assert.equal(difference, BigInt(result.uniqueFileDifferenceBytes) + BigInt(b.sharedBytes));
    result.combinedDifferenceBytes = String(difference);
  }
  if (allocation) {
    const a = result.copy.allocation, b = result.hardlink.allocation;
    assert.equal(a.storeBytes, b.storeBytes);
    assert.equal(a.sharedBytes, '0');
    assert(BigInt(b.sharedBytes) > 0n, 'No allocated blocks reported for the shared dependency files.');
    result.combinedAllocationDifferenceBytes = String(BigInt(a.combinedBytes) - BigInt(b.combinedBytes));
  }
  console.log(JSON.stringify(result, null, 2));
} finally {
  cleanup();
}
