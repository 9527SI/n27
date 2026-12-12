import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { linkSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import syncFs from 'node:fs';
import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { audit } from '../../src/audit/index.mjs';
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

test('post-install measurements reject nested volumes and directory aliases before entering them', async t => {
  const { root, store, modules } = fixture(t);
  for (const name of ['files', 'index']) mkdirSync(join(store, 'v10', name), { recursive: true });
  const nested = join(modules, 'private-folder');
  const file = join(modules, 'private-file');
  mkdirSync(nested, { recursive: true });
  writeFileSync(file, 'same');
  writeFileSync(join(nested, 'other'), 'same');
  const seen = [], opened = [];
  const warnings = [];
  const { lstat, opendir, open } = fs;
  const directory = await lstat(modules, { bigint: true });
  let problem;
  t.mock.method(fs, 'lstat', async (path, options) => {
    const stat = await lstat(path, options);
    if (path === nested && problem === 'mount') stat.dev++;
    if (path === file && problem === 'file') stat.dev++;
    if (path === nested && problem === 'alias') stat.ino = directory.ino;
    return stat;
  });
  t.mock.method(fs, 'opendir', async (path, options) => {
    seen.push(path);
    return opendir(path, options);
  });
  t.mock.method(fs, 'open', async (path, ...args) => {
    opened.push(path);
    return open(path, ...args);
  });
  t.mock.method(console, 'error', message => warnings.push(message));
  syncBuiltinESMExports();
  try {
    for (problem of ['mount', 'alias', 'file']) {
      seen.length = 0;
      await assert.rejects(reuseSummary(root, store), /nested volume|Repeated directory/);
      await reportReuse(root, store);
      if (problem !== 'file') assert(!seen.includes(nested));
      assert.deepEqual(opened, []);
    }
    assert.equal(warnings.length, 3);
    assert(warnings.every(message => message.includes('Installation succeeded') && !message.includes('private')));
    assert.equal(readFileSync(file, 'utf8'), 'same');
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
});

test('explicit audits stop at directory aliases across project and store trees', async t => {
  const { root, store, modules } = fixture(t);
  const nested = join(modules, 'folder');
  const storeAlias = join(store, 'v10', 'files', 'data');
  mkdirSync(nested, { recursive: true });
  mkdirSync(storeAlias, { recursive: true });
  mkdirSync(join(store, 'v10', 'index'));
  const { lstat, opendir } = fs;
  const directory = await lstat(modules, { bigint: true });
  let alias;
  const visited = [];
  t.mock.method(fs, 'lstat', async (path, options) => {
    const stat = await lstat(path, options);
    if (path === alias) stat.ino = directory.ino;
    return stat;
  });
  t.mock.method(fs, 'opendir', async (path, options) => {
    visited.push(path);
    return opendir(path, options);
  });
  syncBuiltinESMExports();
  try {
    for (alias of [nested, storeAlias]) {
      for (const options of [{ linksOnly: true }, { compareStore: true }]) {
        visited.length = 0;
        await assert.rejects(audit([root], { includeStore: store, ...options }), /Repeated directory/);
        assert(!visited.includes(alias));
      }
    }
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
});

test('a content-address lookup stops before probing a shard mounted on another device', async t => {
  const { root, store, modules } = fixture(t);
  mkdirSync(modules);
  writeFileSync(join(modules, 'sample'), 'same');
  const address = createHash('sha512').update('same').digest('hex');
  const shard = join(store, 'v10', 'files', address.slice(0, 2));
  mkdirSync(shard, { recursive: true });
  mkdirSync(join(store, 'v10', 'index'));
  const { lstatSync } = syncFs;
  const { lstat } = fs;
  let probes = 0;
  t.mock.method(syncFs, 'lstatSync', (path, options) => {
    const stat = lstatSync(path, options);
    if (path === shard) stat.dev++;
    return stat;
  });
  t.mock.method(fs, 'lstat', async (path, options) => {
    if (path.startsWith(shard)) probes++;
    return lstat(path, options);
  });
  syncBuiltinESMExports();
  try {
    await assert.rejects(reuseSummary(root, store), /Unexpected device/);
    assert.equal(probes, 0);
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
});
