import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync,
  rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { doctor } from '../../src/cli/doctor.mjs';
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
