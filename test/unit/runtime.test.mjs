import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, linkSync, mkdirSync, readFileSync, readdirSync, renameSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runtimeSize } from '../../src/cli/reuse.mjs';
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
  const run = (code, args, extra = {}) => {
    const result = spawnSync(process.execPath, [cli, 'runtime', ...args], {
      cwd: root, env: { ...env, ...extra }, timeout: 30000, windowsHide: true, encoding: 'utf8',
    });
    if (result.error) throw result.error;
    const output = result.stdout + result.stderr;
    assert.equal(result.status, code, output);
    assert.doesNotMatch(output, /private-|n27-offline-runtime-|sensitive-value|example\.invalid/);
    return output;
  };
  return { dir, root, store, target, file, write, run };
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
  const output = await runtimeSize(root, target);
  assert.match(output, /Runtime: 15 B/);
  assert.match(output, /Build: 13 B/);
  assert.match(output, /Shared by build and runtime: 6 B/);
  assert.match(output, /Build only: 7 B/);
  assert.match(output, /Runtime only: 9 B/);
  assert.match(output, /all links here: 4 B.*linked outside: 5 B/);
  assert.match(output, /Combined: 22 B/);
  assert.doesNotMatch(output, /private|dev-only|from-store|n27-offline-runtime/);
  await assert.rejects(runtimeSize(root, root), /directories changed/);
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
  const { dir, root, target, run } = setup(t);
  const other = join(dir, 'private-data');
  mkdirSync(other);
  writeFileSync(join(other, 'keep'), 'sensitive-value');
  symlinkSync(other, join(root, 'node_modules'), kind);
  const output = run(0, [target, '--report-size']);
  assert.match(output, /Runtime size unavailable/);
  assert.match(output, /installed offline/);
  assert.doesNotMatch(output, /N27 runtime ·|Combined:/);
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
  assert.match(run(1, [target]), /operation marker/);
  assert.equal(readFileSync(file(marker), 'utf8'), 'preserve');
  assert(!existsSync(target));
  linkSync(file('package.json'), join(dir, 'saved-manifest'));
  assert.throws(() => runtimeInputs(root), /unlinked regular file/);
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
