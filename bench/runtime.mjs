import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { audit } from '../src/index.mjs';
import { walk } from '../src/audit/walk.mjs';
import { isolatedEnvironment } from '../src/engine/isolated-environment.mjs';
import { createScratch } from '../src/scratch.mjs';

const cli = fileURLToPath(new URL('../bin/n27.mjs', import.meta.url));
const args = process.argv.slice(2);
const stage = args.length === 1 && args[0] === '--stage';
if (args.length && !stage) throw new Error('Usage: npm run bench:runtime -- [--stage]');
const { path: root, cleanup } = createScratch('n27-runtime-');
const spec = {
  name: 'runtime-fixture', private: true,
  dependencies: { 'is-odd': '3.0.1' },
  devDependencies: { typescript: '5.9.3' },
};
const manifest = JSON.stringify(spec);
const options = { linksOnly: true, redact: true };

// Keep the metadata cache visible. Registry versions can change this cost
// independently of the exact dependency versions in the generated lock.
async function inventory(directory) {
  let files = 0, bytes = 0n;
  if (existsSync(directory)) await walk(directory, (_, s) => {
    files++;
    bytes += s.size;
  });
  return { files, logicalBytes: String(bytes) };
}

// Compare adding a separate offline runtime to the exact same warm build.
// Take all three measurements after the engine finishes updating its store.
async function stageRuntime(run, build, store, lock) {
  const methods = ['copy', 'hardlink'];
  const summaries = new Map();
  const folder = method => join(root, method + '-runtime');
  for (const method of methods) {
    const path = folder(method);
    const args = ['runtime', path, '--import-method', method];
    const plan = JSON.parse(run(...args, '--check', '--json'));
    assert.equal(plan.mode, 'check');
    assert.equal(plan.requestedImportMethod, method);
    assert.equal(plan.store.targetVolume, 'same');
    assert.equal(plan.packagesVerified, false);
    assert(!existsSync(path));
    const output = run(...args, '--report-size', '--json');
    assert(!output.includes(root) && !output.includes('typescript') && !output.includes('is-odd'));
    const installed = JSON.parse(output);
    assert.equal(installed.mode, 'installed');
    assert(installed.size);
    summaries.set(method, installed.size);
    const entry = join(path, 'package.json');
    assert.equal(readFileSync(entry, 'utf8'), manifest);
    assert.equal(readFileSync(join(path, 'pnpm-lock.yaml'), 'utf8'), lock);
    assert.equal(createRequire(entry)('is-odd')(3), true);
    const compiler = await audit([path], { ...options, package: 'typescript' });
    assert.equal(compiler.matchedFolders, 0);
  }
  const baseline = await audit([build], { ...options, includeStore: store });
  const result = { buildAndStoreBytes: baseline.store.combinedUniqueFileBytes };
  for (const method of methods) {
    const path = folder(method);
    const report = await audit([build, path], { ...options, projectSharing: true, includeStore: store });
    const runtime = report.projects[1].sharing;
    const size = summaries.get(method);
    assert.equal(size.combinedUniqueFileBytes, report.uniqueFileBytes);
    for (const field of ['uniqueFileBytes', 'sharedBytes', 'onlyHereBytes']) {
      assert.equal(size.runtime[field], runtime[field]);
      assert.equal(size.build[field], report.projects[0].sharing[field]);
    }
    assert.equal(BigInt(size.runtime.onlyHereBytes) + BigInt(size.build.uniqueFileBytes),
      BigInt(size.combinedUniqueFileBytes));
    const extra = BigInt(report.store.combinedUniqueFileBytes) - BigInt(result.buildAndStoreBytes);
    assert.equal(report.store.uniqueFileBytes, baseline.store.uniqueFileBytes);
    assert.equal(extra, BigInt(runtime.onlyHereBytes) - BigInt(runtime.onlyHereStoreSharedBytes));
    const inputs = ['package.json', 'pnpm-lock.yaml', '.gitignore', '.npmignore'];
    const inputBytes = inputs.reduce((n, file) => n + readFileSync(join(path, file)).length, 0);
    result[method] = {
      runtimeUniqueFileBytes: runtime.uniqueFileBytes, sharedWithBuildBytes: runtime.sharedBytes,
      addedDependencyAndStoreBytes: String(extra), inputAndIgnoreBytes: inputBytes,
      totalAddedBytes: String(extra + BigInt(inputBytes)),
    };
  }
  assert.equal(result.copy.sharedWithBuildBytes, '0');
  assert(BigInt(result.hardlink.sharedWithBuildBytes) > 0n);
  result.differenceBytes = String(BigInt(result.copy.totalAddedBytes) - BigInt(result.hardlink.totalAddedBytes));
  assert(BigInt(result.differenceBytes) > 0n);
  return result;
}

async function measure(name, production) {
  const cwd = join(root, name);
  const store = join(root, name + '-store');
  const metadata = join(root, name + '-metadata');
  mkdirSync(cwd);
  const file = join(cwd, 'package.json');
  const lockfile = join(cwd, 'pnpm-lock.yaml');
  writeFileSync(file, manifest, { flag: 'wx' });
  const settings = join(root, name + '-environment');
  mkdirSync(settings);
  const env = { ...isolatedEnvironment(settings, { online: true }), N27_STORE_DIR: store, npm_config_cache_dir: metadata };
  function run(...args) {
    const result = spawnSync(process.execPath, [cli, ...args], {
      cwd, env, timeout: 120000, windowsHide: true, encoding: 'utf8',
    });
    if (result.error) throw result.error;
    assert.equal(result.status, 0, result.stdout + result.stderr);
    return result.stdout.trim();
  }
  run('lock');
  assert(!existsSync(join(cwd, 'node_modules')));
  const lock = readFileSync(lockfile, 'utf8');
  assert.match(lock, /typescript@5\.9\.3/);
  const resolution = {
    lockfileBytes: Buffer.byteLength(lock),
    metadata: await inventory(metadata),
    store: await inventory(store),
  };
  run('install', '--frozen-lockfile', '--import-method', 'hardlink', ...(production ? ['--prod'] : []));
  assert.equal(readFileSync(file, 'utf8'), manifest);
  assert.equal(readFileSync(lockfile, 'utf8'), lock);
  assert.equal(createRequire(file)('is-odd')(3), true);
  const all = await audit([cwd], { ...options, includeStore: store });
  const compiler = await audit([cwd], { ...options, package: 'typescript' });
  assert.equal(compiler.matchedFolders, production ? 0 : 1);
  return {
    ...(stage && !production && { staged: await stageRuntime(run, cwd, store, lock) }),
    lock, resolution, projectUniqueFileBytes: all.uniqueFileBytes, compilerUniqueFileBytes: compiler.uniqueFileBytes,
    store: all.store, metadata: await inventory(metadata),
  };
}

try {
  // Equal-length directory names keep generated path metadata comparable.
  const { lock: a, ...development } = await measure('build', false);
  const { lock: b, ...production } = await measure('serve', true);
  assert.equal(a, b, 'The two fresh lockfiles differ. Repeat with the same registry metadata.');
  const difference = BigInt(development.store.combinedUniqueFileBytes) - BigInt(production.store.combinedUniqueFileBytes);
  assert(BigInt(development.compilerUniqueFileBytes) > 0n);
  assert.equal(production.compilerUniqueFileBytes, '0');
  assert(BigInt(development.store.sharedBytes) >= BigInt(development.compilerUniqueFileBytes));
  assert(BigInt(production.store.sharedBytes) > 0n);
  assert(difference > 0n);
  console.log(JSON.stringify({
    platform: process.platform, arch: process.arch, node: process.version,
    dependencies: spec.dependencies, devDependencies: spec.devDependencies,
    development, production, combinedDifferenceBytes: String(difference),
  }, null, 2));
} finally {
  cleanup();
}
