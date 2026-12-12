import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { refs, printRefs } from '../../src/refs/index.mjs';
import { doctor } from '../../src/doctor.mjs';
import { isolatedEnvironment } from '../../src/engine/isolated-environment.mjs';
import { checkLocalPackages, verifyDirectPackages } from '../../src/engine/verify.mjs';
import { createScratch } from '../../src/scratch.mjs';

const cli = fileURLToPath(new URL('../../bin/n27.mjs', import.meta.url));
const state = 'node_modules/.pnpm-workspace-state-v1.json';
const lock = 'node_modules/.pnpm/lock.yaml';

function setup(t) {
  const { path: root, cleanup } = createScratch('n27-local-link-');
  t.after(cleanup);
  const env = isolatedEnvironment(root);
  const app = join(root, 'app');
  const path = file => join(app, file);
  const write = (file, data) => writeFileSync(path(file), data);
  const read = file => readFileSync(path(file), 'utf8');
  const exists = file => existsSync(path(file));
  mkdirSync(app);
  write('package.json', '{"name":"app","private":true}');
  for (const [directory, name, bin] of [['lib', 'local'], ['../tool kit', '@org/tool', { probe: './cli.cjs' }]]) {
    mkdirSync(path(directory));
    write(directory + '/package.json', JSON.stringify({ name, bin, version: '1.0.0' }));
    write(directory + '/index.js', 'module.exports = 42;');
    if (bin) write(directory + '/cli.cjs', '#!/usr/bin/env node\nthrow new Error("never execute");\n');
  }
  function run(code, ...args) {
    const result = spawnSync(process.execPath, [cli, ...args], {
      cwd: app, env, timeout: 45000, windowsHide: true, encoding: 'utf8',
    });
    if (result.error) throw result.error;
    assert.equal(result.status, code, result.stdout + result.stderr);
    assert(!exists('.n27-migration.lock'));
    return result.stdout + result.stderr;
  }
  const inspect = () => doctor([app], { store: env.N27_STORE_DIR, redact: true }).projects[0];
  return { app, env, path, read, write, run, inspect, exists };
}

test('initial links to two local packages survive frozen reinstall and a later registry-style layout', t => {
  const { env, path, read, write, run, inspect, exists } = setup(t);
  run(0, 'add', './lib', '../tool kit', '--offline');
  assert(!exists('node_modules/.modules.yaml'));
  assert(exists('node_modules/.bin/probe'));
  assert.equal(read(lock), read('pnpm-lock.yaml'));
  const before = [read('package.json'), read('pnpm-lock.yaml')];
  assert.equal(inspect().status, 'ready');
  assert.deepEqual(inspect().included, { dependencies: true, devDependencies: true, optionalDependencies: true });
  assert.match(run(1, 'install', '--prod', '--offline'), /production-layout/);
  assert.match(run(1, 'install', '--no-optional', '--offline'), /optional-layout/);
  assert.deepEqual([read('package.json'), read('pnpm-lock.yaml')], before);
  write('.npmrc', 'only=dev\n');
  run(0, 'install', '--offline', '--frozen-lockfile');
  assert.deepEqual([read('package.json'), read('pnpm-lock.yaml')], before);
  assert.equal(inspect().status, 'ready');
  const load = createRequire(path('package.json'));
  assert.equal(load('local'), 42);
  assert.equal(load('@org/tool'), 42);
  mkdirSync(path('extra'));
  write('extra/package.json', '{"name":"extra","version":"1.0.0"}');
  write('extra/index.js', 'module.exports = 17;');
  run(0, 'add', 'file:./extra', '--offline');
  assert.equal(load('extra'), 17);
  assert.equal(load('local'), 42);
  assert(exists('node_modules/.modules.yaml'));
  assert.equal(JSON.parse(read('node_modules/.modules.yaml')).included.dependencies, true);
  assert(existsSync(env.N27_STORE_DIR));
});

test('refs lists only direct link declarations without calling pnpm or following the package links', async t => {
  const { app, path, write, read, run, exists } = setup(t);
  run(0, 'add', '-D', './lib', '../tool kit', '--offline');
  assert(!exists('node_modules/.modules.yaml'));
  const before = [read('package.json'), read('pnpm-lock.yaml'), read(state)];
  const noEngine = () => assert.fail('pnpm must not inspect external link targets');
  const report = await refs([app, app], '@org/tool', noEngine, { why: true });
  assert.equal(report.projects.length, 1);
  assert.equal(report.cleanupSafe, false);
  assert.equal(report.warnings.length, 1);
  assert.deepEqual(report.packages, [{
    name: '@org/tool', version: null, projects: [{
      path: report.projects[0], kinds: ['direct'], verified: false, issues: ['local-link'],
      via: [{ section: 'devDependencies', names: ['@org/tool'], omitted: 0 }], moreVia: false,
    }],
  }]);
  assert.match(printRefs(report), /unverified \(local-link\)/);
  assert.doesNotMatch(printRefs(report), /1\.0\.0|tool kit|pnpm list/);
  // A renamed target has the same link text. Its availability and identity
  // must stay unknown, just like the intact link above.
  renameSync(path('../tool kit'), path('../moved'));
  assert.deepEqual(await refs([app], '@org/tool', noEngine, { why: true }), report);
  assert.deepEqual((await refs([app], 'missing', noEngine)).packages, []);
  assert.deepEqual((await refs([app], null, noEngine, { multipleVersions: true })).packages, []);
  const hidden = run(0, 'refs', '--redact', '--json', '--children', '..');
  assert.doesNotMatch(hidden, /@org|tool kit|moved|1\.0\.0|n27-local-link|"local"/);
  const result = JSON.parse(hidden);
  assert.deepEqual(result.projects, ['project-1']);
  assert.deepEqual(result.packages.map(p => p.name).sort(), ['package-1', 'package-2']);
  assert.deepEqual([read('package.json'), read('pnpm-lock.yaml'), read(state)], before);
  write(lock, 'mismatch');
  await assert.rejects(refs([app], null, noEngine), /recognized pnpm installation/);
  const blocked = run(1, 'refs', '--redact', '--children', '..');
  assert.match(blocked, /Reference check failed/);
  assert.doesNotMatch(blocked, /@org|tool kit|n27-local-link/);
});

test('a link-only tree needs matching locks, state, dependency names and targets', t => {
  const { path, write, read, run, inspect } = setup(t);
  run(0, 'add', './lib', '--offline');
  const before = read('package.json');
  assert.equal(inspect().status, 'ready');
  for (const [file, value] of [
    [lock, 'changed'], [state, 'invalid'], [state, '{}'],
    [state, read(state).replace('"dev": true', '"dev": false')],
    ['package.json', before.replace('link:lib', 'link:elsewhere')],
    ['package.json', before.replace('link:lib', 'file:lib')],
  ]) {
    const original = read(file);
    write(file, value);
    assert.equal(inspect().status, 'blocked', file);
    write(file, original);
    assert.equal(inspect().status, 'ready');
  }
  renameSync(path('node_modules/local'), path('previous-link'));
  symlinkSync(path('../tool kit'), path('node_modules/local'), process.platform === 'win32' ? 'junction' : 'dir');
  assert.equal(inspect().status, 'blocked');
  assert.match(run(1, 'install', '--offline'), /not a recognized/);
  assert.equal(read('node_modules/local/cli.cjs'), read('../tool kit/cli.cjs'));
  assert.equal(read('package.json'), before);
});

test('unknown files in link-only layouts remain untouched, including command wrappers', t => {
  const { path, write, read, run, inspect } = setup(t);
  run(0, 'add', '../tool kit', '--offline');
  assert.equal(inspect().status, 'ready');
  const record = [read('package.json'), read('pnpm-lock.yaml')];
  for (const name of ['keep', '.pnpm/keep', '.bin/keep', '@org/keep']) {
    const file = 'node_modules/' + name;
    write(file, 'original');
    assert.equal(inspect().status, 'blocked');
    assert.match(run(1, 'install', '--offline'), /not a recognized/);
    assert.equal(read(file), 'original');
    renameSync(path(file), path('saved-' + name.replace('/', '-')));
    assert.equal(inspect().status, 'ready');
  }
  assert.deepEqual([read('package.json'), read('pnpm-lock.yaml')], record);
});

test('dangling local dependencies fail without creating an installation or changing the manifest', t => {
  const { path, app, read, write, run, exists } = setup(t);
  mkdirSync(path('empty'));
  const original = read('package.json');
  for (const spec of [
    './empty', './absent', 'link:./missing', '@org/tool@link:./absent', 'alias@../absent',
    '@org/tool@./absent', 'alias@..\\absent', 'alias@file:./empty', 'file:../absent',
  ]) {
    assert.match(run(1, 'add', spec, '--offline'), /local package directory/);
    assert.equal(read('package.json'), original);
    assert(!exists('node_modules'));
    assert(!exists('pnpm-lock.yaml'));
  }
  assert.match(run(1, 'add', './lib', 'alias@../missing.tgz', '--offline'), /local package archive/);
  assert.equal(read('package.json'), original);
  assert(!exists('node_modules'));
  assert(!exists('pnpm-lock.yaml'));
  write('package.json', '{"name":"app","private":true,"dependencies":{"local":"link:missing"}}');
  const before = readdirSync(app);
  assert.match(run(1, 'install', '--offline'), /local package directory/);
  assert.match(run(1, 'lock', '--offline'), /local package directory/);
  assert.deepEqual(readdirSync(app), before);
  assert(!exists('node_modules'));
  assert(!exists('pnpm-lock.yaml'));
});

test('missing relative sources stop before lock creation, import or migration backup', t => {
  const { app, read, write, run, path } = setup(t);
  const original = JSON.stringify({ name: 'app', private: true, dependencies: { alias: '../absent' } });
  write('package.json', original);
  const clean = readdirSync(app);
  for (const command of ['install', 'lock']) {
    assert.match(run(1, command, '--offline'), /local package directory/);
    assert.deepEqual(readdirSync(app), clean);
    assert.equal(read('package.json'), original);
  }
  write('package-lock.json', '{"lockfileVersion":3}');
  mkdirSync(path('node_modules'));
  write('node_modules/preserve', 'unchanged');
  const before = readdirSync(app);
  for (const args of [['import'], ['install', '--migrate']]) {
    assert.match(run(1, ...args), /local package directory/);
    assert.deepEqual(readdirSync(app), before);
    assert.equal(read('package.json'), original);
    assert.equal(read('package-lock.json'), '{"lockfileVersion":3}');
    assert.equal(read('node_modules/preserve'), 'unchanged');
  }
});

test('a named local addition can contain spaces and @ in its path without breaking a later frozen install', t => {
  const { app, read, run, path } = setup(t);
  renameSync(path('../tool kit'), path('../tool kit@2'));
  run(0, 'add', '@org/alias@../tool kit@2', '--offline');
  const before = [read('package.json'), read('pnpm-lock.yaml'), read(lock), read(state)];
  assert.equal(createRequire(path('package.json'))('@org/alias'), 42);
  assert.match(run(1, 'add', 'other@../missing', '--offline'), /local package directory/);
  assert.deepEqual([read('package.json'), read('pnpm-lock.yaml'), read(lock), read(state)], before);
  run(0, 'install', '--offline', '--frozen-lockfile');
  assert.deepEqual([read('package.json'), read('pnpm-lock.yaml')], before.slice(0, 2));
  assert(!readdirSync(app).includes('.n27-migration.lock'));
});

test('local checks keep registry ranges, aliases and installed archives distinct from directory paths', t => {
  const { app, path, write } = setup(t);
  mkdirSync(path('lib@2'));
  write('lib@2/package.json', '{"name":"local"}');
  checkLocalPackages(app, {}, [
    'name@~1.2.3', '@scope/local@npm:lib@2', 'library@latest', 'name@https://example.invalid/dep.tgz',
    'git+ssh://git@example.invalid/name.git', '@org/named@../tool kit', './lib@2', 'name@file:./lib@2',
    'link:' + path('lib'), '-E', '--offline',
  ]);
  const pkg = { dependencies: { dep: 'file:../absent.tgz' } };
  assert.throws(() => checkLocalPackages(app, pkg, []), /local package archive/);
  checkLocalPackages(app, pkg, [], { included: { dependencies: true } });
  assert.throws(() => checkLocalPackages(app, pkg, ['@org/dep@file:../absent.tgz'],
    { included: { dependencies: true } }), /local package archive/);
  checkLocalPackages(app, { devDependencies: { dev: 'file:../absent' } }, [], { production: true });
  checkLocalPackages(app, { optionalDependencies: { extra: './absent' } }, []);
});

test('post-install verification rejects a missing target even when the link text still matches', t => {
  const { app, read, run, path } = setup(t);
  run(0, 'add', './lib', '--offline');
  const pkg = JSON.parse(read('package.json'));
  verifyDirectPackages(app, pkg);
  renameSync(path('lib'), path('moved'));
  assert.throws(() => verifyDirectPackages(app, pkg), /required direct dependency/);
  assert.match(run(1, 'install', '--offline'), /local package directory/);
  assert.equal(read('moved/index.js'), 'module.exports = 42;');
});

test('a deployment can omit a local development package without shipping its source', t => {
  const { path, read, write, run, exists } = setup(t);
  write('package.json', '{"name":"app","private":true,"devDependencies":{"local":"link:./lib"}}');
  run(0, 'lock', '--offline');
  const before = read('pnpm-lock.yaml');
  renameSync(path('lib'), path('build-only'));
  run(0, 'install', '--prod', '--offline');
  assert(!exists('node_modules/local'));
  assert.equal(read('pnpm-lock.yaml'), before);
  assert.equal(read('build-only/index.js'), 'module.exports = 42;');
});
