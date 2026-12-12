import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { releaseFiles } from './release-files.mjs';
import { fetchAsset } from './download-asset.mjs';
import assert from 'node:assert/strict';
import { checkSkill } from './check-skill.mjs';
import { checkReinstall } from './check-reinstall.mjs';
import { verifyInspect } from './verify-inspect.mjs';
import { createScratch } from '../src/scratch.mjs';

const [version = process.env.N27_RELEASE_VERSION, expected = process.env.N27_RELEASE_CHECKSUM] = process.argv.slice(2);
if (!/^[0-9]+\.[0-9]+\.[0-9]+(?:-alpha\.[0-9]+)?$/.test(version) || !/^[a-f0-9]{64}$/.test(expected)) {
  throw new Error('Usage: npm run test:downloads -- VERSION SHA256_OF_SHA256SUMS');
}
const npm = process.env.npm_execpath;
if (!npm) throw new Error('Run with npm run test:downloads.');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

const { path: scratch, cleanup } = createScratch('n27-download-');
const sample = join(scratch, 'sample project');
const tgz = 'n27-' + version + '.tgz';
const zip = 'n27-windows-' + version + '.zip';
const inspector = 'n27-inspect-' + version + '.mjs';

function run(bin, args, cwd = sample) {
  const result = spawnSync(bin, args, {
    cwd, windowsHide: true, timeout: 90000, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024,
    env: {
      ...process.env, N27_STORE_DIR: join(scratch, 'store'), npm_config_offline: 'true',
      npm_config_cache: join(scratch, 'empty-cache'), CI: 'true',
    },
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return result.stdout.trim();
}

try {
  const sums = await fetchAsset(version, 'SHA256SUMS');
  assert.equal(digest(sums), expected, 'SHA256SUMS differs from the published digest');
  const checks = sums.toString('utf8').split(/\r?\n/);
  const files = releaseFiles(version);
  const types = 'n27-inspect-' + version + '.d.mts';
  for (const asset of files) {
    if (asset === zip && process.platform !== 'win32') continue;
    const data = await fetchAsset(version, asset);
    const hash = digest(data);
    assert(checks.includes(hash + '  ' + asset), 'Bad checksum for ' + asset);
    writeFileSync(join(scratch, asset), data, { flag: 'wx' });
    console.log(asset, data.length + ' bytes', 'sha256:' + hash);
    if (asset === inspector) verifyInspect(scratch, join(scratch, inspector), version);
  }
  mkdirSync(sample);
  writeFileSync(join(sample, 'package.json'), '{"name":"sample","private":true}');
  run(process.execPath, [npm, 'install', '--prefix', './tools', '--offline', '--ignore-scripts',
    '--no-audit', '--no-fund', './' + tgz], scratch);
  const legacyPackage = /^0\.1\.0-alpha\.(\d+)$/.exec(version);
  const name = legacyPackage && Number(legacyPackage[1]) < 19 ? 'n27' : '@9527si/n27';
  const installed = join(scratch, 'tools', 'node_modules', name);
  const metadata = JSON.parse(readFileSync(join(installed, 'package.json'), 'utf8'));
  assert.equal(metadata.name, name);
  assert.equal(metadata.version, version);
  if (files.includes(types)) {
    assert.deepEqual(readFileSync(join(scratch, types)), readFileSync(join(installed, 'src', 'index.d.mts')),
      'Standalone declarations differ from the released package');
  }
  const cli = join(installed, 'bin', 'n27.mjs');
  assert.equal(run(process.execPath, [cli, '--version']), version);
  const hasSkill = !legacyPackage || Number(legacyPackage[1]) >= 13;
  if (hasSkill) checkSkill(scratch, cli, version);
  if (version !== '0.1.0-alpha.3') checkReinstall(scratch, process.execPath, [cli], version);
  run(process.execPath, [cli, 'install', '--offline']);
  run(process.execPath, [cli, 'install', '--offline', '--frozen-lockfile']);
  const audit = JSON.parse(run(process.execPath, [cli, 'audit', '--redact', '--json']));
  assert.equal(audit.projects.length, 1);
  if (process.platform === 'win32') {
    const tar = join(process.env.SystemRoot, 'System32', 'tar.exe');
    const folder = 'n27-windows-' + version;
    const members = run(tar, ['-t', '-f', zip], scratch).split(/\r?\n/);
    for (const name of members) {
      assert(name.startsWith(folder + '/') && !name.split(/[\\/]/).includes('..') && !name.includes(':'));
    }
    run(tar, ['-x', '-f', zip], scratch);
    const portable = join(scratch, 'portable');
    run(process.execPath, [join(scratch, folder, 'setup.mjs'), '--dir', portable, '--no-path']);
    const legacy = version === '0.1.0-alpha.3';
    const bin = legacy ? join(portable, 'bin', 'n27.exe') : process.execPath;
    const prefix = legacy ? [] : [join(portable, 'bin', 'n27.mjs')];
    assert.equal(run(bin, [...prefix, '--version']), version);
    if (!legacy) {
      const direct = join(scratch, folder, 'n27.mjs');
      assert.equal(run(process.execPath, [direct, '--version']), version);
      if (hasSkill) checkSkill(scratch, direct, version);
      checkReinstall(scratch, process.execPath, [direct], version);
      checkReinstall(scratch, bin, prefix, version);
    }
    run(bin, [...prefix, 'install', '--offline', '--frozen-lockfile']);
    assert.equal(JSON.parse(run(bin, [...prefix, 'doctor', '--redact', '--json'])).blocked, false);
  }
  console.log('Verified the public release downloads and offline installation on ' + process.platform + '.');
} finally {
  cleanup();
}
