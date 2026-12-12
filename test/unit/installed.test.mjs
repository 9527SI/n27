import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs, { linkSync, mkdirSync, readFileSync, readdirSync, renameSync, symlinkSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { dirname, join, relative } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { shortPaths } from '../../scripts/fixture-windows.mjs';
import { doctor } from '../../src/index.mjs';
import { createScratch } from '../../src/scratch.mjs';

const cli = fileURLToPath(new URL('../../bin/n27.mjs', import.meta.url));
const windows = process.platform === 'win32';
const kind = windows ? 'junction' : 'dir';
const selected = { dependencies: true, devDependencies: true, optionalDependencies: true };

function fixture(t, pkg = {}, included = selected) {
  const { path, cleanup } = createScratch('n27-installed-');
  t.after(cleanup);
  const root = join(path, 'private project with spaces');
  const store = join(path, 'private-store');
  const modules = join(root, 'node_modules');
  const virtual = join(modules, '.pnpm');
  const installed = (name, spec = { name, version: '1.0.0' }) => {
    const entry = join(virtual, name.replace('/', '+') + '@1.0.0', 'node_modules', name);
    mkdirSync(entry, { recursive: true });
    writeFileSync(join(entry, 'package.json'), JSON.stringify(spec), { flag: 'wx' });
    return entry;
  };
  function expose(name, target) {
    const entry = join(modules, name);
    mkdirSync(dirname(entry), { recursive: true });
    symlinkSync(windows ? target : relative(dirname(entry), target), entry, kind);
    return entry;
  }
  const check = (extra = {}) => doctor([root], { store, installed: true, ...extra }).projects[0];
  mkdirSync(virtual, { recursive: true });
  writeFileSync(join(root, 'package.json'), JSON.stringify(pkg));
  writeFileSync(join(root, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\n");
  writeFileSync(join(modules, '.modules.yaml'), JSON.stringify({
    layoutVersion: 5, nodeLinker: 'isolated', virtualStoreDir: '.pnpm', storeDir: join(store, 'v10'), included,
  }));
  return { root, path, modules, virtual, store, check, installed, expose };
}

test('direct checks accept scoped aliases, shared manifests and local packages without versions', t => {
  const f = fixture(t, {
    dependencies: { '@private/alias': 'npm:@scope/dep@1', local: 'file:./lib', ignored: '^1', shared: '1.0.0' },
    devDependencies: { shared: '*', tools: 'npm:compiler@2' },
    optionalDependencies: { ignored: '1', other: '*' },
  });
  const dep = f.installed('@scope/dep');
  linkSync(join(dep, 'package.json'), join(f.path, 'store-file'));
  f.expose('@private/alias', dep);
  f.expose('shared', f.installed('shared'));
  f.expose('local', f.installed('private-lib', { name: 'private-lib' }));
  f.expose('tools', f.installed('compiler', { name: 'compiler', version: '2.0.0' }));
  const before = readdirSync(f.path, {recursive: true}).sort();
  const report = f.check();
  assert.equal(report.status, 'ready');
  assert.deepEqual(report.direct, { required: 4, verified: 4, external: 0, failed: 0, problems: [], omitted: 0 });
  assert.deepEqual(readdirSync(f.path, {recursive: true}).sort(), before);
  assert(!('direct' in doctor([f.root], { store: f.store }).projects[0]));
});

test('recorded selections determine which direct entries are required', t => {
  const pkg = { dependencies: { server: '^1' }, devDependencies: { compiler: '^2' } };
  const prod = fixture(t, pkg, { ...selected, devDependencies: false, optionalDependencies: false });
  prod.expose('server', prod.installed('server'));
  assert.equal(prod.check({ production: true, omitOptional: true }).direct.verified, 1);
  const dev = fixture(t, pkg, { ...selected, dependencies: false, optionalDependencies: false });
  dev.expose('compiler', dev.installed('compiler', { name: 'compiler', version: '2.1.0' }));
  assert.equal(dev.check().direct.verified, 1);
  assert.equal(dev.check({ production: true }).direct, undefined);
  const fresh = join(prod.path, 'fresh');
  mkdirSync(fresh);
  writeFileSync(join(fresh, 'package.json'), '{}');
  const args = { store: prod.store, installed: true, redact: true };
  const all = doctor([fresh, prod.root], args);
  assert.equal(all.installed, true);
  assert.equal(all.blocked, true);
  assert.equal(all.projects[0].findings[0].code, 'installation-missing');
  assert.equal(all.projects[1].status, 'ready');
  assert.equal(doctor([fresh], { ...args, installed: false }).blocked, false);
});

test('an omitted link, invalid manifest, wrong package and malformed declarations have distinct diagnoses', t => {
  const f = fixture(t, { dependencies: {
    absent: '1', '@private/gone': '1', wrong: '*', broken: '2', 'bad/path': '*', notstring: {}, empty: '1',
  } });
  f.expose('wrong', f.installed('substitute'));
  f.expose('broken', f.installed('broken', { name: 'broken' }));
  f.expose('empty', f.installed('empty', null));
  const result = f.check();
  assert.equal(result.status, 'blocked');
  assert.equal(result.direct.failed, 7);
  assert.equal(result.findings[0].code, 'direct-dependencies');
  assert.deepEqual(result.direct.problems.map(x => x.reason),
    ['missing', 'missing', 'identity', 'manifest', 'declaration', 'declaration', 'manifest']);
  assert.equal(result.direct.problems[1].name, '@private/gone');
  assert(!('name' in result.direct.problems[4]));
  const bad = fixture(t, { dependencies: [] });
  assert.equal(bad.check().findings[0].code, 'dependency-map');
  const safe = f.check({ redact: true });
  assert(safe.direct.problems.every(p => !('name' in p)));
  assert.doesNotMatch(JSON.stringify(safe), /private|wrong|absent|bad\/path|notstring|substitute/);
});

test('a stale target with the expected name fails an exact pin, including registry aliases', t => {
  const f = fixture(t, { dependencies: {
    sample: '2.0.0', alias: 'npm:sample@2.0.0', prerelease: 'npm:sample@1.0.0-rc.1',
    range: 'npm:sample@^1.0.0', tag: 'npm:sample@latest', plain: 'npm:sample',
  } });
  const existing = f.installed('sample');
  for (const name of ['sample', 'alias', 'prerelease', 'range', 'tag', 'plain']) f.expose(name, existing);
  const report = f.check();
  assert.equal(report.status, 'blocked');
  assert.equal(report.direct.verified, 3);
  assert.deepEqual(report.direct.problems, ['sample', 'alias', 'prerelease'].map(name => ({ name, reason: 'version' })));
});

test('a redirected scope or virtual package never causes the scanner to open the external tree', t => {
  const f = fixture(t, { dependencies: {
    local: 'link:../outside', stale: 'link:../elsewhere', escape: '1', '@scope/secret': '1', nested: '*',
  } });
  const outside = join(f.path, 'outside');
  mkdirSync(outside);
  writeFileSync(join(outside, 'package.json'), '{');
  f.expose('local', outside);
  f.expose('stale', outside);
  f.expose('escape', outside);
  f.expose('@scope', outside);
  symlinkSync(outside, join(f.virtual, 'nested@1.0.0'), kind);
  f.expose('nested', join(f.virtual, 'nested@1.0.0', 'node_modules', 'nested'));
  const visits = [];
  const mocks = ['lstatSync', 'statSync', 'openSync'].map(key => {
    const original = fs[key];
    return t.mock.method(fs, key, function (path, ...args) {
      if (typeof path === 'string' && path.startsWith(outside)) visits.push(key);
      return original(path, ...args);
    });
  });
  syncBuiltinESMExports();
  let report;
  try { report = f.check(); }
  finally {
    for (const mock of mocks) mock.mock.restore();
    syncBuiltinESMExports();
  }
  assert.deepEqual(visits, []);
  assert.equal(report.direct.external, 1);
  assert.equal(report.direct.verified, 0);
  assert.deepEqual(report.direct.problems.map(x => x.reason), ['target', 'target', 'layout', 'layout']);
  assert.deepEqual(report.findings.map(f => f.code), ['direct-dependencies', 'external-links']);
  assert.equal(readFileSync(join(outside, 'package.json'), 'utf8'), '{');
});

test('CLI redaction suppresses names and the number of diagnostics stays bounded', t => {
  const dependencies = Object.fromEntries(Array.from({ length: 25 }, (_, i) => ['private-package-' + i, '*']));
  const f = fixture(t, { dependencies });
  const run = (...args) => {
    const result = spawnSync(process.execPath, [cli, 'doctor', '--installed', '--redact', ...args], {
      cwd: f.root, env: { ...process.env, N27_STORE_DIR: f.store }, timeout: 10000, windowsHide: true, encoding: 'utf8',
    });
    assert.equal(result.status, 1, result.stderr);
    assert.doesNotMatch(result.stdout + result.stderr, /private|n27-installed-/);
    return result.stdout;
  };
  const text = run();
  assert.match(text, /25 failed/);
  assert.match(text, /Additional failures: 13/);
  const { direct } = JSON.parse(run('--children', '--json', f.path)).projects[0];
  assert.equal(direct.required, direct.failed);
  assert.equal(direct.problems.length, 12);
  assert.equal(direct.omitted, 13);
});

test('the next check detects a changed link or an interrupted operation', t => {
  const f = fixture(t, { dependencies: { sample: '1.0.0' } });
  const entry = f.expose('sample', f.installed('sample'));
  assert.equal(f.check().direct.verified, 1);
  renameSync(entry, join(f.path, 'saved-link'));
  assert.equal(f.check().direct.failed, 1);
  writeFileSync(join(f.root, '.n27-migration.lock'), 'busy');
  assert.equal(f.check().direct, undefined);
});

test('Windows can verify a virtual package installed through an 8.3 project name', {skip: !windows}, t => {
  const f = fixture(t, { dependencies: { sample: '*' } });
  const folder = f.installed('sample');
  const [short] = shortPaths(f.root);
  if (!short || short === f.root) return t.skip('No distinct short project path');
  f.expose('sample', join(short, relative(f.root, folder)));
  assert.equal(f.check().direct.verified, 1);
  assert.equal(doctor([short], { store: f.store, installed: true }).projects[0].direct.verified, 1);
});
