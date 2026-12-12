import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { audit } from '../src/audit/index.mjs';

const cli = fileURLToPath(new URL('../bin/n27.mjs', import.meta.url));
const args = process.argv.slice(2);
const detail = args.includes('--detail');
const compareStore = args.includes('--include-store');
if (args.length !== Number(detail) + Number(compareStore)) {
  throw new Error('Usage: npm run bench:sharing -- [--detail] [--include-store]');
}
const tmp = realpathSync(tmpdir());
const work = mkdtempSync(join(tmp, 'n27-sharing-'));
const store = join(work, 'store');
const dependencies = { typescript: '5.9.3', 'is-odd': '3.0.1', 'is-number': '7.0.0' };
const manifest = JSON.stringify({ name: 'sharing-fixture', private: true, dependencies });
const seed = join(work, 'seed');

function install(name, method, frozen) {
  const path = join(work, name);
  mkdirSync(path);
  writeFileSync(join(path, 'package.json'), manifest);
  const args = [cli, 'install', '--import-method', method];
  if (frozen) {
    copyFileSync(join(seed, 'pnpm-lock.yaml'), join(path, 'pnpm-lock.yaml'));
    args.push('--offline', '--frozen-lockfile');
  }
  const { status, error, stdout, stderr } = spawnSync(process.execPath, args, {
    cwd: path, timeout: 120000, encoding: 'utf8',
    env: { ...process.env, CI: 'true', N27_STORE_DIR: store, npm_config_registry: 'https://registry.npmjs.org/' },
  });
  if (error) throw error;
  assert.equal(status, 0, stdout + stderr);
  return path;
}

try {
  install('seed', 'copy', false);
  const result = { platform: process.platform, arch: process.arch, node: process.version, dependencies, projectsPerGroup: 3 };
  // Finish both groups before measuring. Even if the engine updates its store
  // while installing, both scans see the same store contents.
  const cases = ['copy', 'hardlink'].map(method =>
    [method, [1, 2, 3].map(n => install(method + n, method, true))]);
  for (const [method, roots] of cases) {
    const { projects, ...report } = await audit(roots, {
      redact: true, top: detail ? 5 : 0, topPackages: detail ? 5 : 0, largestPackages: detail ? 5 : 0,
      projectSharing: detail, includeStore: compareStore ? store : undefined,
    });
    const { projects: selected, ...typescript } = await audit(roots, { package: 'typescript', redact: true });
    assert.equal(typescript.matchedFolders, roots.length);
    if (detail) {
      const common = BigInt(report.sharedAcrossProjects.bytes);
      assert.equal(projects.reduce((sum, p) => sum + BigInt(p.sharing.onlyHereBytes), common),
        BigInt(report.uniqueFileBytes));
      if (method === 'copy') assert.equal(common, 0n);
      else assert(common >= BigInt(typescript.uniqueFileBytes));
      const [largest] = report.largestPackages;
      assert.equal(largest.uniqueFileBytes, typescript.uniqueFileBytes);
      if (compareStore) {
        assert.equal(largest.storeSharedBytes, method === 'copy' ? '0' : typescript.uniqueFileBytes);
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
  if (compareStore) {
    const a = result.copy.store, b = result.hardlink.store;
    assert.equal(a.uniqueFileBytes, b.uniqueFileBytes);
    assert.equal(a.files, b.files);
    assert.equal(a.sharedBytes, '0');
    assert(BigInt(b.sharedBytes) >= BigInt(result.hardlink.typescript.uniqueFileBytes));
    const difference = BigInt(a.combinedUniqueFileBytes) - BigInt(b.combinedUniqueFileBytes);
    assert.equal(difference, BigInt(result.uniqueFileDifferenceBytes) + BigInt(b.sharedBytes));
    result.combinedDifferenceBytes = String(difference);
  }
  console.log(JSON.stringify(result, null, 2));
} finally {
  assert.match(relative(tmp, realpathSync(work)), /^n27-sharing-[a-z0-9]+$/i);
  rmSync(work, { recursive: true, force: true, maxRetries: 4 });
}
