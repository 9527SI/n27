import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { audit } from '../src/audit/index.mjs';
import { walk } from '../src/audit/walk.mjs';
import { isolatedEnvironment } from '../src/engine/isolated-environment.mjs';
import { createScratch } from '../src/scratch.mjs';
import { allocationMeter } from './allocation.mjs';

if (process.argv.length !== 2) throw new Error('Usage: npm run bench:versions');
const cli = fileURLToPath(new URL('../bin/n27.mjs', import.meta.url));
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const sha256 = data => createHash('sha256').update(data).digest('hex');

// Each project keeps its own pinned release. Reuse its exact manifest and
// lockfile across the seed, copy and hard-link installs.
const releases = [
  ['5.9.2', 'sha512-CWBzXQrc/qOkhidw1OzBTQuYRbfyxDXJMVJ1XNwUHGROVmuaeiEm3OslpZ1RV96d7SKKjZKrSJu3+t/xlw3R9A=='],
  ['5.9.3', 'sha512-jl1vZzPDinLr9eUt3J/t7V6FgNEw9QjvBPdysz9KfQDD41fQrC2Y4vKQdiaUpFT4bXlb1RHhLpp8wtm6M5TgSw=='],
].map(([version, integrity]) => ({
  version,
  manifest: JSON.stringify({ name: 'version-example', private: true, dependencies: { typescript: version } }),
  lock: `lockfileVersion: '9.0'

settings:
  autoInstallPeers: true
  excludeLinksFromLockfile: false

importers:

  .:
    dependencies:
      typescript:
        specifier: ${version}
        version: ${version}

packages:

  typescript@${version}:
    resolution: {integrity: ${integrity}}
    engines: {node: '>=14.17'}
    hasBin: true

snapshots:

  typescript@${version}: {}
`,
}));

// Resolve as the app would, without executing code from the registry.
async function inventory(root, version) {
  const resolve = createRequire(join(root, 'package.json')).resolve;
  const manifest = resolve('typescript/package.json');
  const base = dirname(manifest);
  assert(relative(root, base).startsWith('node_modules' + sep + '.pnpm' + sep));
  assert.equal(JSON.parse(readFileSync(manifest, 'utf8')).version, version);
  assert.equal(resolve('typescript'), join(base, 'lib', 'typescript.js'));
  const files = new Map();
  await walk(base, (path, stat) => {
    files.set(relative(base, path), { digest: sha256(readFileSync(path)), size: stat.size });
  });
  return files;
}

async function measure(roots, store) {
  const options = { linksOnly: true, redact: true };
  const meter = allocationMeter();
  const all = await audit(roots, { ...options, includeStore: store, allocation: true, scanEntry: meter.scanEntry });
  const allocation = meter.report(all);
  assert.equal(allocation.projectsBytes, all.allocation.bytes);
  const ts = await audit(roots, { ...options, package: 'typescript', projectSharing: true });
  assert.equal(ts.matchedFolders, 2);
  return {
    typescript: {
      files: ts.projects.map(p => p.files), logicalBytes: ts.logicalBytes,
      uniqueFileBytes: ts.uniqueFileBytes, shared: ts.sharedAcrossProjects,
    },
    logicalBytes: all.logicalBytes, uniqueFileBytes: all.uniqueFileBytes, store: all.store, allocation,
  };
}

const { path, verify, cleanup } = createScratch('n27-versions-');
try {
  const env = isolatedEnvironment(path, { online: true });
  function install(group, method, offline) {
    return releases.map(({ version, manifest, lock }, i) => {
      verify();
      const root = join(path, group + i);
      mkdirSync(root);
      writeFileSync(join(root, 'package.json'), manifest, { flag: 'wx' });
      writeFileSync(join(root, 'pnpm-lock.yaml'), lock, { flag: 'wx' });
      const args = [cli, 'install', '--frozen-lockfile', '--import-method', method];
      if (offline) args.push('--offline');
      const result = spawnSync(process.execPath, args, { cwd: root, env, timeout: 120000, windowsHide: true });
      if (result.error) throw result.error;
      assert.equal(result.status, 0, 'TypeScript ' + version + ' installation failed in ' + group);
      assert.equal(readFileSync(join(root, 'package.json'), 'utf8'), manifest);
      assert.equal(readFileSync(join(root, 'pnpm-lock.yaml'), 'utf8'), lock);
      return root;
    });
  }
  install('seed', 'hardlink', false);
  env.npm_config_offline = 'true';
  const copies = install('copy', 'copy', true);
  const links = install('link', 'hardlink', true);
  verify();

  // Independently compare file contents before counting the IDs pnpm shared.
  const contents = [], compilers = [];
  for (const [i, { version }] of releases.entries()) {
    const files = await inventory(copies[i], version);
    assert.deepEqual(await inventory(links[i], version), files);
    compilers.push(files.get(join('lib', 'typescript.js')).digest);
    contents.push(new Map([...files.values()].map(({ digest, size }) => [digest, size])));
  }
  assert.notEqual(compilers[0], compilers[1]);
  const matches = [...contents[0]].filter(([digest]) => contents[1].has(digest));
  const bytes = matches.reduce((sum, [, size]) => sum + size, 0n);
  // These two pinned archives have no duplicates within either release.
  assert.equal(matches.length, 127);
  assert.equal(bytes, 7687169n);
  const copy = await measure(copies, env.N27_STORE_DIR);
  const hardlink = await measure(links, env.N27_STORE_DIR);
  assert.deepEqual(copy.typescript.files, [132, 132]);
  assert.deepEqual(contents.map(group => group.size), copy.typescript.files);
  assert.deepEqual(copy.typescript.files, hardlink.typescript.files);
  assert.equal(copy.typescript.logicalBytes, hardlink.typescript.logicalBytes);
  assert.equal(copy.typescript.logicalBytes, copy.typescript.uniqueFileBytes);
  assert.equal(BigInt(copy.typescript.uniqueFileBytes) - BigInt(hardlink.typescript.uniqueFileBytes), bytes);
  assert.deepEqual(copy.typescript.shared, { files: 0, bytes: '0' });
  assert.deepEqual(hardlink.typescript.shared, { files: matches.length, bytes: String(bytes) });
  assert.equal(copy.store.uniqueFileBytes, hardlink.store.uniqueFileBytes);
  assert.equal(hardlink.store.sharedBytes, hardlink.typescript.uniqueFileBytes);
  assert.equal(copy.allocation.storeBytes, hardlink.allocation.storeBytes);
  assert.equal(copy.allocation.sharedBytes, '0');
  assert(BigInt(hardlink.allocation.sharedBytes) > 0n);
  const difference = key => String(BigInt(copy.allocation[key]) - BigInt(hardlink.allocation[key]));
  console.log(JSON.stringify({
    platform: process.platform, arch: process.arch, node: process.version, n27: pkg.version, pnpm: pkg.dependencies.pnpm,
    typescript: releases.map(({ version, lock }) => ({ version, lockfileSha256: sha256(lock) })),
    copy, hardlink,
    projectAllocationDifferenceBytes: difference('projectsBytes'),
    combinedAllocationDifferenceBytes: difference('combinedBytes'),
  }, null, 2));
} finally {
  cleanup();
}
