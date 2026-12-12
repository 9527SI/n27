import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { childProjects } from '../../src/cli/children.mjs';

const cli = fileURLToPath(new URL('../../bin/n27.mjs', import.meta.url));
const cliRun = (...args) => spawnSync(process.execPath, [cli, ...args], {
  encoding: 'utf8', env: { ...process.env, N27_STORE_DIR: '' },
});

test('shallow discovery only selects visible physical child projects in stable order', t => {
  const tmp = realpathSync(tmpdir());
  const parent = mkdtempSync(join(tmp, 'n27-children-'));
  t.after(() => {
    assert.match(relative(tmp, realpathSync(parent)), /^n27-children-[a-z0-9]+$/i);
    rmSync(parent, { recursive: true, force: true, maxRetries: 4 });
  });
  function project(name, installed = true) {
    const root = join(parent, name);
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, 'package.json'), '{}');
    if (installed) {
      mkdirSync(join(root, 'node_modules'));
      writeFileSync(join(root, 'node_modules', 'private.dat'), 'abc');
    }
    return root;
  }
  const b = project('b');
  const a = project('a');
  const c = project('c', false);
  project('.hidden');
  project('node_modules');
  project('nested/too-deep');
  const linked = project('d', false);
  const kind = process.platform === 'win32' ? 'junction' : 'dir';
  symlinkSync(a, join(parent, 'alias'), kind);
  symlinkSync(join(b, 'node_modules'), join(linked, 'node_modules'), kind);
  assert.deepEqual(childProjects([parent, parent], { installed: true }), [a, b]);
  assert.deepEqual(childProjects([parent]), [a, b, c, linked]);
  assert.throws(() => childProjects([join(parent, 'alias')]), /physical parent/);
  const scan = cliRun('audit', '--children', '--json', '--redact', parent);
  assert.equal(scan.status, 0, scan.stderr);
  assert.doesNotMatch(scan.stdout, /private|n27-children/);
  const audit = JSON.parse(scan.stdout);
  assert.equal(audit.projects.length, 2);
  assert.equal(audit.sameVolumeDuplicateBytes, '3');
  for (const root of [a, b]) writeFileSync(join(root, 'node_modules', '.modules.yaml'), 'layoutVersion: 5\n');
  const check = cliRun('doctor', '--children', '--redact', '--json', parent);
  assert.equal(check.status, 1);
  const reports = JSON.parse(check.stdout).projects;
  assert.deepEqual(reports.map(p => p.status), ['blocked', 'blocked', 'ready', 'blocked']);
  assert.equal(reports[0].findings[0].code, 'layout-unverified');
});

test('discovery requires an explicit directory and redacts inaccessible parents', () => {
  for (const command of ['audit', 'doctor']) {
    assert.match(cliRun(command, '--children').stderr, /explicit parent/);
    const result = cliRun(command, '--redact', '--children', join(tmpdir(), 'n27-missing-private-' + process.pid));
    assert.equal(result.status, 1);
    assert.doesNotMatch(result.stderr, /private|n27-missing/);
  }
});
