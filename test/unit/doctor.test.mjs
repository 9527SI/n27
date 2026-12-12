import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync,
  rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { shortPaths } from '../../scripts/fixture-windows.mjs';
import { checkStandalone } from '../../src/project.mjs';
import { doctor } from '../../src/doctor.mjs';
import { storeLocation } from '../../src/store.mjs';

const cli = fileURLToPath(new URL('../../bin/n27.mjs', import.meta.url));

function fixture(t) {
  const temp = realpathSync(tmpdir());
  const base = mkdtempSync(join(temp, 'n27-preflight-'));
  t.after(() => {
    assert.match(relative(temp, realpathSync(base)), /^n27-preflight-[a-z0-9]+$/i);
    rmSync(base, { recursive: true, force: true, maxRetries: 4 });
  });
  function project(name, pkg = {}) {
    const root = join(base, name);
    mkdirSync(root);
    writeFileSync(join(root, 'package.json'), JSON.stringify(pkg));
    return root;
  }
  return { base, project };
}

test('doctor reports readiness and npm migration without executing scripts or creating a store', t => {
  const { base, project } = fixture(t);
  const clean = project('private-clean');
  const npm = project('private-npm', { scripts: { postinstall: 'node do-not-run.cjs' } });
  writeFileSync(join(npm, 'package-lock.json'), '{}');
  writeFileSync(join(npm, '.pnpmfile.cjs'), 'throw new Error("do not import")');
  writeFileSync(join(npm, '.npmrc'), 'registry=https://private.invalid/\n');
  const store = join(base, 'private-storage', 'store');
  const before = readdirSync(base, { recursive: true }).sort();
  const result = doctor([clean, clean, npm], { store, redact: true });
  assert.equal(result.volumeCount, 1);
  assert.equal(result.blocked, false);
  assert.deepEqual(result.projects.map(p => p.status), ['ready', 'review']);
  assert.deepEqual(result.projects[0].store, { source: 'N27_STORE_DIR', volume: 'same' });
  assert.deepEqual(result.projects[1].findings.map(f => f.code), ['scripts', 'npm-migration']);
  assert.doesNotMatch(JSON.stringify(result), /private|do-not-run|n27-preflight/);
  assert.deepEqual(readdirSync(base, { recursive: true }).sort(), before);
});

test('redacted doctor keeps reporting other projects after a blocker and returns nonzero', t => {
  const { base, project } = fixture(t);
  const app = project('private-app');
  const workspace = project('private-workspace', { workspaces: ['libs/*'] });
  const conflict = project('private-mixed');
  writeFileSync(join(conflict, 'yarn.lock'), 'locked');
  const run = spawnSync(process.execPath, [cli, 'doctor', '--json', '--redact',
    join(base, 'private-missing'), workspace, conflict, app],
  { encoding: 'utf8', env: { ...process.env, N27_STORE_DIR: '' } });
  assert.equal(run.status, 1);
  assert.doesNotMatch(run.stdout + run.stderr, /private|n27-preflight/);
  const report = JSON.parse(run.stdout);
  assert.equal(report.blocked, true);
  assert.deepEqual(report.projects.map(p => p.findings[0]?.code), ['unreadable', 'workspace', 'lock-conflict', undefined]);
  assert.equal(report.projects[3].status, 'ready');
  assert.equal(report.projects[3].store.volume, 'unknown');
});

test('a misplaced store or linked alias blocks migration before any backup or writes', t => {
  const { base, project } = fixture(t);
  const app = project('app');
  const modules = join(app, 'node_modules');
  const alias = join(base, 'linked');
  mkdirSync(modules);
  symlinkSync(modules, alias, process.platform === 'win32' ? 'junction' : 'dir');
  writeFileSync(join(app, 'package-lock.json'), '{}');
  for (const store of ['relative', app, join(modules, 'store'), join(alias, 'store'), join(app, 'package.json')]) {
    assert.throws(() => storeLocation(app, store), /N27_STORE_DIR/);
    assert.equal(doctor([app], { store }).blocked, true);
  }
  const run = spawnSync(process.execPath, [cli, 'install', '--migrate'], {
    cwd: app, encoding: 'utf8', env: { ...process.env, N27_STORE_DIR: join(alias, 'store') },
  });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /N27_STORE_DIR/);
  assert(!existsSync(join(modules, 'store')));
  assert.deepEqual(readdirSync(app).sort(), ['node_modules', 'package-lock.json', 'package.json']);
});

test('doctor accepts explicit paths that look like command flags after --', t => {
  const { base, project } = fixture(t);
  project('--children');
  project('-another');
  const result = spawnSync(process.execPath, [cli, 'doctor', '--json', '--redact', '--', '--children', '-another'], {
    cwd: base, encoding: 'utf8', env: { ...process.env, N27_STORE_DIR: '' },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).projects.map(p => p.status), ['ready', 'ready']);
});

test('Windows short names cannot turn protected folders into a store or a writable backup', {
  skip: process.platform !== 'win32',
}, t => {
  const { base, project } = fixture(t);
  const app = project('long-project-name');
  const backup = project('.n27-migration-private');
  const modules = join(app, 'node_modules'), git = join(app, '.git');
  mkdirSync(modules);
  mkdirSync(git);
  const [short, saved, deps, repo] = shortPaths(app, backup, modules, git);
  if (!short || !relative(app, short)) return t.skip('Windows short names unavailable');
  const store = join(base, 'store');
  const snapshot = () => readdirSync(base, { recursive: true }).sort();
  const before = snapshot();
  for (const path of [short, join(saved, 'new'), join(deps, 'new'), join(repo, 'new')]) {
    assert.throws(() => storeLocation(app, path), /N27_STORE_DIR/);
    const result = doctor([app], { store: path, redact: true });
    assert.equal(result.projects[0].findings[0].code, 'invalid-store');
  }
  assert.throws(() => storeLocation(short, app), /N27_STORE_DIR/);
  const report = doctor([short, app, saved], { store, redact: true });
  assert.equal(report.projects.length, 2);
  assert.equal(report.projects[0].status, 'ready');
  assert.equal(report.projects[1].findings[0].code, 'migration-backup');
  assert.doesNotMatch(JSON.stringify(report), /private|n27-preflight|~[0-9]/i);
  assert.throws(() => checkStandalone(saved, {}), { code: 'N27_MIGRATION_BACKUP' });
  assert.deepEqual(snapshot(), before);

  // An absolute virtual-store path can use the same spelling as the selected
  // project. Check it as text, even when no virtual store exists yet.
  const metadata = join(modules, '.modules.yaml');
  const included = { dependencies: true, devDependencies: true, optionalDependencies: true };
  for (const [chosen, alias] of [[short, app], [app, short]]) {
    const config = { layoutVersion: 5, storeDir: join(store, 'v10'), nodeLinker: 'isolated', included };
    const inspect = virtualStoreDir => {
      writeFileSync(metadata, JSON.stringify({ ...config, virtualStoreDir }));
      const result = doctor([chosen, alias], { store, redact: true });
      assert.equal(result.projects.length, 1);
      return result.projects[0];
    };
    assert.equal(inspect(join(chosen, 'node_modules', '.pnpm')).status, 'ready');
    assert.equal(inspect(join(chosen, 'unexpected')).findings[0].code, 'layout-mismatch');
  }
  assert(!existsSync(store));
  assert(!existsSync(join(modules, '.pnpm')));
});

test('stores cannot enter other dependencies, Git data, backups or linked versioned store subtrees', t => {
  const { base, project } = fixture(t);
  const app = project('app'), peer = project('peer');
  const backup = join(peer, '.n27-migration-fixture');
  const alias = join(base, 'alias');
  const kind = process.platform === 'win32' ? 'junction' : 'dir';
  mkdirSync(backup);
  symlinkSync(backup, alias, kind);
  const versioned = join(base, 'external');
  mkdirSync(versioned);
  symlinkSync(backup, join(versioned, 'v10'), kind);
  const store = join(base, 'normal-store');
  mkdirSync(join(store, 'v10'), { recursive: true });
  assert.equal(storeLocation(app, store).volume, 'same');
  assert.deepEqual(storeLocation(app, join(store, 'v10')), storeLocation(app, store));
  symlinkSync(backup, join(store, 'v10', 'files'), kind);
  const snapshot = () => [readdirSync(app), readdirSync(backup), readdirSync(peer)];
  const before = snapshot();
  for (const path of [join(peer, 'node_modules', 'store'), join(peer, '.git', 'store'), join(backup, 'cache'),
    join(alias, 'cache'), versioned, store, join(app, '.n27-migration.lock'), join(peer, 'NODE_MODULES')]) {
    const result = doctor([app], { store: path, redact: true });
    assert.equal(result.blocked, true);
    assert.equal(result.projects[0].findings[0].code, 'invalid-store');
    assert.throws(() => storeLocation(app, path), /N27_STORE_DIR/);
  }
  const run = spawnSync(process.execPath, [cli, 'install', '--offline'], {
    cwd: app, encoding: 'utf8', env: { ...process.env, N27_STORE_DIR: versioned },
  });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /N27_STORE_DIR/);
  assert.deepEqual(snapshot(), before);
});

test('doctor detects a known layout conflict and treats legacy or undecodable metadata as unverified', t => {
  const { base, project } = fixture(t);
  const root = project('private-app');
  const modules = join(root, 'node_modules');
  const store = join(base, 'private-store');
  const metadata = join(modules, '.modules.yaml');
  mkdirSync(modules);
  function inspect(value) {
    writeFileSync(metadata, typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value));
    const report = doctor([root], { store, redact: true });
    assert.doesNotMatch(JSON.stringify(report), /private|n27-preflight/);
    return report.projects[0];
  }
  const included = { dependencies: true, devDependencies: true, optionalDependencies: true };
  const config = { layoutVersion: 5, storeDir: join(store, 'v10'), virtualStoreDir: '.pnpm', nodeLinker: 'isolated', included };
  assert.equal(inspect(config).status, 'ready');
  assert.equal(inspect('\ufeff' + JSON.stringify(config)).status, 'ready');
  assert.equal(inspect({ ...config, virtualStoreDir: join(modules, '.pnpm') }).status, 'ready');
  assert.equal(inspect({ ...config, storeDir: join(store, 'v3') }).status, 'ready');
  for (const partial of [{ nodeLinker: 'hoisted' }, { virtualStoreDir: '../private-external' },
    { layoutVersion: 4 }, { layoutVersion: 99 }]) {
    const result = inspect({ ...config, ...partial });
    assert.equal(result.status, 'blocked');
    assert.equal(result.findings[0].code, 'layout-mismatch');
  }
  const corrupt = Buffer.from(JSON.stringify({ ...config, extra: '!' }));
  corrupt[corrupt.lastIndexOf('!')] = 0xff;
  for (const raw of ['layoutVersion: 5\n', '{}', 'null', '{', '[]', 'x'.repeat(8 * 1024 * 1024 + 1), corrupt,
    { ...config, layoutVersion: undefined }, { ...config, layoutVersion: '5' }, { ...config, layoutVersion: 5.1 },
    { ...config, storeDir: store + '\0x' }, { ...config, virtualStoreDir: '.pnpm\0' },
    { ...config, included: {} }, { ...config, included: { ...included, devDependencies: 'false' } },
    { ...config, included: { ...included, dependencies: false } }]) {
    const result = inspect(raw);
    assert.equal(result.status, 'blocked');
    assert.equal(result.findings[0].code, 'layout-unverified');
  }
  assert(!existsSync(store));
});

test('production checks disclose only selection booleans and block implicit migrations or pruning', t => {
  const { base, project } = fixture(t);
  const npm = project('private-npm');
  writeFileSync(join(npm, 'package-lock.json'), '{}');
  const fresh = project('private-runtime');
  const full = project('private-dev');
  const prod = project('private-prod');
  const store = join(base, 'private-storage');
  for (const folder of [fresh, full, prod]) writeFileSync(join(folder, 'pnpm-lock.yaml'), 'lockfileVersion: 9.0');
  for (const dir of [full, prod]) {
    mkdirSync(join(dir, 'node_modules'));
    writeFileSync(join(dir, 'node_modules', '.modules.yaml'), JSON.stringify({
      layoutVersion: 5, storeDir: join(store, 'v10'), nodeLinker: 'isolated', virtualStoreDir: '.pnpm',
      included: { dependencies: true, devDependencies: dir === full, optionalDependencies: true, private: 'hidden' },
    }));
  }
  const before = readdirSync(base, { recursive: true }).sort();
  const result = doctor([npm, fresh, full, prod], { production: true, store, redact: true });
  assert.equal(result.production, true);
  assert.equal(result.blocked, true);
  assert.deepEqual(result.projects.map(p => p.status), ['blocked', 'ready', 'blocked', 'ready']);
  assert.deepEqual(result.projects.flatMap(p => p.findings.map(f => f.code)), ['production-lock', 'production-layout']);
  assert(result.projects.every(p => !p.migration));
  assert.doesNotMatch(JSON.stringify(result), /private|hidden|n27-preflight/);
  assert.deepEqual(result.projects[3].included, { dependencies: true, devDependencies: false, optionalDependencies: true });
  assert.equal(result.projects[2].included.devDependencies, true);
  assert(!('omitOptional' in result));
  const optional = doctor([npm, fresh, full, prod], { omitOptional: true, store, redact: true });
  assert.equal(optional.omitOptional, true);
  assert(!('production' in optional));
  assert.deepEqual(optional.projects.flatMap(p => p.findings.map(f => f.code)), [
    'optional-lock', 'optional-layout', 'optional-layout',
  ]);
  assert(optional.projects.every(p => !p.migration));
  assert.doesNotMatch(JSON.stringify(optional), /private|hidden|n27-preflight/);
  assert.deepEqual(readdirSync(base, { recursive: true }).sort(), before);
});

test('N27 keeps migration backups read-only even if selected as the project', t => {
  const { base, project } = fixture(t);
  const root = project('.n27-migration-abc123', { name: 'private-original' });
  const store = join(base, 'store');
  const manifest = join(root, 'package.json');
  const before = readFileSync(manifest);
  const report = doctor([root], { store, redact: true });
  assert.equal(report.blocked, true);
  assert.equal(report.projects[0].findings[0].code, 'migration-backup');
  const nested = join(root, 'nested');
  mkdirSync(nested);
  writeFileSync(join(nested, 'package.json'), '{}');
  for (const cwd of [root, nested]) {
    const result = spawnSync(process.execPath, [cli, 'install', '--offline'], {
      cwd, encoding: 'utf8', env: { ...process.env, N27_STORE_DIR: store },
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /migration backup/);
  }
  assert(!existsSync(store));
  assert.deepEqual(readFileSync(manifest), before);
  assert.deepEqual(readdirSync(root).sort(), ['nested', 'package.json']);
  assert.deepEqual(readdirSync(nested), ['package.json']);
});
