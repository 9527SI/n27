import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { audit } from '../src/audit/index.mjs';

const cli = fileURLToPath(new URL('../bin/n27.mjs', import.meta.url));
const detail = process.argv[2] === '--detail';
if (process.argv.length > (detail ? 3 : 2)) throw new Error('Usage: npm run bench:sharing -- [--detail]');
const tmp = realpathSync(tmpdir());
const work = mkdtempSync(join(tmp, 'n27-sharing-'));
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
    env: { ...process.env, CI: 'true', N27_STORE_DIR: join(work, 'store'), npm_config_registry: 'https://registry.npmjs.org/' },
  });
  if (error) throw error;
  assert.equal(status, 0, stdout + stderr);
  return path;
}

try {
  install('seed', 'copy', false);
  const result = { platform: process.platform, arch: process.arch, node: process.version, dependencies, projectsPerGroup: 3 };
  for (const method of ['copy', 'hardlink']) {
    const roots = [1, 2, 3].map(n => install(method + n, method, true));
    const { projects, ...report } = await audit(roots, { redact: true, top: detail ? 5 : 0, topPackages: detail ? 5 : 0 });
    const { projects: selected, ...typescript } = await audit(roots, { package: 'typescript', redact: true });
    assert.equal(typescript.matchedFolders, roots.length);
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
  console.log(JSON.stringify(result, null, 2));
} finally {
  assert.match(relative(tmp, realpathSync(work)), /^n27-sharing-[a-z0-9]+$/i);
  rmSync(work, { recursive: true, force: true, maxRetries: 4 });
}
