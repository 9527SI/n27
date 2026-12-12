import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { checkReinstall } from './check-reinstall.mjs';

const [version = process.env.N27_RELEASE_VERSION, expected = process.env.N27_RELEASE_CHECKSUM] = process.argv.slice(2);
if (!/^[0-9]+\.[0-9]+\.[0-9]+-alpha\.[0-9]+$/.test(version) || !/^[a-f0-9]{64}$/.test(expected)) {
  throw new Error('Usage: npm run test:downloads -- VERSION SHA256_OF_SHA256SUMS');
}
const npm = process.env.npm_execpath;
if (!npm) throw new Error('Run with npm run test:downloads.');
const url = 'https://github.com/9527SI/n27/releases/download/v' + version + '/';
const assetHost = new Set(['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com']);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

async function fetchAsset(name) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await fetch(url + name, { signal: AbortSignal.timeout(90000) });
      const target = new URL(response.url);
      if (!assetHost.has(target.hostname) || target.protocol !== 'https:') throw new Error('Unexpected download location.');
      if (!response.ok) throw new Error('HTTP ' + response.status);
      return Buffer.from(await response.arrayBuffer());
    } catch (error) {
      // Never log signed redirect URLs.
      const reason = error.cause?.code ?? (error.message.startsWith('HTTP ') ? error.message : error.name);
      console.warn(name + ' attempt ' + attempt + ': ' + reason);
      if (attempt === 3) throw new Error('Cannot download ' + name);
      await delay(attempt * 2000);
    }
  }
}

const temp = realpathSync(tmpdir());
const scratch = mkdtempSync(join(temp, 'n27-download-'));
const sample = join(scratch, 'sample project');
const tgz = 'n27-' + version + '.tgz';
const zip = 'n27-windows-' + version + '.zip';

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
  const sums = await fetchAsset('SHA256SUMS');
  assert.equal(digest(sums), expected, 'SHA256SUMS differs from the published digest');
  const checks = sums.toString('utf8').split(/\r?\n/);
  for (const asset of process.platform === 'win32' ? [tgz, zip] : [tgz]) {
    const data = await fetchAsset(asset);
    const hash = digest(data);
    assert(checks.includes(hash + '  ' + asset), 'Bad checksum for ' + asset);
    writeFileSync(join(scratch, asset), data, { flag: 'wx' });
    console.log(asset, data.length + ' bytes', 'sha256:' + hash);
  }
  mkdirSync(sample);
  writeFileSync(join(sample, 'package.json'), '{"name":"sample","private":true}');
  run(process.execPath, [npm, 'install', '--prefix', './tools', '--offline', '--ignore-scripts',
    '--no-audit', '--no-fund', './' + tgz], scratch);
  const cli = join(scratch, 'tools', 'node_modules', 'n27', 'bin', 'n27.mjs');
  assert.equal(run(process.execPath, [cli, '--version']), version);
  if (version !== '0.1.0-alpha.3') checkReinstall(scratch, process.execPath, [cli]);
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
      checkReinstall(scratch, process.execPath, [direct]);
      checkReinstall(scratch, bin, prefix);
    }
    run(bin, [...prefix, 'install', '--offline', '--frozen-lockfile']);
    assert.equal(JSON.parse(run(bin, [...prefix, 'doctor', '--redact', '--json'])).blocked, false);
  }
  console.log('Verified the public release downloads and offline installation on ' + process.platform + '.');
} finally {
  assert.match(relative(temp, realpathSync(scratch)), /^n27-download-[a-z0-9]+$/i);
  rmSync(scratch, { recursive: true, force: true, maxRetries: 4 });
}
