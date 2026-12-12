import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync, linkSync, mkdirSync, readFileSync, readdirSync, renameSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrationPlan, migrateNpm } from '../../src/migration/npm.mjs';
import { runLock } from '../../src/cli/lock.mjs';
import { splitImportMethod } from '../../src/cli/import-method.mjs';
import { withProjectLock } from '../../src/operation-lock.mjs';
import { createScratch } from '../../src/scratch.mjs';

const cli = fileURLToPath(new URL('../../bin/n27.mjs', import.meta.url));
const version = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url))).dependencies.pnpm;

function fixture(t) {
  const { path: dir, cleanup } = createScratch('n27-protection-');
  t.after(cleanup);
  const root = join(dir, 'app');
  mkdirSync(root);
  const path = (...args) => join(root, ...args);
  const write = (name, value) => writeFileSync(path(name), value);
  const read = name => readFileSync(path(name), 'utf8');
  const pkg = JSON.stringify({ name: 'sample', private: true, scripts: { postinstall: 'node missing.cjs' } });
  const lock = JSON.stringify({ name: 'sample', lockfileVersion: 3, packages: { '': { name: 'sample' } } });
  write('package.json', pkg);
  const withEnvironment = (env, ...args) => {
    const result = spawnSync(process.execPath, [cli, ...args], {
      cwd: root, encoding: 'utf8', timeout: 30000,
      env: { ...process.env, CI: 'true', N27_STORE_DIR: join(dir, 'store'), npm_config_offline: 'true', ...env },
    });
    if (result.error) throw result.error;
    return result;
  };
  const run = (...args) => withEnvironment({}, ...args);
  return { dir, root, path, read, write, run, withEnvironment, lock, pkg };
}

function localInstallation(t) {
  const x = fixture(t);
  mkdirSync(x.path('dep'));
  x.write('dep/package.json', JSON.stringify({ name: 'local-dep', version: '1.0.0' }));
  x.write('dep/index.js', 'module.exports = 42;');
  x.write('package.json', JSON.stringify({
    name: 'fixture', private: true, dependencies: { 'local-dep': 'file:./dep' },
  }));
  x.write('.npmrc', 'ci=true\nconfirm-modules-purge=false\n');
  const first = x.run('install', '--offline');
  assert.equal(first.status, 0, first.stdout + first.stderr);
  assert(existsSync(x.path('node_modules/.modules.yaml')));
  x.write('node_modules/keep.txt', 'user content');
  return x;
}

test('CI never approves pnpm recreation on store and layout changes', t => {
  const x = localInstallation(t);
  const original = ['package.json', 'pnpm-lock.yaml', 'node_modules/.modules.yaml', 'node_modules/keep.txt'];
  const snapshot = () => original.map(x.read);
  const before = snapshot();
  const blocked = (result, reason) => {
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stdout + result.stderr, reason);
    assert.match(result.stderr, /clean copy/);
    assert.deepEqual(snapshot(), before);
    assert(!existsSync(x.path('.n27-migration.lock')));
  };
  const other = join(x.dir, 'other-store');
  const report = x.withEnvironment({ N27_STORE_DIR: other }, 'doctor', '--redact', '--json');
  assert.equal(report.status, 1);
  assert.equal(JSON.parse(report.stdout).projects[0].findings[0].code, 'store-mismatch');
  assert.doesNotMatch(report.stdout + report.stderr, /n27-protection-|other-store/);
  blocked(x.withEnvironment({ N27_STORE_DIR: other }, 'install', '--offline', '--frozen-lockfile'), /store-mismatch/);
  blocked(x.withEnvironment({ CI: 'false', N27_STORE_DIR: other }, 'install', '--offline'), /store-mismatch/);
  blocked(x.withEnvironment({ N27_STORE_DIR: other }, 'add', 'file:./dep', '--offline'), /store-mismatch/);
  assert(!existsSync(other));
  x.write('.npmrc', 'confirm-modules-purge=false\nvirtual-store-dir-max-length=97\n');
  blocked(x.run('install', '--offline'), /ABORTED_REMOVE_MODULES_DIR_NO_TTY/);
  x.write('.npmrc', 'confirm-modules-purge=false\n');
  const again = x.run('install', '--offline', '--frozen-lockfile');
  assert.equal(again.status, 0, again.stdout + again.stderr);
  assert.equal(x.read('node_modules/keep.txt'), 'user content');
});

test('a full install resists implicit dependency pruning on reinstall and add', t => {
  const x = fixture(t);
  for (const name of ['main', 'tools', 'extra', 'another']) {
    mkdirSync(x.path(name));
    x.write(name + '/package.json', JSON.stringify({ name, version: '1.0.0' }));
    x.write(name + '/index.js', 'module.exports = ' + JSON.stringify(name));
  }
  x.write('package.json', JSON.stringify({
    name: 'sample', private: true, dependencies: { main: 'file:./main' },
    devDependencies: { tools: 'file:./tools' }, optionalDependencies: { extra: 'file:./extra' },
  }));
  const initial = x.run('install', '--offline');
  assert.equal(initial.status, 0, initial.stderr + initial.stdout);
  const files = ['main', 'tools', 'extra'].map(n => 'node_modules/' + n + '/index.js');
  const before = files.map(x.read);
  x.write('node_modules/local-note', 'preserve');
  const lock = x.read('pnpm-lock.yaml');
  const denied = x.run('install', '--no-optional', '--offline');
  assert.equal(denied.status, 1);
  assert.match(denied.stderr, /optional-layout/);
  assert.deepEqual(files.map(x.read), before);
  assert.equal(x.read('pnpm-lock.yaml'), lock);
  assert.equal(x.read('node_modules/local-note'), 'preserve');
  const check = result => {
    assert.equal(result.status, 0, result.stderr + result.stdout);
    assert.deepEqual(files.map(x.read), before);
    assert.equal(x.read('node_modules/local-note'), 'preserve');
    const { included } = JSON.parse(x.read('node_modules/.modules.yaml'));
    assert.deepEqual(included, { dependencies: true, devDependencies: true, optionalDependencies: true });
  };
  x.write('.npmrc', 'production=true\noptional=false\nconfirm-modules-purge=false\nci=true\n');
  check(x.run('install', '--frozen-lockfile', '--offline'));
  assert.equal(x.read('pnpm-lock.yaml'), lock);
  x.write('.npmrc', 'only=dev\ndev=true\n');
  check(x.withEnvironment({ npm_config_production: 'true', NODE_ENV: 'production' }, 'install', '--offline'));
  assert.equal(x.read('pnpm-lock.yaml'), lock);
  check(x.run('add', '-D', 'file:./another', '--offline'));
  assert(JSON.parse(x.read('package.json')).devDependencies.another);
  assert.equal(x.read('node_modules/another/index.js'), 'module.exports = "another"');
});

test('migration and add install usable direct dependencies despite lock-only or link settings', t => {
  const x = fixture(t);
  for (const name of ['dep', 'extra']) {
    mkdirSync(x.path(name));
    x.write(name + '/package.json', JSON.stringify({ name, version: '1.0.0' }));
    x.write(name + '/index.js', 'module.exports = ' + JSON.stringify(name));
  }
  const dependencies = { dep: 'file:./dep' };
  x.write('package.json', JSON.stringify({ name: 'fixture', private: true, dependencies }));
  const lock = JSON.stringify({
    name: 'fixture', lockfileVersion: 3, requires: true,
    packages: {
      '': { name: 'fixture', dependencies },
      dep: { name: 'dep', version: '1.0.0' },
      'node_modules/dep': { resolved: 'dep', link: true },
    },
  });
  x.write('package-lock.json', lock);
  mkdirSync(x.path('node_modules'));
  x.write('node_modules/original', 'preserve');
  const config = 'lockfile-only=true\nenable-modules-dir=false\nsymlink=false\n';
  x.write('.npmrc', config);
  const migrated = x.run('install', '--migrate');
  assert.equal(migrated.status, 0, migrated.stdout + migrated.stderr);
  const load = createRequire(x.path('package.json'));
  assert.equal(load('dep'), 'dep');
  const backup = readdirSync(x.root).find(name => name.startsWith('.n27-migration-'));
  assert.equal(x.read(join(backup, 'node_modules', 'original')), 'preserve');
  const added = x.run('add', '--offline', 'file:./extra');
  assert.equal(added.status, 0, added.stdout + added.stderr);
  assert.equal(load('extra'), 'extra');
  assert.equal(x.read('package-lock.json'), lock);
  assert.equal(x.read('.npmrc'), config);
});

test('an incomplete install that reports success still restores the original npm project', t => {
  for (const metadata of [false, true]) {
    const x = fixture(t);
    const manifest = JSON.stringify({ name: 'fixture', dependencies: { '@sample/missing': '1.0.0' } });
    x.write('package.json', manifest);
    x.write('package-lock.json', x.lock);
    mkdirSync(x.path('node_modules'));
    x.write('node_modules/original', 'keep');
    assert.throws(() => migrateNpm(migrationPlan(x.root), version, ([cmd]) => {
      if (cmd === 'import') x.write('pnpm-lock.yaml', 'lockfileVersion: 9.0');
      else if (metadata) {
        mkdirSync(x.path('node_modules'));
        x.write('node_modules/.modules.yaml', JSON.stringify({
          layoutVersion: 5, storeDir: join(x.dir, 'store', 'v10'), nodeLinker: 'isolated', virtualStoreDir: '.pnpm',
          included: { dependencies: true, devDependencies: false, optionalDependencies: true },
        }));
      }
      return 0;
    }), /Original project restored/);
    assert.equal(x.read('node_modules/original'), 'keep');
    assert.equal(x.read('package.json'), manifest);
    assert.equal(x.read('package-lock.json'), x.lock);
    assert(!existsSync(x.path('pnpm-lock.yaml')));
    assert(!existsSync(x.path('.n27-migration.lock')));
  }
});

test('an edited operation marker survives even when the inode did not change', t => {
  const x = fixture(t);
  const marker = '.n27-migration.lock';
  assert.throws(() => runLock(x.root, [], () => {
    x.write(marker, 'other writer');
    x.write('pnpm-lock.yaml', 'new lock');
    return 0;
  }), /operation marker changed/);
  assert.equal(x.read(marker), 'other writer');
  assert.equal(x.read('pnpm-lock.yaml'), 'new lock');
  assert.equal(x.read('package.json'), x.pkg);
});

test('production mode requires a pnpm lock and never migrates or trims a development tree', t => {
  const x = fixture(t);
  x.write('package-lock.json', x.lock);
  mkdirSync(x.path('node_modules'));
  x.write('node_modules/untouched', 'original');
  const before = readdirSync(x.root);
  for (const flags of [['--prod'], ['--prod', '--migrate'], ['--prod', '--prod'],
    ['--no-optional'], ['--no-optional', '--migrate'], ['--no-optional', '--no-optional'], ['--prod', '--no-optional']]) {
    const result = x.run('install', ...flags);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /pnpm-lock\.yaml|separately|only once/);
  }
  assert.deepEqual(readdirSync(x.root), before);
  assert.equal(x.read('node_modules/untouched'), 'original');
  assert.equal(x.read('package-lock.json'), x.lock);
  const y = localInstallation(t);
  const files = ['package.json', 'pnpm-lock.yaml', 'node_modules/keep.txt', 'node_modules/.modules.yaml'];
  const snapshot = files.map(y.read);
  const preflight = y.run('doctor', '--prod', '--redact', '--json');
  assert.equal(preflight.status, 1);
  assert.match(preflight.stdout, /production-layout/);
  const denied = y.run('install', '--prod', '--offline', '--import-method', 'copy');
  assert.equal(denied.status, 1);
  assert.match(denied.stderr, /production-layout/);
  assert.match(y.run('add', '-D', '-O', 'file:./dep').stderr, /either -D or -O/);
  assert.deepEqual(files.map(y.read), snapshot);
  y.write('node_modules/.modules.yaml', 'layoutVersion: 5\n');
  for (const args of [['install', '--prod'], ['install'], ['add', 'file:./dep']]) {
    const result = y.run(...args);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /layout-unverified/);
  }
  assert.equal(y.read('node_modules/.modules.yaml'), 'layoutVersion: 5\n');
  assert.equal(y.read('node_modules/keep.txt'), 'user content');
  assert(!existsSync(y.path('.n27-migration.lock')));
});

test('invalid UTF-8 and missing or incompatible layout versions stop writers before pnpm touches installation records', t => {
  const x = localInstallation(t);
  const record = 'node_modules/.modules.yaml';
  const observed = JSON.parse(x.read(record));
  assert.equal(observed.layoutVersion, 5);
  const corrupt = Buffer.from(JSON.stringify({ ...observed, comment: '!' }));
  corrupt[corrupt.lastIndexOf('!')] = 0xff;
  const stable = ['package.json', 'pnpm-lock.yaml', 'node_modules/keep.txt', 'node_modules/local-dep/index.js'];
  const before = stable.map(x.read);
  for (const [data, reason] of [
    [corrupt, /layout-unverified/],
    [Buffer.from(JSON.stringify({ ...observed, layoutVersion: undefined })), /layout-unverified/],
    [Buffer.from(JSON.stringify({ ...observed, layoutVersion: 99 })), /layout-mismatch/],
  ]) {
    x.write(record, data);
    for (const args of [['install', '--offline', '--frozen-lockfile'], ['add', '--offline', 'file:./dep']]) {
      const result = x.run(...args);
      assert.equal(result.status, 1, result.stdout + result.stderr);
      assert.match(result.stderr, reason);
      assert.doesNotMatch(result.stdout + result.stderr, /ERR_PNPM|ABORTED_REMOVE/);
      assert.deepEqual(readFileSync(x.path(record)), data);
      assert.deepEqual(stable.map(x.read), before);
      assert(!existsSync(x.path('.n27-migration.lock')));
    }
  }
});

test('CI still rejects a stale lockfile on a protected reinstall without an explicit frozen flag', t => {
  const x = localInstallation(t);
  const original = x.read('pnpm-lock.yaml');
  x.write('package.json', JSON.stringify({ name: 'fixture', private: true, dependencies: {} }));
  const result = x.run('install', '--offline');
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stdout + result.stderr, /OUTDATED_LOCKFILE/);
  assert.equal(x.read('pnpm-lock.yaml'), original);
  assert.equal(x.read('node_modules/keep.txt'), 'user content');
});

test('real import and frozen install ignore scripts and hooks, keep npm data and respect the explicit store', t => {
  const x = fixture(t);
  x.write('package-lock.json', x.lock);
  x.write('.npmrc', 'ignore-pnpmfile=false\nignore-scripts=false\nstore-dir=other\nmodules-dir=wrong\n');
  x.write('.pnpmfile.cjs', 'throw new Error("unexpected hook")');
  mkdirSync(x.path('node_modules'));
  x.write('node_modules/marker', 'untouched');
  const store = x.run('store', 'path');
  assert.equal(store.status, 0, store.stderr + store.stdout);
  assert.equal(relative(join(x.dir, 'store'), store.stdout.trim()), 'v10');
  const result = x.run('install', '--migrate');
  assert.equal(result.status, 0, result.stderr + result.stdout);
  assert.equal(x.read('package-lock.json'), x.lock);
  assert.equal(JSON.parse(x.read('package.json')).packageManager, 'pnpm@' + version);
  const backups = readdirSync(x.root).filter(s => s.startsWith('.n27-migration-'));
  assert.equal(backups.length, 1);
  assert.equal(x.read(join(backups[0], 'node_modules', 'marker')), 'untouched');
  assert.equal(x.read(join(backups[0], 'package.json')), x.pkg);
  const init = spawnSync('git', ['init', '-q', '--template='], { cwd: x.root, encoding: 'utf8' });
  if (init.error?.code !== 'ENOENT') {
    assert.equal(init.status, 0, init.stderr);
    const files = spawnSync('git', ['ls-files', '--others', '--exclude-standard', '--', backups[0]], {
      cwd: x.root, encoding: 'utf8',
    });
    assert.equal(files.status, 0, files.stderr);
    assert.equal(files.stdout, '', 'Git would stage the private backup');
  }
  assert(!existsSync(x.path('wrong')));
  assert(!existsSync(x.path('.n27-migration.lock')));
  const again = x.run('install', '--offline', '--frozen-lockfile');
  assert.equal(again.status, 0, again.stderr + again.stdout);
});

test('no implicit replacement of unmanaged modules or linked directories', t => {
  const x = fixture(t);
  const mods = x.path('node_modules');
  const external = join(x.dir, 'other');
  mkdirSync(mods);
  x.write('node_modules/marker', 'keep');
  assert.match(x.run('install', '--offline').stderr, /not a recognized/);
  renameSync(mods, external);
  symlinkSync(external, mods, process.platform === 'win32' ? 'junction' : 'dir');
  assert.match(x.run('add', 'x').stderr, /physical directory/);
  assert.equal(x.read('node_modules/marker'), 'keep');
  assert.equal(x.read('package.json'), x.pkg);
});

test('custom lockfile and module directories cannot redirect an install outside the project', t => {
  const x = fixture(t);
  const neighbor = join(x.dir, 'neighbor');
  mkdirSync(neighbor);
  writeFileSync(join(neighbor, 'marker'), 'untouched');
  x.write('.npmrc', [
    'lockfile-dir=../neighbor',
    'modules-dir=../neighbor/modules',
    'virtual-store-dir=../neighbor/virtual',
    'git-branch-lockfile=true',
    'lockfile=false',
  ].join('\n'));
  const result = x.run('install', '--offline');
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert(existsSync(x.path('pnpm-lock.yaml')));
  assert(existsSync(x.path('node_modules')));
  assert.deepEqual(readdirSync(neighbor), ['marker']);
});

test('frozen, conflicting, and workspace projects never enter automatic migration', t => {
  const x = fixture(t);
  x.write('package-lock.json', x.lock);
  assert.match(x.run('install', '--migrate', '--frozen-lockfile').stderr, /requires an existing/);
  x.write('yarn.lock', 'foreign');
  assert.match(x.run('import').stderr, /lockfiles/);
  writeFileSync(join(x.dir, 'pnpm-workspace.yaml'), "packages: ['app']\n");
  assert.match(x.run('install', '--migrate').stderr, /workspace/);
  assert.equal(x.read('package.json'), x.pkg);
  assert(!existsSync(x.path('pnpm-lock.yaml')));
});

test('all writers respect an interrupted operation and leave its marker intact', t => {
  const x = fixture(t);
  withProjectLock(x.root, () => {
    assert.match(x.run('install', '--offline').stderr, /running or interrupted/);
    assert.match(x.run('add', 'x').stderr, /running or interrupted/);
    x.write('package-lock.json', x.lock);
    assert.match(x.run('import').stderr, /running or interrupted/);
    assert.match(x.run('install', '--migrate').stderr, /running or interrupted/);
    assert(existsSync(x.path('.n27-migration.lock')));
  });
  assert(!existsSync(x.path('.n27-migration.lock')));
  assert.equal(x.read('package.json'), x.pkg);
});

test('a changed directory or hard-linked manifest invalidates the approved plan', t => {
  const x = fixture(t);
  x.write('package-lock.json', x.lock);
  mkdirSync(x.path('node_modules'));
  const plan = migrationPlan(x.root);
  renameSync(x.path('node_modules'), x.path('previous'));
  mkdirSync(x.path('node_modules'));
  assert.throws(() => migrateNpm(plan, version), /Project changed/);
  const next = migrationPlan(x.root);
  linkSync(x.path('package.json'), join(x.dir, 'copy'));
  assert.throws(() => migrateNpm(next, version), /unlinked regular file/);
  assert.equal(readFileSync(join(x.dir, 'copy'), 'utf8'), x.pkg);
  assert(!existsSync(x.path('.n27-migration.lock')));
});

test('an intervening edit during rollback survives and preserves the recovery marker', t => {
  const x = fixture(t);
  x.write('package-lock.json', x.lock);
  mkdirSync(x.path('node_modules'));
  x.write('node_modules/before', 'keep');
  assert.throws(() => migrateNpm(migrationPlan(x.root), version, () => {
    x.write('package.json', '{"name":"changed"}');
    return 1;
  }), /rollback incomplete/);
  assert.equal(x.read('package.json'), '{"name":"changed"}');
  assert.equal(x.read('node_modules/before'), 'keep');
  assert(existsSync(x.path('.n27-migration.lock')));
  const backup = readdirSync(x.root).find(s => s.startsWith('.n27-migration-'));
  assert.equal(x.read(join(backup, 'package.json')), x.pkg);
});

test('import methods accept a single known value and preserve unrelated flags and package specs', () => {
  for (const method of ['auto', 'copy', 'clone', 'clone-or-copy', 'hardlink']) {
    const args = ['test@1', '-D', '--offline'];
    assert.deepEqual(splitImportMethod([...args, '--import-method', method], 'same'), { args, method });
    assert.deepEqual(splitImportMethod(['--import-method=' + method, ...args], 'unknown'), { args, method });
  }
  assert.deepEqual(splitImportMethod(['--offline'], 'unknown'), { args: ['--offline'], method: undefined });
  for (const value of ['', 'automatic', 'hardLink', ' hardlink', '--force', '--config.ignore-scripts=false']) {
    assert.throws(() => splitImportMethod(['--import-method', value]), /--import-method/);
  }
  assert.throws(() => splitImportMethod(['--import-method']), /--import-method/);
  assert.throws(() => splitImportMethod(['--import-method=copy', '--import-method', 'auto']), /only once/);
  assert.throws(() => splitImportMethod(['--import-method=hardlink'], 'different'), /project volume/);
  assert.equal(splitImportMethod(['--import-method=clone-or-copy'], 'different').method, 'clone-or-copy');
});

test('invalid method requests stop before migration, lock acquisition or package installation', t => {
  const x = fixture(t);
  x.write('package-lock.json', x.lock);
  for (const args of [
    ['install', '--migrate', '--import-method=bad'],
    ['install', '--import-method', 'copy', '--import-method', 'auto'],
    ['add', 'x', '--import-method', '--ignore-scripts=false'],
    ['import', '--import-method', 'hardlink'],
  ]) {
    const result = x.run(...args);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /--import-method|Usage: n27 import/);
    assert.equal(x.read('package.json'), x.pkg);
    assert.equal(x.read('package-lock.json'), x.lock);
    assert.deepEqual(readdirSync(x.root).sort(), ['package-lock.json', 'package.json']);
    assert(!existsSync(join(x.dir, 'store')));
  }
});

test('invalid, oversized and non-object manifests stop before migration and never echo their contents', t => {
  const x = fixture(t);
  x.write('package-lock.json', x.lock);
  const before = readdirSync(x.root).sort();
  for (const invalid of [
    'null', '[]', '"private-value"', '{"private-value":oops}', Buffer.from([123, 34, 255, 34, 58, 49, 125]),
    Buffer.alloc(8 * 1024 * 1024 + 1, 32),
  ]) {
    x.write('package.json', invalid);
    const check = x.run('doctor', '--json', '--redact');
    assert.equal(check.status, 1);
    assert.equal(JSON.parse(check.stdout).projects[0].findings[0].code, 'manifest');
    const install = x.run('install', '--migrate');
    assert.equal(install.status, 1);
    assert.match(install.stderr, /package\.json/);
    assert.doesNotMatch(check.stdout + check.stderr + install.stderr + install.stdout, /private-value/);
    assert.deepEqual(readdirSync(x.root).sort(), before);
    assert.deepEqual(readFileSync(x.path('package.json')), Buffer.from(invalid));
    assert.equal(x.read('package-lock.json'), x.lock);
  }
});

test('lock creates only a fresh lock with all categories and ignores hooks and conflicting defaults', t => {
  const x = fixture(t);
  const spec = {
    name: 'fresh', private: true, scripts: { preinstall: 'node no-script.cjs', postinstall: 'node absent.cjs' },
    dependencies: { required: 'file:./required' }, devDependencies: { compiler: 'file:./compiler' },
    optionalDependencies: { extra: 'file:./extra' },
  };
  for (const name of ['required', 'compiler', 'extra']) {
    mkdirSync(x.path(name));
    x.write(name + '/package.json', JSON.stringify({ name, version: '1.0.0' }));
    x.write(name + '/index.js', 'module.exports = 42;');
  }
  const source = JSON.stringify(spec, null, 3) + '\r\n';
  x.write('package.json', source);
  x.write('.pnpmfile.cjs', 'throw Error("unexpected hook")');
  const config = 'lockfile-only=false\nlockfile=false\nenable-modules-dir=true\nignore-scripts=false\n' +
    'frozen-lockfile=true\nupdate=true\nproduction=true\noptional=false\nonly=dev\ngit-branch-lockfile=true\n';
  x.write('.npmrc', config);
  const before = readdirSync(x.root, { recursive: true }).sort();
  const result = x.run('lock', '--offline');
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /Created pnpm-lock.yaml/);
  assert.deepEqual(readdirSync(x.root, { recursive: true }).sort(), [...before, 'pnpm-lock.yaml'].sort());
  assert.equal(x.read('package.json'), source);
  assert.equal(x.read('.npmrc'), config);
  const lock = x.read('pnpm-lock.yaml');
  for (const field of ['dependencies', 'devDependencies', 'optionalDependencies']) assert(lock.includes(field + ':'));
  for (const name of ['required', 'compiler', 'extra']) assert(lock.includes('file:' + name));
  const again = x.run('lock');
  assert.equal(again.status, 1);
  assert.match(again.stderr, /first lockfile only/);
  assert.equal(x.read('pnpm-lock.yaml'), lock);
  assert(!existsSync(x.path('node_modules')));
  x.write('.npmrc', '');
  const installed = x.run('install', '--offline', '--prod', '--no-optional');
  assert.equal(installed.status, 0, installed.stdout + installed.stderr);
  assert.equal(createRequire(x.path('package.json'))('required'), 42);
  for (const name of ['extra', 'compiler']) assert(!existsSync(x.path('node_modules', name)));
  assert.equal(x.read('package.json'), source);
  assert.equal(x.read('pnpm-lock.yaml'), lock);
});

test('lock refuses existing inputs, other managers, invalid flags and operations before contacting the engine', t => {
  for (const name of ['pnpm-lock.yaml', 'pnpm-lock.topic.yaml', 'package-lock.json', 'npm-shrinkwrap.json',
    'yarn.lock', 'bun.lockb', 'bun.lock', 'pnpm-workspace.yaml', '.n27-migration.lock']) {
    const x = fixture(t);
    x.write(name, 'retain me');
    const result = x.run('lock', '--offline');
    assert.equal(result.status, 1, name);
    assert.equal(x.read(name), 'retain me');
    assert.equal(x.read('package.json'), x.pkg);
    assert.deepEqual(readdirSync(x.root).sort(), [name, 'package.json'].sort());
    assert(!existsSync(join(x.dir, 'store')));
  }
  const x = fixture(t);
  for (const args of [['--prod'], ['--offline', '--offline'], ['--no-optional'], ['file:./tool'],
    ['--ignore-scripts=false'], ['--import-method', 'copy'], ['--migrate'], ['--force']]) {
    const result = x.run('lock', ...args);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Usage: n27 lock/);
  }
  for (const packageManager of ['npm@11.0.0', 'yarn@4', [], '', 'pnpm@']) {
    const source = JSON.stringify({ packageManager });
    x.write('package.json', source);
    const result = x.run('lock', '--offline');
    assert.equal(result.status, 1);
    assert.match(result.stderr, /packageManager/);
    assert.equal(x.read('package.json'), source);
  }
  assert.deepEqual(readdirSync(x.root), ['package.json']);
  assert(!existsSync(join(x.dir, 'store')));
});

test('lock rejects physical and linked dependency trees and never writes through existing aliases', t => {
  const x = fixture(t);
  mkdirSync(x.path('node_modules'));
  assert.equal(x.run('lock', '--offline').status, 1);
  x.write('node_modules/sentinel', 'preserve');
  assert.equal(x.run('lock', '--offline').status, 1);
  const saved = join(x.dir, 'retained');
  renameSync(x.path('node_modules'), saved);
  symlinkSync(saved, x.path('node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
  const blocked = x.run('lock', '--offline');
  assert.equal(blocked.status, 1);
  assert.match(blocked.stderr, /node_modules/);
  assert.equal(readFileSync(join(saved, 'sentinel'), 'utf8'), 'preserve');
  assert(!existsSync(x.path('pnpm-lock.yaml')));
  const y = fixture(t);
  y.write('original', 'preserve');
  linkSync(y.path('original'), y.path('pnpm-lock.yaml'));
  assert.equal(y.run('lock', '--offline').status, 1);
  assert.equal(y.read('original'), 'preserve');
  assert(!existsSync(join(y.dir, 'store')));
});

test('lock checks engine results and releases its own marker without undoing concurrent writes', t => {
  for (const scenario of ['missing', 'empty', 'manifest', 'modules', 'failure']) {
    const x = fixture(t);
    const invoke = () => runLock(x.root, ['--offline'], (args, options) => {
      assert(existsSync(x.path('.n27-migration.lock')));
      assert.deepEqual(args, ['install', '--ignore-scripts', '--offline']);
      assert.deepEqual(options, { lockfileOnly: true });
      if (scenario !== 'missing') x.write('pnpm-lock.yaml', scenario === 'empty' ? '' : 'retain');
      if (scenario === 'manifest') x.write('package.json', '{"changed":true}');
      if (scenario === 'modules') mkdirSync(x.path('node_modules'));
      return scenario === 'failure' ? 3 : 0;
    });
    if (scenario === 'failure') assert.equal(invoke(), 3);
    else assert.throws(invoke, /changed|No usable/);
    if (scenario === 'manifest') assert.equal(x.read('package.json'), '{"changed":true}');
    if (scenario === 'modules') assert(existsSync(x.path('node_modules')));
    if (!['missing', 'empty'].includes(scenario)) assert.equal(x.read('pnpm-lock.yaml'), 'retain');
    assert(!existsSync(x.path('.n27-migration.lock')));
  }
});
