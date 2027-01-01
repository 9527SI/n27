import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { existsSync, linkSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { isolatedEnvironment } from '../src/engine/isolated-environment.mjs';
import { createScratch } from '../src/scratch.mjs';
import { verifyOfflineDemo } from './check-reinstall.mjs';

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
const { version, integrity } = JSON.parse(read('../site/npm.json'));
assert.match(version, /^\d+\.\d+\.\d+(?:-alpha\.\d+)?$/);
assert.match(integrity, /^sha512-[A-Za-z0-9+/]{86}==$/);
const registry = 'https://registry.npmjs.org/';
const name = 'n27-' + version + '.tgz';
const url = 'https://github.com/9527SI/n27/releases/download/v' + version + '/' + name;
const npm = process.env.npm_execpath;
assert(npm, 'Run with npm run test:registry.');

function checkTrial(scratch, env, spec) {
  // Use the verified npm cache, outside the app containing a local n27 bin.
  // The homepage command must work without a project or a global installation.
  const cwd = join(scratch, 'empty folder');
  const temp = join(scratch, 'trial temp');
  const prefix = join(scratch, 'empty prefix');
  for (const dir of [cwd, temp, prefix]) mkdirSync(dir);
  assert.equal(env.npm_config_offline, 'true');
  const shell = process.platform === 'win32' ? join(env.SystemRoot, 'System32', 'cmd.exe') : '/bin/sh';
  let first;
  for (const [language, message, label] of [
    ['en', 'Each app returned 42.', 'By file ID'],
    ['zh-CN', '所有应用均返回 42。', '按文件 ID 去重'],
  ]) {
    const child = spawnSync(process.execPath, [npm, 'exec', '--ignore-scripts', '--', spec, 'demo'], {
      cwd, windowsHide: true, encoding: 'utf8', timeout: 120000,
      env: {
        ...env, TMPDIR: temp, TEMP: temp, TMP: temp, N27_LANG: language,
        npm_config_prefix: prefix, npm_config_script_shell: shell,
      },
    });
    if (child.error) throw child.error;
    assert.equal(child.status, 0, 'npm exec could not run the cached demo');
    assert(child.stdout.includes(message));
    const row = child.stdout.split(/\r?\n/).find(line => line.trimEnd().endsWith(label));
    const values = row?.match(/^\s*([\d,]+) B\s+([\d,]+) B\s+/);
    assert(values, 'Expected a copy and a hard-link measurement');
    const [copies, links] = values.slice(1).map(n => BigInt(n.replaceAll(',', '')));
    assert(links > 0n && copies === 2n * links);
    first ??= copies;
    assert.equal(copies, first);
    for (const dir of [cwd, temp, prefix]) assert.deepEqual(readdirSync(dir), []);
    assert(!existsSync(env.N27_STORE_DIR));
    console.log(language, 'npm exec demo verified in an empty folder. File bytes by ID:', String(copies), String(links));
  }
}

function checkAuditPrompts(scratch, agent, runFrom, version) {
  // One ID in both projects and the store, one project-only ID and one
  // store-only ID. Check the launcher against the filesystem's block counts.
  const root = join(scratch, agent + ' example');
  const store = join(root, 'store', 'v10');
  const [web, api] = ['web', 'api'].map(app => join(root, app, 'node_modules', 'private-pkg'));
  for (const dir of [web, api, join(store, 'files'), join(store, 'index')]) mkdirSync(dir, { recursive: true });
  const shared = join(store, 'files', 'payload');
  const local = join(web, 'local');
  const record = join(store, 'index', 'record');
  writeFileSync(shared, Buffer.alloc(8193, 1), { flag: 'wx' });
  for (const dir of [web, api]) linkSync(shared, join(dir, 'payload'));
  writeFileSync(local, Buffer.alloc(16385, 2), { flag: 'wx' });
  writeFileSync(record, Buffer.alloc(4097, 3), { flag: 'wx' });
  const allocated = path => statSync(path, { bigint: true }).blocks * 512n;
  const projects = allocated(shared) + allocated(local);
  const extra = allocated(record);
  const command = 'audit --links-only --allocation --include-store ./store --redact --json ./web ./api';
  const output = runFrom(root, ...command.split(' '));
  assert.doesNotMatch(output, /n27-registry-|private-pkg|\.\/web|\.\/api/);
  const report = JSON.parse(output);
  assert.deepEqual(report.projects.map(p => p.root), ['project-1', 'project-2']);
  assert.equal(report.sameVolumeDuplicateBytes, null);
  assert.deepEqual(report.allocation, { uniqueFiles: 2, bytes: String(projects) });
  const a = report.store.allocation;
  assert.equal(a.sharedBytes, String(allocated(shared)));
  assert.equal(BigInt(a.bytes) - BigInt(a.sharedBytes), extra);
  assert.equal(a.combinedBytes, String(projects + extra));
  const [major, minor] = version.split('.').map(Number);
  if (major > 0 || minor >= 3) {
    // Two names for one local ID. Another file looks unique to web, but
    // its link count reveals a name outside both projects.
    linkSync(local, join(web, 'alias'));
    const external = join(web, 'external');
    writeFileSync(external, Buffer.alloc(4097, 4), { flag: 'wx' });
    linkSync(external, join(store, 'files', 'outside'));
    const projectCommand = 'audit --links-only --allocation --project-sharing --link-scope --redact --json ./web ./api';
    const raw = runFrom(root, ...projectCommand.split(' '));
    assert.doesNotMatch(raw, /n27-registry-|private-pkg|\.\/web|\.\/api/);
    const pair = JSON.parse(raw);
    assert.deepEqual(pair.projects.map(p => p.root), ['project-1', 'project-2']);
    assert(!('store' in pair || 'storeLookup' in pair));
    assert.equal(pair.sameVolumeDuplicateBytes, null);
    const rows = pair.projects.map(p => p.sharing);
    assert.deepEqual(rows.map(row => row.sharedBytes), ['8193', '8193']);
    assert.deepEqual(rows.map(row => row.onlyHereLinks.alsoOutsideBytes), ['4097', '0']);
    assert.deepEqual(rows.map(row => row.onlyHereLinks.withinScanBytes), ['16385', '0']);
    const blocks = rows.map(row => row.withinProjectAllocatedBytes);
    assert.deepEqual(blocks, [String(allocated(local)), '0']);
    console.log(agent, 'allocated bytes linked only within each project:', ...blocks);
  }
  console.log(agent, 'allocated bytes with store:', a.combinedBytes, 'added by store:', String(extra));
}

const { path: scratch, cleanup } = createScratch('n27-registry-');
try {
  const env = isolatedEnvironment(scratch, { online: true });
  const cwd = join(scratch, 'sample app');
  mkdirSync(cwd);
  writeFileSync(join(cwd, 'package.json'), '{"name":"n27-test","private":true}', { flag: 'wx' });
  function expectExitAt(cwd, code, ...args) {
    const child = spawnSync(process.execPath, args, {
      cwd, env, encoding: 'utf8', timeout: 120000, windowsHide: true, maxBuffer: 4 * 1024 * 1024,
    });
    if (child.error) throw child.error;
    assert.equal(child.status, code, 'Unexpected exit in the isolated npm test for ' + args[1]);
    return child.stdout.trim();
  }
  const expectExit = (...args) => expectExitAt(cwd, ...args);
  const run = (...args) => expectExit(0, ...args);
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
  checkTrial(scratch, env, spec);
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
  // The alpha.19 npm skill used the same launcher and metadata. Recreate its
  // instructions in the temporary home without downloading a second package.
  if (!version.includes('-alpha.')) {
    assert(run('-p', 'require("node:os").homedir()') === env.HOME, 'Expected an isolated home');
    const previous = read('../test/fixtures/skill-alpha19.md').replaceAll('\r\n', '\n');
    const permission = process.allowedNodeEnvironmentFlags.has('--permission') ? '--permission' : '--experimental-permission';
    const readOnly = [permission, '--allow-fs-read=*'];
    const setup = [...readOnly, '--allow-fs-write=' + env.HOME, cli, 'skill'];
    const temp = join(scratch, 'demo temp');
    mkdirSync(temp);
    env.TMPDIR = env.TEMP = env.TMP = temp;
    const snapshot = () => [
      readdirSync(cwd), readFileSync(join(cwd, 'package.json')), readFileSync(join(cwd, 'package-lock.json')),
    ];
    const before = snapshot();
    for (const [agent, scope] of [['codex', '.agents'], ['claude', '.claude']]) {
      const root = join(env.HOME, scope);
      const target = join(root, 'skills', 'n27');
      const file = join(target, 'SKILL.md');
      const flags = ['--agent', agent];
      const ready = { agent, status: 'ready' };
      const status = code => JSON.parse(expectExit(code, ...readOnly, cli, 'skill', 'status', ...flags, '--json'));
      run(...setup, 'install', ...flags, '--apply');
      assert.deepEqual(status(0), ready);

      const original = agent === 'codex' ? previous : previous.replaceAll('\n', '\r\n');
      // A local edit of the same length must survive even an explicit update.
      const edited = original.replace('N27', 'N28');
      writeFileSync(file, edited);
      assert.deepEqual(status(2), { agent, status: 'different', issues: ['instructions'] });
      expectExit(1, ...setup, 'update', ...flags, '--apply');
      assert.equal(readFileSync(file, 'utf8'), edited);

      writeFileSync(file, original);
      assert.deepEqual(status(2), { agent, status: 'different', issues: ['instructions'], updateAvailable: true });
      assert.match(run(...readOnly, cli, 'skill', 'update', ...flags), /Preview only/);
      assert.deepEqual(readdirSync(root), ['skills']);
      run(...setup, 'update', ...flags, '--apply');
      const backups = readdirSync(root).filter(name => name !== 'skills');
      assert.equal(backups.length, 1);
      const [backup] = backups;
      assert.match(backup, /^n27-previous-/);
      assert.equal(readFileSync(join(root, backup, 'instructions.md'), 'utf8'), original);
      assert.deepEqual(status(0), ready);

      const launcher = join(target, 'scripts', 'n27.mjs');
      assert.equal(run(...readOnly, launcher, '--version'), version);
      const report = JSON.parse(run(...readOnly, launcher, 'scan', '.', '--summary', '--measure', '--json'));
      assert.equal(report.installed, 1);
      assert.equal(report.partial, false);
      assert.deepEqual(report.projects, []);
      if (!version.startsWith('0.1.')) {
        checkAuditPrompts(scratch, agent, (dir, ...args) => expectExitAt(dir, 0, ...readOnly, launcher, ...args), version);
      }

      // The offline demo runs the bundled engine on generated apps only.
      // A successful status or read-only scan alone cannot verify this path.
      const output = run(launcher, 'demo', '--json');
      const demo = verifyOfflineDemo(output);
      assert.doesNotMatch(output, /n27-registry-|sample app|demo temp/);
      assert.deepEqual(readdirSync(temp), []);
      assert(!existsSync(env.N27_STORE_DIR));
      assert.deepEqual(snapshot(), before);
      console.log(agent, 'offline demo returned', demo.runtimeResult, 'with a file ID difference of',
        demo.uniqueFileDifferenceBytes, 'bytes.');
    }
    console.log('Codex and Claude Code skill upgrades preserved both originals and passed read-only scans.');
  }
  const result = JSON.parse(run(cli, 'scan', '.', '--measure', '--top', '1', '--json'));
  assert.equal(result.installed, 1);
  assert(!result.partial && !('path' in result.projects[0]));
  console.log(spec + ' matches GitHub. Install, skill preview and ranked scan passed on ' + process.platform + '.');
} finally {
  cleanup();
}
