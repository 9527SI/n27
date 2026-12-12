import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, linkSync, mkdirSync, readFileSync, readdirSync, renameSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { formatRuntimeSize, measureRuntime } from '../../src/cli/reuse.mjs';
import { runtimeInputs, runtimeTarget } from '../../src/runtime-inputs.mjs';
import { isolatedEnvironment } from '../../src/engine/isolated-environment.mjs';
import { createScratch } from '../../src/scratch.mjs';

const cli = fileURLToPath(new URL('../../bin/n27.mjs', import.meta.url));
const kind = process.platform === 'win32' ? 'junction' : 'dir';
const marker = '.n27-migration.lock';
const lock = "lockfileVersion: '9.0'\n\nsettings:\n  autoInstallPeers: true\n  excludeLinksFromLockfile: false\n\nimporters:\n\n  .: {}\n";
const manifest = JSON.stringify({ name: 'private-sample', private: true, scripts: { postinstall: 'node missing.cjs' } });

function setup(t) {
  const { path: dir, cleanup } = createScratch('n27-offline-runtime-');
  t.after(cleanup);
  const env = isolatedEnvironment(dir);
  const root = join(dir, 'private-build');
  const target = join(dir, 'new runtime');
  const store = env.N27_STORE_DIR;
  const file = name => join(root, name);
  const write = (name, data) => writeFileSync(file(name), data);
  mkdirSync(root);
  for (const folder of ['files', 'index']) mkdirSync(join(store, 'v10', folder), { recursive: true });
  write('package.json', manifest);
  write('pnpm-lock.yaml', lock);
  const capture = (code, args, extra = {}, flags = []) => {
    const result = spawnSync(process.execPath, [...flags, cli, 'runtime', ...args], {
      cwd: root, env: { ...env, ...extra }, timeout: 30000, windowsHide: true, encoding: 'utf8',
    });
    if (result.error) throw result.error;
    const output = result.stdout + result.stderr;
    assert.equal(result.status, code, output);
    assert.doesNotMatch(output, /private-|n27-offline-runtime-|sensitive-value|example\.invalid/);
    return result;
  };
  const run = (...args) => {
    const { stdout, stderr } = capture(...args);
    return stdout + stderr;
  };
  return { dir, root, store, target, file, write, run, capture };
}

test('runtime copies only the two source inputs into a new private directory', t => {
  const { root, target, file, write, run } = setup(t);
  for (const name of ['.env', '.npmrc', '.pnpmfile.cjs', 'index.js']) write(name, 'sensitive-value');
  mkdirSync(file('node_modules'));
  write('node_modules/keep', 'original');
  const before = readdirSync(root).sort();
  assert.match(run(0, ['../new runtime', '--no-optional'], {
    npm_config_lockfile_only: 'true', npm_config_dev: 'true', npm_config_optional: 'true',
  }), /installed offline/);
  const expected = ['.gitignore', '.npmignore', 'node_modules', 'package.json', 'pnpm-lock.yaml'];
  assert.deepEqual(readdirSync(target).sort(), expected);
  const read = name => readFileSync(join(target, name), 'utf8');
  assert.equal(read('package.json'), manifest);
  assert.equal(read('pnpm-lock.yaml'), lock);
  for (const ignore of expected.slice(0, 2)) assert.equal(read(ignore), '*\n');
  assert.deepEqual(JSON.parse(read('node_modules/.modules.yaml')).included, {
    dependencies: true, devDependencies: false, optionalDependencies: false,
  });
  assert.deepEqual(readdirSync(root).sort(), before);
  assert.equal(readFileSync(file('node_modules/keep'), 'utf8'), 'original');
  assert.match(run(1, [target]), /new runtime directory/);
  assert.deepEqual(readdirSync(target).sort(), expected);
  assert.equal(read('pnpm-lock.yaml'), lock);
});

test('runtime checks inputs without writing files, running pnpm or disclosing declarations', t => {
  const { dir, target, write, capture } = setup(t);
  const flag = process.allowedNodeEnvironmentFlags.has('--permission') ? '--permission' : '--experimental-permission';
  const readOnly = [flag, '--allow-fs-read=*'];
  write('package.json', JSON.stringify({
    name: 'private-service', dependencies: { 'private-a': '1.2.3' },
    devDependencies: { 'private-b': '2', 'private-c': '3' },
    optionalDependencies: { 'private-d': '4' }, peerDependencies: { 'private-e': '5' },
  }));
  write('.npmrc', 'store-dir=./private-wrong\n');
  write('.pnpmfile.cjs', 'throw Error("sensitive-value")');
  const before = readdirSync(dir, { recursive: true }).sort();
  const params = ['--check', target, '--json', '--no-optional', '--import-method', 'hardlink'];
  const checked = JSON.parse(capture(0, params, {}, readOnly).stdout);
  // An empty store and an unrelated lock can pass structural checks. The
  // preview must not imply that the engine verified them offline.
  assert.deepEqual(checked, {
    mode: 'check', production: true, omitOptional: true, requestedImportMethod: 'hardlink',
    declarations: { dependencies: 1, devDependencies: 2, optionalDependencies: 1, peerDependencies: 1 },
    store: { source: 'N27_STORE_DIR', targetVolume: 'same' }, packagesVerified: false,
  });
  const unset = { N27_STORE_DIR: '' };
  const pending = JSON.parse(capture(0, [target, '--check', '--json'], unset, readOnly).stdout);
  assert.deepEqual(pending.store, { source: 'engine', targetVolume: 'unknown' });
  assert.equal(pending.requestedImportMethod, null);
  const printed = capture(0, [target, '--check'], unset, readOnly).stdout;
  assert.match(printed, /Read-only check/);
  assert.match(printed, /store unchecked/);
  assert.doesNotMatch(printed, /installed offline/);
  assert.deepEqual(readdirSync(dir, { recursive: true }).sort(), before);
  assert(!existsSync(target));
});

test('runtime checks stop on unsafe paths, missing stores and conflicting switches', t => {
  const { dir, store, target, run, write } = setup(t);
  for (const args of [
    [target, '--json'], [target, '--check', '--check'], [target, '--check', '--report-size'],
    ['--check', target, '--json', '--json'], ['--check'], [target, '--check=true'], [store, '--check'],
    [join(store, 'v10', 'private-target'), '--check', '--json'],
  ]) run(1, args);
  run(1, [target, '--check'], { N27_STORE_DIR: join(dir, 'private-missing') });
  run(1, [target, '--check', '--json'], { N27_STORE_DIR: 'relative' });
  write(marker, 'private-state');
  run(1, [target, '--check']);
  assert(!existsSync(target));
  assert(!existsSync(join(dir, 'private-missing')));
});

test('runtime JSON distinguishes installation from a check, even without a build tree', t => {
  const { target, capture } = setup(t);
  const result = capture(0, [target, '--report-size', '--no-optional', '--json']);
  const { mode, production, omitOptional, size } = JSON.parse(result.stdout);
  assert.equal(mode, 'installed');
  assert(production && omitOptional);
  assert.equal(size.build, null);
  assert.equal(size.runtime.uniqueFileBytes, size.combinedUniqueFileBytes);
  assert(BigInt(size.runtime.uniqueFileBytes) > 0n);
  assert(!existsSync(join(target, marker)));
});

test('optional size report counts shared and distinct IDs without summing shared bytes twice', async t => {
  const { root, target, dir } = setup(t);
  const build = join(root, 'node_modules');
  const runtime = join(target, 'node_modules');
  mkdirSync(build);
  mkdirSync(runtime, { recursive: true });
  const id = join(build, 'private-common');
  writeFileSync(id, 'shared');
  linkSync(id, join(runtime, 'common'));
  linkSync(id, join(runtime, 'alias'));
  writeFileSync(join(build, 'dev-only'), '1234567');
  writeFileSync(join(runtime, 'entry'), '1234');
  const external = join(dir, 'private-store-file');
  writeFileSync(external, '12345');
  linkSync(external, join(runtime, 'from-store'));
  const size = await measureRuntime(root, target);
  assert.equal(size.combinedUniqueFileBytes, '22');
  assert.equal(size.build.onlyHereBytes, '7');
  assert.equal(size.runtime.sharedBytes, '6');
  assert.equal(size.runtime.onlyHereLinks.withinScanBytes, '4');
  assert.doesNotMatch(JSON.stringify(size), /private|dev-only|from-store|n27-offline-runtime/);
  const output = formatRuntimeSize(size);
  assert.match(output, /Runtime: 15 B/);
  assert.match(output, /Build: 13 B/);
  assert.match(output, /Shared by build and runtime: 6 B/);
  assert.match(output, /Build only: 7 B/);
  assert.match(output, /Runtime only: 9 B/);
  assert.match(output, /all links here: 4 B.*linked outside: 5 B/);
  assert.match(output, /Combined: 22 B/);
  assert.doesNotMatch(output, /private|dev-only|from-store|n27-offline-runtime/);
  await assert.rejects(measureRuntime(root, root), /directories changed/);
  assert.equal(readFileSync(id, 'utf8'), 'shared');
});

test('size reporting works without a build tree and defaults to no extra measurement', t => {
  const { root, dir, target, run } = setup(t);
  const output = run(0, ['--report-size', '--no-optional', target]);
  assert.match(output, /Runtime: [1-9]\d* B/);
  assert.match(output, /No build node_modules/);
  assert.doesNotMatch(output, /Build only:|Shared by build|Combined:|unavailable/);
  assert(!existsSync(join(root, 'node_modules')));
  assert(!existsSync(join(target, marker)));
  const normal = run(0, [join(dir, 'normal')]);
  assert.doesNotMatch(normal, /N27 runtime|Runtime size|No build node_modules/);
});

test('a redirected build tree prevents reporting and leaves the completed runtime untouched', t => {
  const { dir, root, target, run, capture } = setup(t);
  const other = join(dir, 'private-data');
  mkdirSync(other);
  writeFileSync(join(other, 'keep'), 'sensitive-value');
  symlinkSync(other, join(root, 'node_modules'), kind);
  const output = run(0, [target, '--report-size']);
  assert.match(output, /Runtime size unavailable/);
  assert.match(output, /installed offline/);
  assert.doesNotMatch(output, /N27 runtime ·|Combined:/);
  const extra = join(dir, 'new destination');
  const result = capture(0, [extra, '--report-size', '--json']);
  assert.match(result.stderr, /Runtime size unavailable/);
  assert.deepEqual(JSON.parse(result.stdout), {
    mode: 'installed', production: true, omitOptional: false, size: null,
  });
  assert.equal(readFileSync(join(extra, 'pnpm-lock.yaml'), 'utf8'), lock);
  assert(!existsSync(join(extra, marker)));
  assert(!existsSync(join(target, marker)));
  assert.equal(readFileSync(join(target, 'pnpm-lock.yaml'), 'utf8'), lock);
  assert.equal(readFileSync(join(other, 'keep'), 'utf8'), 'sensitive-value');
});

test('existing names, redirected parents, reserved paths and store overlap are refused', t => {
  const { dir, root, store, target, run } = setup(t);
  const empty = join(dir, 'empty');
  mkdirSync(empty);
  const redirected = join(dir, 'redirected');
  symlinkSync(empty, redirected, kind);
  for (const path of [root, empty, redirected, join(redirected, 'new'), join(dir, 'missing', 'new'),
    join(root, 'build'), join(dir, '.git'), join(dir, 'node_modules'), join(dir, '.n27-migration-protected'),
    join(store, 'result'), join(store, 'v10', 'result')]) {
    assert.throws(() => runtimeTarget(root, path).verify(store));
  }
  assert.throws(() => runtimeTarget(root, join(store, 'result'), { configuredStore: true }).verify(join(store, 'v10')));
  if (process.platform === 'win32') {
    for (const path of ['C:relative', '/rooted', '\\\\server.invalid\\share\\runtime',
      '..\\NUL.txt', '..\\Com1', '..\\folder:stream', '../trailing. ', '..\\folder.\\child']) {
      assert.throws(() => runtimeTarget(root, path), /local runtime directory/);
    }
  }
  for (const args of [[], [target, 'extra'], [target, '--prod'], [target, '--no-optional', '--no-optional'],
    ['--import-method', 'unknown', target], [target, '--migrate'], [target, '--report-size', '--report-size'],
    ['--report-size'], [target, '--report-size=on']]) run(1, args);
  assert.deepEqual(readdirSync(empty), []);
  assert(!existsSync(target));
  const plan = runtimeTarget(root, target);
  mkdirSync(target);
  writeFileSync(join(target, 'keep'), 'user');
  assert.throws(() => plan.verify(store), /destination changed/);
  assert.equal(readFileSync(join(target, 'keep'), 'utf8'), 'user');
});

test('runtime rechecks the store and workspace boundary after reserving a name', t => {
  const { dir, root, store, target } = setup(t);
  const plan = runtimeTarget(root, target);
  plan.verify(store);
  const files = join(store, 'v10', 'files');
  renameSync(files, join(dir, 'saved-files'));
  mkdirSync(files);
  assert.throws(() => plan.verify(store), /store changed/);
  const next = runtimeTarget(root, target);
  next.verify(store);
  writeFileSync(join(dir, 'pnpm-workspace.yaml'), 'packages: []');
  assert.throws(() => next.verify(store), /workspace/);
  assert(!existsSync(target));
});

test('runtime recognizes registry aliases and refuses relocations of local sources, patches and workspaces', t => {
  const { root, write } = setup(t);
  for (const spec of ['^1.0.0', '>= 3 < 6 || 7.x', '*', 'npm:@scope/pkg@^1.1.0']) {
    write('package.json', JSON.stringify({ dependencies: { name: spec } }));
    runtimeInputs(root).verify();
  }
  for (const spec of ['link:../x', 'file:./local', './source', '../source', '/local', 'workspace:*',
    'npm:pkg@file:local', 'github:org/repo', 'https://example.invalid/a.tgz', 'org/repo']) {
    write('package.json', JSON.stringify({ dependencies: { name: spec } }));
    assert.throws(() => runtimeInputs(root), /registry packages/);
  }
  write('package.json', JSON.stringify({ pnpm: { overrides: { foo: 'file:../local' } } }));
  assert.throws(() => runtimeInputs(root), /registry packages/);
  write('package.json', manifest);
  for (const extra of [
    '  sibling: {}', 'patchedDependencies:', '  version: link:../a',
    '    resolution: {type: directory, directory: ../a}',
    '    resolution: {integrity: sha512-AQ==, tarball: https://user@example.invalid/a.tgz}',
    '    resolution: {integrity: sha512-AQ==, tarball: https://example.invalid/a.tgz?key=sensitive-value}',
  ]) {
    write('pnpm-lock.yaml', lock + extra + '\n');
    assert.throws(() => runtimeInputs(root), /registry packages/);
  }
  write('pnpm-lock.yaml', lock);
  write('pnpm-workspace.yaml', 'packages: []');
  assert.throws(() => runtimeInputs(root), /workspace/);
});

test('runtime refuses changed sources, linked input files and interrupted operations', t => {
  const { root, dir, file, target, write, run } = setup(t);
  const plan = runtimeInputs(root);
  renameSync(file('pnpm-lock.yaml'), join(dir, 'saved-lock'));
  write('pnpm-lock.yaml', lock);
  assert.throws(() => plan.verify(), /changed/);
  write(marker, 'preserve');
  assert.match(run(1, [target, '--check', '--json']), /operation marker/);
  assert.match(run(1, [target]), /operation marker/);
  assert.equal(readFileSync(file(marker), 'utf8'), 'preserve');
  assert(!existsSync(target));
  linkSync(file('package.json'), join(dir, 'saved-manifest'));
  assert.throws(() => runtimeInputs(root), /unlinked regular file/);
  assert.match(run(1, [target, '--check']), /unlinked regular files/);
  assert.match(run(1, [target]), /unlinked regular files/);
  assert(!existsSync(target));
});

test('a stale lock leaves a marked partial destination and hides private diagnostics', t => {
  const { target, file, write, run } = setup(t);
  write('package.json', JSON.stringify({ dependencies: { 'private-dependency': '1.0.0' } }));
  assert.match(run(1, [target]), /frozen lockfile does not match/);
  assert(existsSync(join(target, marker)));
  assert(!existsSync(file(marker)));
  assert.equal(readFileSync(file('pnpm-lock.yaml'), 'utf8'), lock);
  assert.match(run(1, [target]), /new runtime directory/);
  assert(existsSync(join(target, marker)));
});
