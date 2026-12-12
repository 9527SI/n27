import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, link, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { audit } from '../../src/audit/index.mjs';

const cli = fileURLToPath(new URL('../../bin/n27.mjs', import.meta.url));

test('counts hardlinks once; distinguishes a separate duplicate; ignores junctions/symlinks', async t => {
  const base = await mkdtemp(join(tmpdir(), 'n27-test-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  const [a, b] = ['a', 'b'].map(name => join(base, name, 'node_modules'));
  await Promise.all([mkdir(a, {recursive:true}), mkdir(b, {recursive:true}), mkdir(join(base, 'external'))]);
  await writeFile(join(a, 'original'), 'test');
  await link(join(a, 'original'), join(b, 'hard'));
  await writeFile(join(b, 'copy'), 'test');
  await writeFile(join(b, 'different'), 'tEst');
  await writeFile(join(base, 'external', 'file'), 'test');
  await symlink(join(base, 'external'), join(a, 'external'), process.platform === 'win32' ? 'junction' : 'dir');
  const roots = [join(base,'a'), join(base,'b')];
  const expected = await audit([...roots, roots[0]]);
  assert.deepEqual(expected.projects.map(p => p.files), [1,3]);
  assert.equal(expected.logicalBytes, '16');
  assert.equal(expected.uniqueFileBytes, '12');
  assert.equal(expected.hardlinkReuseBytes, '4');
  assert.equal(expected.sameVolumeDuplicateBytes, '4');
  const run = spawnSync(process.execPath, [cli,'audit','--json',...roots], {encoding:'utf8'});
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(JSON.parse(run.stdout), expected);
});
test('does not implicitly migrate an npm project or alter its lockfile', async t => {
  const base = await mkdtemp(join(tmpdir(), 'n27-migrate-'));
  t.after(() => rm(base, { recursive:true, force:true }));
  await writeFile(join(base,'package.json'), '{}');
  await writeFile(join(base,'package-lock.json'), '{}');
  const run = spawnSync(process.execPath, [cli,'install'], {cwd:base, encoding:'utf8'});
  assert.equal(run.status, 1);
  assert.match(run.stderr, /n27 import/);
});
