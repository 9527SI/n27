import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';

// Run the same checks on the packaged CLI and both managed skill launchers.
// The release test volumes support hard links. Compare counts from the
// generated package, independently of filesystem allocation or cluster size.
export function verifyOfflineDemo(result, { storeCopies = true } = {}) {
  const demo = JSON.parse(result);
  assert.equal(demo.offline, true);
  assert.equal(demo.runtimeResult, 42);
  assert.equal(demo.projectsPerMethod, 2);
  const size = BigInt(demo.copy.duplicateBytes);
  assert(size > 65536n);
  assert.equal(demo.copy.logicalBytes, String(2n * size));
  assert.equal(demo.copy.uniqueFileBytes, demo.copy.logicalBytes);
  assert.equal(demo.copy.sharedBytes, '0');
  assert.equal(demo.copy.storeSharedBytes, '0');
  if (storeCopies) assert.equal(demo.copy.storeCopyBytes, demo.copy.uniqueFileBytes);
  assert.deepEqual(demo.hardlink, {
    logicalBytes: demo.copy.logicalBytes, uniqueFileBytes: String(size),
    sharedBytes: String(size), duplicateBytes: '0', storeSharedBytes: String(size),
    ...(storeCopies && { storeCopyBytes: '0' }),
  });
  assert.equal(demo.uniqueFileDifferenceBytes, String(size));
  return demo;
}

// Exercise the actual packaged entry point in an isolated, offline project.
// The caller owns the temporary parent and removes it after the test.
export function checkReinstall(parent, bin, prefix = [], version = 'source') {
  const dir = mkdtempSync(join(parent, 'reinstall-'));
  const root = join(dir, 'app');
  const runtime = join(dir, 'runtime');
  const write = (cwd, name, value) => writeFileSync(join(cwd, name), value, { flag: 'wx' });
  const read = (cwd, name) => readFileSync(join(cwd, name), 'utf8');
  const manifest = JSON.stringify({
    name: 'sample', private: true,
    dependencies: { fixture: 'file:./local' },
    devDependencies: { tooling: 'file:./tools' },
  });
  function prepare(cwd) {
    for (const [folder, name] of [['local', 'fixture'], ['tools', 'tooling']]) {
      mkdirSync(join(cwd, folder), { recursive: true });
      write(cwd, folder + '/package.json', JSON.stringify({ name, version: '1.0.0' }));
      write(cwd, folder + '/index.js', 'module.exports = 42;');
    }
    write(cwd, 'package.json', manifest);
  }
  function run(cwd, args, status = 0, store = 'original', env = {}) {
    const result = spawnSync(bin, [...prefix, ...args], {
      cwd, encoding: 'utf8', windowsHide: true, timeout: 90000,
      env: {
        ...process.env, CI: 'true', N27_STORE_DIR: join(dir, store),
        npm_config_offline: 'true', npm_config_cache: join(dir, 'cache'),
        npm_config_userconfig: join(dir, 'empty.npmrc'), ...env,
      },
    });
    if (result.error) throw result.error;
    assert.equal(result.status, status, result.stdout + result.stderr);
    return status ? result.stdout + result.stderr : result.stdout;
  }

  write(dir, 'empty.npmrc', '');
  prepare(root);
  const revision = /^0\.1\.0-alpha\.(\d+)$/.exec(version);
  const firstLock = !revision || Number(revision[1]) >= 10;
  const alpha11 = !revision || Number(revision[1]) >= 11;
  const installedCheck = !revision || Number(revision[1]) >= 12;
  const legacy = ['0.1.0-alpha.4', '0.1.0-alpha.5'].includes(version);
  const checkLinks = !legacy && version !== '0.1.0-alpha.6';
  const conflicting = 'lockfile-only=true\nenable-modules-dir=false\nsymlink=false\n';
  write(root, '.npmrc', 'confirm-modules-purge=false\n' + (checkLinks ? conflicting : ''));
  const frozen = ['install', '--offline', '--frozen-lockfile'];
  if (firstLock) {
    run(root, ['lock', '--offline']);
    assert(!existsSync(join(root, 'node_modules')));
    assert.equal(read(root, 'package.json'), manifest);
    const lock = read(root, 'pnpm-lock.yaml');
    assert.match(lock, /devDependencies:/);
    assert.match(run(root, ['lock', '--offline'], 1), /first lockfile only/);
    assert.equal(read(root, 'pnpm-lock.yaml'), lock);
  }
  run(root, ['install', '--offline']);
  assert.equal(createRequire(join(root, 'package.json'))('fixture'), 42);
  write(root, 'node_modules/keep.txt', 'preserve this file');
  const files = ['package.json', 'pnpm-lock.yaml', 'node_modules/.modules.yaml', 'node_modules/keep.txt'];
  const snapshot = () => files.map(file => read(root, file));
  const before = snapshot();
  if (alpha11) {
    const invalid = join(dir, 'cannot relocate');
    assert.match(run(root, ['runtime', invalid], 1), /registry packages/);
    assert(!existsSync(invalid));
    const source = join(dir, 'standalone');
    const stage = join(dir, 'offline stage');
    const offlineStore = 'runtime-store';
    for (const name of ['files', 'index']) mkdirSync(join(dir, offlineStore, 'v10', name), { recursive: true });
    mkdirSync(source);
    write(source, 'package.json', JSON.stringify({ private: true, scripts: { postinstall: 'node missing.cjs' } }));
    write(source, '.env', 'private-test');
    run(source, ['lock', '--offline'], 0, offlineStore);
    const args = ['runtime', stage, '--no-optional'];
    if (!revision || Number(revision[1]) >= 19) {
      assert.match(run(root, ['runtime', invalid, '--check'], 1), /registry packages/);
      assert(!existsSync(invalid));
      const preview = JSON.parse(run(source, [...args, '--check', '--json'], 0, offlineStore));
      assert.equal(preview.mode, 'check');
      assert.equal(preview.store.targetVolume, 'same');
      assert.equal(preview.packagesVerified, false);
      assert.equal(preview.omitOptional, true);
      assert(!existsSync(stage));
      const report = JSON.parse(run(source, [...args, '--report-size', '--json'], 0, offlineStore));
      assert.equal(report.mode, 'installed');
      assert.equal(report.size.build, null);
      assert.equal(report.size.runtime.uniqueFileBytes, report.size.combinedUniqueFileBytes);
    } else {
      run(source, args, 0, offlineStore);
    }
    assert.deepEqual(readdirSync(stage).sort(), ['.gitignore', '.npmignore', 'node_modules', 'package.json', 'pnpm-lock.yaml']);
    for (const file of ['package.json', 'pnpm-lock.yaml']) assert.equal(read(stage, file), read(source, file));
    assert.deepEqual(JSON.parse(read(stage, 'node_modules/.modules.yaml')).included,
      { dependencies: true, devDependencies: false, optionalDependencies: false });
    const missing = run(root, ['add', '@scope/alias@../missing-local', '--offline'], 1);
    assert.match(missing, /local package directory/);
    assert.deepEqual(snapshot(), before);
    assert(!existsSync(join(root, 'node_modules', '@scope')));
  }
  if (firstLock) {
    const temp = join(dir, 'demo temp');
    mkdirSync(temp);
    const prior = readdirSync(root);
    const result = run(root, ['demo', '--json'], 0, 'unused-store', {
      TMP: temp, TEMP: temp, TMPDIR: temp, N27_LANG: 'ja',
      npm_config_pack_destination: join(dir, 'unused-output'),
      npm_config_cache_dir: join(dir, 'unused-cache'),
    });
    verifyOfflineDemo(result, { storeCopies: alpha11 });
    assert(!result.includes('unused-') && !result.includes('demo temp'));
    assert.deepEqual(snapshot(), before);
    assert.deepEqual(readdirSync(root), prior);
    assert.deepEqual(readdirSync(temp), []);
    for (const name of ['unused-store', 'unused-output', 'unused-cache']) assert(!existsSync(join(dir, name)));
    console.log('Offline demo loaded four apps and left the project, store settings and temporary parent intact.');
    const reserved = join(root, 'node_modules', 'private-store');
    const rejected = run(root, frozen, 1, 'unused-store', { N27_STORE_DIR: '', npm_config_store_dir: reserved });
    assert.match(rejected, /N27_STORE_DIR/);
    assert(!existsSync(reserved));
    assert.deepEqual(snapshot(), before);
  }
  assert.match(run(root, frozen, 1, 'different'), /store-mismatch|ABORTED_REMOVE_MODULES_DIR_NO_TTY/);
  assert.deepEqual(snapshot(), before);
  run(root, frozen, 0, 'original', legacy ? {} : { npm_config_production: 'true' });
  assert.equal(read(root, 'node_modules/keep.txt'), 'preserve this file');
  console.log('Store change stopped without rewriting dependencies. Original-store reinstall passed.');
  if (legacy) return;

  const prod = ['install', '--prod', '--offline'];
  assert.equal(read(root, 'node_modules/tooling/index.js'), 'module.exports = 42;');
  const after = snapshot();
  assert.match(run(root, prod, 1), /production-layout/);
  assert.deepEqual(snapshot(), after);
  assert.equal(read(root, 'node_modules/tooling/index.js'), 'module.exports = 42;');

  prepare(runtime);
  const lock = read(root, 'pnpm-lock.yaml');
  write(runtime, 'pnpm-lock.yaml', lock);
  write(runtime, '.npmrc', 'only=dev\ndev=true\noptional=true\n' + (checkLinks ? conflicting : 'lockfile-only=true\n'));
  const doctor = ['doctor', '--prod', '--redact', '--json'];
  assert.equal(JSON.parse(run(runtime, doctor)).blocked, false);
  run(runtime, prod);
  assert.equal(createRequire(join(runtime, 'package.json'))('fixture'), 42);
  assert.equal(JSON.parse(run(runtime, doctor)).production, true);
  if (installedCheck) {
    const check = ['doctor', '--installed', '--redact', '--json'];
    assert.equal(JSON.parse(run(root, check)).projects[0].direct.verified, 2);
    assert.equal(JSON.parse(run(runtime, [...check, '--prod'])).projects[0].direct.verified, 1);
  }
  run(runtime, [...prod, '--frozen-lockfile']);
  assert.equal(read(runtime, 'node_modules/fixture/index.js'), 'module.exports = 42;');
  assert(!existsSync(join(runtime, 'node_modules', 'tooling')));
  assert.equal(read(runtime, 'package.json'), manifest);
  assert.equal(read(runtime, 'pnpm-lock.yaml'), lock);
  assert.match(run(runtime, ['add', '-D', 'file:./tools', '--offline'], 1), /excludes devDependencies/);
  console.log('The deployment copy skipped development packages and preserved its frozen lockfile.');

  if (checkLinks && version !== '0.1.0-alpha.7') {
    // The runtime used the normal optional selection. An explicit change
    // must stop without touching any of the installed packages.
    const filter = ['--prod', '--no-optional'];
    assert.match(run(runtime, ['doctor', ...filter, '--redact', '--json'], 1), /optional-layout/);
    assert.match(run(runtime, ['install', ...filter, '--offline'], 1), /optional-layout/);
    assert.equal(read(runtime, 'node_modules/fixture/index.js'), 'module.exports = 42;');
    assert.equal(read(runtime, 'pnpm-lock.yaml'), lock);
    const reduced = join(dir, 'reduced runtime');
    prepare(reduced);
    write(reduced, 'pnpm-lock.yaml', lock);
    write(reduced, '.npmrc', 'optional=true\n');
    run(reduced, ['install', ...filter, '--offline']);
    const status = JSON.parse(run(reduced, ['doctor', ...filter, '--redact', '--json']));
    assert.deepEqual(status.projects[0].included, { dependencies: true, devDependencies: false, optionalDependencies: false });
    assert.equal(createRequire(join(reduced, 'package.json'))('fixture'), 42);
    assert.equal(read(reduced, 'pnpm-lock.yaml'), lock);
  }

  if (!checkLinks) return;
  const imported = join(dir, 'npm project');
  prepare(imported);
  const npmLock = JSON.stringify({
    name: 'sample', lockfileVersion: 3, requires: true,
    packages: {
      '': JSON.parse(manifest),
      local: { name: 'fixture', version: '1.0.0' },
      tools: { name: 'tooling', version: '1.0.0', dev: true },
      'node_modules/fixture': { resolved: 'local', link: true },
      'node_modules/tooling': { resolved: 'tools', link: true },
    },
  });
  write(imported, 'package-lock.json', npmLock);
  write(imported, '.npmrc', conflicting);
  mkdirSync(join(imported, 'node_modules'));
  write(imported, 'node_modules/keep.txt', 'old install');
  run(imported, ['install', '--migrate']);
  const load = createRequire(join(imported, 'package.json'));
  assert.equal(load('fixture'), 42);
  assert.equal(load('tooling'), 42);
  assert.equal(read(imported, '.npmrc'), conflicting);
  assert.equal(read(imported, 'package-lock.json'), npmLock);
  const saved = JSON.parse(run(imported, ['backups', '--measure', '--redact', '--json']));
  assert.equal(saved.needsAttention, false);
  assert.equal(saved.backups.length, 1);
  assert.equal(saved.backups[0].integrity, 'verified');
  assert.equal(saved.originals.logicalBytes, String(Buffer.byteLength('old install')));
  if (firstLock) {
    const compared = JSON.parse(run(imported, ['backups', '--compare', '--redact', '--json']));
    assert.equal(compared.needsAttention, false);
    assert.deepEqual(compared.originals, saved.originals);
    assert.equal(compared.comparison.sharedBytes, '0');
    assert.equal(compared.comparison.onlyBackupBytes, saved.originals.uniqueFileBytes);
    assert.equal(BigInt(compared.comparison.combinedUniqueFileBytes),
      BigInt(saved.originals.uniqueFileBytes) + BigInt(compared.comparison.active.uniqueFileBytes));
  }
  console.log('Migrated offline, loaded runtime and development packages, and verified the original backup.');
}
