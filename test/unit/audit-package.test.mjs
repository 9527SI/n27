import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { link, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { audit } from 'n27';

const cli = fileURLToPath(new URL('../../bin/n27.mjs', import.meta.url));

async function fixture(t) {
  const tmp = await realpath(tmpdir());
  const root = await mkdtemp(join(tmp, 'n27-package-scan-'));
  t.after(async () => {
    assert.match(relative(tmp, await realpath(root)), /^n27-package-scan-[a-z0-9]+$/i);
    await rm(root, { recursive: true, force: true, maxRetries: 3 });
  });
  const projects = ['web', 'api'].map(name => join(root, name));
  const [a, b] = projects.map(dir => join(dir, 'node_modules'));
  const npm = join(a, 'typescript');
  const pnpm = join(b, '.pnpm', 'typescript@5.9.3', 'node_modules', 'typescript');
  const nested = join(a, 'outer', 'node_modules', 'typescript');
  const other = join(npm, 'node_modules', 'other');
  const scoped = join(b, '.pnpm', '@private+pkg@1', 'node_modules', '@private', 'pkg');
  for (const dir of [npm, pnpm, nested, other, scoped]) await mkdir(dir, { recursive: true });
  await writeFile(join(npm, 'index.js'), 'typescript');
  await link(join(npm, 'index.js'), join(pnpm, 'index.js'));
  await writeFile(join(nested, 'index.js'), 'typescript');
  await writeFile(join(other, 'index.js'), 'typescript');
  await writeFile(join(scoped, 'index.js'), 'only');
  await writeFile(join(scoped, 'copy.js'), 'only');
  await symlink(pnpm, join(b, 'typescript'), process.platform === 'win32' ? 'junction' : 'dir');
  return projects;
}

test('package audit counts npm, nested and virtual folders without counting links or child dependencies', async t => {
  const projects = await fixture(t);
  const result = await audit(projects, { package: 'typescript', top: 2 });
  assert.equal(result.matchedFolders, 3);
  assert.deepEqual(result.projects.map(p => p.matchedFolders), [2, 1]);
  assert.deepEqual(result.projects.map(p => p.files), [2, 1]);
  assert.equal(result.logicalBytes, '30');
  assert.equal(result.uniqueFileBytes, '20');
  assert.equal(result.hardlinkReuseBytes, '10');
  assert.equal(result.sameVolumeDuplicateBytes, '10');
  assert.equal(result.topDuplicates.length, 1);
  const empty = await audit(projects, { package: 'missing', linksOnly: true });
  assert.equal(empty.matchedFolders, 0);
  assert.equal(empty.logicalBytes, '0');
  assert.equal(empty.sameVolumeDuplicateBytes, null);
  const all = await audit(projects);
  assert(!('matchedFolders' in all));
  assert.equal(all.logicalBytes, '48');
});

test('package audit respects scoped names, CLI budgets and redaction', async t => {
  const projects = await fixture(t);
  const run = spawnSync(process.execPath, [cli, 'audit', '--package', '@private/pkg', '--redact',
    '--top', '1', '--max-duplicate-bytes', '3', '--json', ...projects], { encoding: 'utf8' });
  assert.equal(run.status, 2, run.stdout + run.stderr);
  assert.doesNotMatch(run.stdout + run.stderr, /private|n27-package-scan/);
  const result = JSON.parse(run.stdout);
  assert.equal(result.matchedFolders, 1);
  assert.equal(result.sameVolumeDuplicateBytes, '4');
  assert.equal(result.logicalBytes, '8');
  assert.deepEqual(result.projects.map(p => p.files), [0, 2]);
  for (const name of ['', '.', '../web', 'a/b', '@org/', '@org/package@2', '*.js', '--redact', 'a\\b', 7, null]) {
    await assert.rejects(audit(projects, { package: name }), /package name/);
  }
});
