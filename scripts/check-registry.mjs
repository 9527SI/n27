import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isolatedEnvironment } from '../src/engine/isolated-environment.mjs';
import { createScratch } from '../src/scratch.mjs';

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
const { version, integrity } = JSON.parse(read('../site/npm.json'));
assert.match(version, /^\d+\.\d+\.\d+(?:-alpha\.\d+)?$/);
assert.match(integrity, /^sha512-[A-Za-z0-9+/]{86}==$/);
const registry = 'https://registry.npmjs.org/';
const name = 'n27-' + version + '.tgz';
const url = 'https://github.com/9527SI/n27/releases/download/v' + version + '/' + name;
const npm = process.env.npm_execpath;
assert(npm, 'Run with npm run test:registry.');

const { path: scratch, cleanup } = createScratch('n27-registry-');
try {
  const env = isolatedEnvironment(scratch, { online: true });
  const cwd = join(scratch, 'sample app');
  mkdirSync(cwd);
  writeFileSync(join(cwd, 'package.json'), '{"name":"n27-test","private":true}', { flag: 'wx' });
  function run(...args) {
    const child = spawnSync(process.execPath, args, {
      cwd, env, encoding: 'utf8', timeout: 120000, windowsHide: true, maxBuffer: 4 * 1024 * 1024,
    });
    if (child.error) throw child.error;
    assert.equal(child.status, 0, 'Failed to run ' + args[1] + ' in the isolated npm test');
    return child.stdout.trim();
  }
  const spec = '@9527si/n27@' + version;
  const flags = ['--ignore-scripts', '--prefer-offline', '--no-audit', '--no-fund', '--fetch-timeout=30000', '--registry=' + registry];
  run(npm, 'pack', spec, ...flags);
  const bytes = readFileSync(join(cwd, '9527si-' + name));
  assert.equal('sha512-' + createHash('sha512').update(bytes).digest('base64'), integrity);
  const sha = createHash('sha256').update(bytes).digest('hex');
  assert(read('../docs/releases.md').includes('](' + url + ') | `' + sha + '` |'), 'GitHub and npm archives differ');

  // Install by public name, then verify the resolved artifact before running any CLI code.
  run(npm, 'install', spec, ...flags);
  const lock = JSON.parse(readFileSync(join(cwd, 'package-lock.json'), 'utf8'));
  const pkg = lock.packages['node_modules/@9527si/n27'];
  assert.equal(pkg.resolved, registry + '@9527si/n27/-/' + name);
  assert.equal(pkg.version, version);
  assert.equal(pkg.integrity, integrity);
  const cli = join(cwd, 'node_modules', '@9527si', 'n27', 'bin', 'n27.mjs');
  env.npm_config_offline = 'true';
  assert.equal(run(cli, '--version'), version);
  const win = process.platform === 'win32';
  const shim = join('node_modules', '.bin', win ? 'n27.cmd' : 'n27');
  const command = win
    ? [join(env.SystemRoot, 'System32', 'cmd.exe'), '/d', '/c', shim, '--version']
    : [join(cwd, shim), '--version'];
  const launched = spawnSync(command[0], command.slice(1), {
    cwd, env, encoding: 'utf8', timeout: 30000, windowsHide: true,
  });
  assert.equal(launched.status, 0, 'Could not launch the installed n27 command');
  assert.equal(launched.stdout.trim(), version);
  const consumer = "import { audit, doctor, scan, backups } from '@9527si/n27'; " +
    "if (![audit, doctor, scan, backups].every(fn => typeof fn === 'function')) process.exit(1)";
  run('--input-type=module', '-e', consumer);
  assert.match(run(cli, 'skill', 'install'), /Preview only/);
  const result = JSON.parse(run(cli, 'scan', '.', '--measure', '--top', '1', '--json'));
  assert.equal(result.installed, 1);
  assert(!result.partial && !('path' in result.projects[0]));
  console.log(spec + ' matches GitHub. Install, skill preview and ranked scan passed on ' + process.platform + '.');
} finally {
  cleanup();
}
