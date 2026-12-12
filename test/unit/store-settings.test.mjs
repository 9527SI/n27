import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import test from 'node:test';
import { isolatedEnvironment } from '../../src/engine/isolated-environment.mjs';
import { createScratch } from '../../src/scratch.mjs';

const cli = fileURLToPath(new URL('../../bin/n27.mjs', import.meta.url));
function setup(t) {
  const { path: root, cleanup } = createScratch('n27-store-settings-');
  t.after(cleanup);
  const env = isolatedEnvironment(root);
  delete env.N27_STORE_DIR;
  const app = join(root, 'app');
  const write = (name, contents) => writeFileSync(join(app, name), contents);
  const read = name => readFileSync(join(app, name), 'utf8');
  mkdirSync(join(app, 'local'), { recursive: true });
  write('package.json', JSON.stringify({ name: 'app', private: true, dependencies: { local: 'file:./local' } }));
  write('local/package.json', '{"name":"local","version":"1.0.0"}');
  write('local/index.js', 'module.exports = 42;');
  function run(...args) {
    const result = spawnSync(process.execPath, [cli, ...args], {
      cwd: app, env, windowsHide: true, encoding: 'utf8', timeout: 45000,
    });
    if (result.error) throw result.error;
    assert(!existsSync(join(app, '.n27-migration.lock')));
    return result;
  }
  return { root, app, write, read, run, env };
}

function rejected(result, reason = /N27_STORE_DIR/) {
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stderr, reason);
  assert.doesNotMatch(result.stdout + result.stderr, /n27-store-settings-|private-sentinel/);
}

test('the default store in a temporary home supports a first lock and frozen reinstalls', t => {
  const { app, root, run, read } = setup(t);
  for (const command of [['lock', '--offline'], ['install', '--offline', '--frozen-lockfile'], ['install', '--offline']]) {
    const result = run(...command);
    assert.equal(result.status, 0, result.stdout + result.stderr);
  }
  const store = JSON.parse(read('node_modules/.modules.yaml')).storeDir;
  assert(!relative(root, store).startsWith('..'));
  assert.equal(createRequire(join(app, 'package.json'))('local'), 42);
});

test('a store from project or user settings cannot write into a reserved directory', t => {
  const { app, env, read, run, write } = setup(t);
  const before = read('package.json');
  const cases = [
    ['.git', ['add', 'file:./local', '--offline']],
    ['node_modules', ['install', '--offline']],
    ['.n27-migration-sample', ['lock', '--offline']],
  ];
  for (const [name, args] of cases) {
    write('.npmrc', 'store-dir=./' + name + '/private-sentinel\n');
    rejected(run(...args));
    assert(!existsSync(join(app, name)));
    assert(!existsSync(join(app, 'pnpm-lock.yaml')));
    assert.equal(read('package.json'), before);
  }
  write('.npmrc', 'store-dir=.\n');
  rejected(run('install', '--offline'));
  assert(!existsSync(join(app, 'v10')));
  write('.npmrc', '');
  writeFileSync(env.npm_config_userconfig, 'store-dir=./.git/private-sentinel\n');
  rejected(run('install', '--offline'));
  assert(!existsSync(join(app, '.git')));
  assert.equal(read('package.json'), before);
});

test('store resolution rejects a physical alias and conflicting stores before changing dependencies', t => {
  const { app, root, run, read, write, env } = setup(t);
  const reserved = join(root, '.n27-migration-existing');
  mkdirSync(reserved);
  writeFileSync(join(reserved, 'keep'), 'preserve');
  symlinkSync(reserved, join(root, 'alias'), process.platform === 'win32' ? 'junction' : 'dir');
  env.npm_config_store_dir = join(root, 'alias', 'private-sentinel');
  rejected(run('install', '--offline'));
  assert.deepEqual(readdirSync(reserved), ['keep']);
  assert.equal(readFileSync(join(reserved, 'keep'), 'utf8'), 'preserve');

  delete env.npm_config_store_dir;
  write('.npmrc', 'store-dir=../store with spaces\n');
  const installed = run('install', '--offline');
  assert.equal(installed.status, 0, installed.stdout + installed.stderr);
  const metadata = read('node_modules/.modules.yaml');
  const store = join(root, 'store with spaces', 'v10');
  assert.equal(relative(store, JSON.parse(metadata).storeDir), '');
  write('node_modules/keep', 'keep');
  write('.npmrc', 'store-dir=../different\nconfirm-modules-purge=false\n');
  rejected(run('install', '--offline', '--frozen-lockfile'), /store-mismatch/);
  assert(!existsSync(join(root, 'different')));
  assert.equal(read('node_modules/.modules.yaml'), metadata);
  assert.equal(read('node_modules/keep'), 'keep');

  // An explicit, valid choice takes precedence over a stale setting.
  env.N27_STORE_DIR = store;
  write('.npmrc', 'store-dir=.git/private-sentinel\n');
  const again = run('install', '--offline', '--frozen-lockfile');
  assert.equal(again.status, 0, again.stdout + again.stderr);
  assert(!existsSync(join(app, '.git')));
  assert.equal(read('node_modules/keep'), 'keep');
  assert.equal(createRequire(join(app, 'package.json'))('local'), 42);
});

test('import and migration stop before moving npm files or creating a backup if the store is unsafe', t => {
  const { app, read, write, run } = setup(t);
  const pkg = '{"name":"app","private":true,"packageManager":"npm@10.0.0"}';
  const lock = '{"name":"app","lockfileVersion":3,"packages":{"":{"name":"app"}}}';
  write('package.json', pkg);
  write('package-lock.json', lock);
  mkdirSync(join(app, 'node_modules'));
  write('node_modules/keep', 'preserve');
  write('.npmrc', 'store-dir=./node_modules/private-sentinel\n');
  const before = readdirSync(app);
  for (const command of [['import'], ['install', '--migrate']]) {
    rejected(run(...command));
    assert.deepEqual(readdirSync(app), before);
    assert.deepEqual(readdirSync(join(app, 'node_modules')), ['keep']);
    assert.equal(read('node_modules/keep'), 'preserve');
    assert.equal(read('package.json'), pkg);
    assert.equal(read('package-lock.json'), lock);
  }
  write('.npmrc', 'store-dir=../safe\n');
  const imported = run('import');
  assert.equal(imported.status, 0, imported.stdout + imported.stderr);
  assert.equal(read('node_modules/keep'), 'preserve');
  assert.equal(read('package-lock.json'), lock);
  assert.equal(read('package.json'), pkg);
  assert(existsSync(join(app, 'pnpm-lock.yaml')));
});

// Inject the edit in a child process at an exact boundary so the regression
// does not depend on scheduler timing. No package manager may write afterwards.
async function interruptWrite() {
  const { default: child } = await import('node:child_process');
  const { default: fs } = await import('node:fs');
  const { syncBuiltinESMExports } = await import('node:module');
  const { pathToFileURL } = await import('node:url');
  const { main } = await import(new URL('../src/cli/main.mjs', pathToFileURL(process.argv[1])));
  const [, , when, name, ...args] = process.argv;
  const spawn = child.spawnSync;
  const write = fs.writeFileSync;
  function change() {
    if (name === 'node_modules') {
      fs.renameSync(name, 'original');
      fs.mkdirSync(name);
      write('node_modules/edited', 'preserve');
    } else {
      if (fs.existsSync(name)) fs.renameSync(name, 'original');
      write(name, name === 'package.json' ? '{"workspaces":["packages/*"]}' : 'private-sentinel');
    }
  }
  child.spawnSync = (bin, flags, options) => {
    if (flags[1] !== 'store') throw new Error('Unexpected engine write');
    const result = spawn(bin, flags, options);
    if (when === 'lookup') change();
    return result;
  };
  fs.writeFileSync = (path, ...options) => {
    write(path, ...options);
    if (when === 'backup' && String(path).endsWith('recovery.txt')) change();
  };
  syncBuiltinESMExports();
  try { await main(args); }
  catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}

function interrupt({ app, env }, when, name, ...args) {
  const script = '(' + interruptWrite.toString() + ')()';
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', script, cli, when, name, ...args], {
    cwd: app, env, windowsHide: true, encoding: 'utf8', timeout: 45000,
  });
  if (result.error) throw result.error;
  rejected(result, /Project changed|operation marker changed|pnpm workspace/);
}

test('recheck inputs after the store lookup before install, add, import or lock', t => {
  for (const [name, ...args] of [
    ['package.json', 'install', '--offline'],
    ['pnpm-lock.yaml', 'install', '--frozen-lockfile', '--offline'],
    ['yarn.lock', 'add', '--offline', 'file:./local'],
    ['.npmrc', 'import'],
    ['.n27-migration.lock', 'lock', '--offline'],
    ['pnpm-workspace.yaml', 'install', '--offline'],
  ]) {
    const x = setup(t);
    if (args[0] === 'import') x.write('package-lock.json', '{"lockfileVersion":3}');
    if (name === 'pnpm-lock.yaml') x.write(name, 'lockfileVersion: 9.0');
    interrupt(x, 'lookup', name, ...args);
    assert.equal(x.read(name), name === 'package.json' ? '{"workspaces":["packages/*"]}' : 'private-sentinel');
    assert.equal(existsSync(join(x.app, '.n27-migration.lock')), name === '.n27-migration.lock');
    assert.equal(existsSync(join(x.app, 'pnpm-lock.yaml')), name === 'pnpm-lock.yaml');
    assert(!existsSync(join(x.app, 'node_modules')));
  }
});

test('changes during backup stop migration before moving dependencies or replacing the manifest', t => {
  for (const name of ['node_modules', 'pnpm-lock.yaml', 'package-lock.json', 'package.json']) {
    const x = setup(t);
    const pkg = x.read('package.json');
    const lock = '{"lockfileVersion":3}';
    x.write('package-lock.json', lock);
    mkdirSync(join(x.app, 'node_modules'));
    x.write('node_modules/keep', 'preserve');
    interrupt(x, 'backup', name, 'install', '--migrate');
    assert.equal(x.read(name === 'node_modules' ? 'original/keep' : 'node_modules/keep'), 'preserve');
    if (name === 'node_modules') assert.equal(x.read('node_modules/edited'), 'preserve');
    if (name === 'pnpm-lock.yaml') assert.equal(x.read(name), 'private-sentinel');
    assert.equal(x.read('package.json'), name === 'package.json' ? '{"workspaces":["packages/*"]}' : pkg);
    assert.equal(x.read('package-lock.json'), name === 'package-lock.json' ? 'private-sentinel' : lock);
    const [backup] = readdirSync(x.app).filter(item => item.startsWith('.n27-migration-'));
    assert.equal(x.read(join(backup, 'package.json')), pkg);
    assert.equal(x.read(join(backup, 'npm-lock.original')), lock);
    assert(!existsSync(join(x.app, backup, 'node_modules')));
    assert(!existsSync(join(x.app, '.n27-migration.lock')));
  }
});
