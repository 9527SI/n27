import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { linkSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { reportReuse, reuseSummary } from '../../src/cli/reuse.mjs';
import { createScratch } from '../../src/scratch.mjs';
import { isolatedEnvironment } from '../../src/engine/isolated-environment.mjs';

const cli = fileURLToPath(new URL('../../bin/n27.mjs', import.meta.url));
const kind = process.platform === 'win32' ? 'junction' : 'dir';
function fixture(t) {
  const { path, cleanup } = createScratch('n27-reuse-test-');
  t.after(cleanup);
  const root = join(path, 'private workspace');
  const store = join(path, 'private store');
  const modules = join(root, 'node_modules');
  mkdirSync(root);
  writeFileSync(join(root, 'package.json'), '{"name":"private-project","private":true}');
  return { path, root, store, modules };
}

test('post-install reuse splits file IDs into linked, matching and remaining lengths exactly once', async t => {
  const { root, store, modules } = fixture(t);
  assert.match(await reuseSummary(root, store), /No installed node_modules/);
  mkdirSync(modules);
  const version = join(store, 'v10');
  mkdirSync(join(version, 'index'), { recursive: true });
  function address(plain, actual) {
    const hash = createHash('sha512').update(plain).digest('hex');
    const shard = join(version, 'files', hash.slice(0, 2));
    mkdirSync(shard, { recursive: true });
    const file = join(shard, hash.slice(2));
    writeFileSync(file, actual, { flag: 'wx' });
    return file;
  }
  const linked = address('same', 'same');
  for (const name of ['a', 'b']) linkSync(linked, join(modules, name));
  writeFileSync(join(modules, 'private copy'), 'same');
  writeFileSync(join(modules, 'private data'), 'other');
  address('other', 'wrong');
  const summary = await reuseSummary(root, store);
  assert.equal(await reuseSummary(root, version), summary);
  assert.match(summary, /13 B by file ID/);
  assert.match(summary, /Linked to the store: 4 B/);
  assert.match(summary, /Separate files matching the store: 4 B/);
  assert.match(summary, /No verified store match: 5 B/);
  assert.doesNotMatch(summary, /private|same|wrong|other|n27-reuse-test|[a-f0-9]{40}/);
  assert.equal(readFileSync(linked, 'utf8'), 'same');
});

test('a failed measurement never follows redirected dependencies or discloses the location', async t => {
  const { root, store, modules } = fixture(t);
  mkdirSync(store);
  writeFileSync(join(store, 'private-file'), 'unchanged');
  symlinkSync(store, modules, kind);
  const warnings = [];
  t.mock.method(console, 'error', message => warnings.push(message));
  await reportReuse(root, store);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /Installation succeeded/);
  assert.doesNotMatch(warnings[0], /private|n27-reuse-test/);
  assert.equal(readFileSync(join(store, 'private-file'), 'utf8'), 'unchanged');
});

test('reject repeated or misplaced reuse flags before preparing an install', t => {
  const { path, root } = fixture(t);
  const env = isolatedEnvironment(path);
  const before = readFileSync(join(root, 'package.json'));
  for (const args of [
    ['install', '--report-reuse', '--report-reuse'], ['add', 'local', '--report-reuse', '--report-reuse'],
    ['install', '--import-method', '--report-reuse'], ['add', '--report-reuse'], ['import', '--report-reuse'],
    ['install', '--report-reuse=true'], ['install', '--report-reuse', '--frozen-lockfile'],
  ]) {
    const r = spawnSync(process.execPath, [cli, ...args], { cwd: root, env, encoding: 'utf8', timeout: 10000 });
    if (r.error) throw r.error;
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.doesNotMatch(r.stdout + r.stderr, /N27 reuse|private|n27-reuse-test/);
    assert.deepEqual(readdirSync(root), ['package.json']);
    assert.deepEqual(readFileSync(join(root, 'package.json')), before);
  }
});
