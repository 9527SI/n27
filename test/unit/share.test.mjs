import assert from 'node:assert/strict';
import test from 'node:test';
import fs, { existsSync, linkSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { syncBuiltinESMExports } from 'node:module';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createScratch } from '../../src/scratch.mjs';
import { parseShare, share } from '../../src/cli/share.mjs';
import { parseOptimize, runOptimize } from '../../src/cli/optimize.mjs';
import { prepare } from '../../src/share/optimize.mjs';
import { PassThrough } from 'node:stream';
import { packageName } from '../../src/share/projects.mjs';
import { metadata } from '../../src/share/metadata.mjs';
import { audit, scan } from '../../src/index.mjs';

const cli = fileURLToPath(new URL('../../bin/n27.mjs', import.meta.url));
const id = file => statSync(file, { bigint: true }).ino;
const run = (...args) => share(parseShare(args));
const preview = (...args) => prepare(parseOptimize(args));
const supported = process.platform === 'win32' || ['/usr/bin/python3', '/usr/local/bin/python3'].some(p => existsSync(p));
const options = { skip: !supported && 'System Python is required on POSIX for metadata checks' };

function fixture(t, count = 2) {
  const { path, cleanup } = createScratch('n27-share-');
  t.after(cleanup);
  const roots = [], files = [], folders = [];
  const pkg = { name: '@vendor/private-lib', version: '1.0.0', bin: { tool: 'tool.js' } };
  const key = 'node_modules/' + pkg.name;
  const entry = { version: pkg.version, integrity: 'sha512-' + Buffer.alloc(64, 7).toString('base64'),
    resolved: 'https://registry.npmjs.org/@vendor/private-lib/-/private-lib-1.0.0.tgz' };
  const lock = JSON.stringify({ lockfileVersion: 3, packages: { [key]: entry } });
  const data = '/* ' + 'read only '.repeat(600) + '*/ module.exports = 42;\n';
  for (let i = 0; i < count; i++) {
    const root = join(path, 'private app ' + i), folder = join(root, key);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'app-' + i, dependencies: { [pkg.name]: pkg.version } }));
    writeFileSync(join(folder, 'package.json'), JSON.stringify(pkg));
    writeFileSync(join(root, 'package-lock.json'), lock);
    writeFileSync(join(root, 'node_modules', '.package-lock.json'), lock);
    const file = join(folder, 'index.js');
    writeFileSync(file, data);
    roots.push(root); files.push(file); folders.push(folder);
  }
  return { path, roots, files, folders, data, lock, backup: join(path, 'recovery') };
}

test('an extra data stream disqualifies a Windows file even with an owner opt-in',
  { skip: process.platform !== 'win32' }, t => {
    const { files, roots } = fixture(t);
    writeFileSync(files[1] + ':n27-test', 'local metadata');
    const [plain, streamed] = metadata(files, true);
    assert(plain);
    assert.equal(streamed, null);
    assert.equal(run(...roots).files, 0);
    assert.equal(readFileSync(files[1] + ':n27-test', 'utf8'), 'local metadata');
  });

test('macOS refuses files with extended attributes or a custom ACL',
  { skip: process.platform !== 'darwin' }, t => {
    const { files } = fixture(t, 3);
    assert.equal(spawnSync('/usr/bin/xattr', ['-w', 'org.n27.test', 'yes', files[1]]).status, 0);
    assert.equal(spawnSync('/bin/chmod', ['+a', 'everyone deny execute', files[2]]).status, 0);
    assert.deepEqual(metadata(files), ['plain', null, null]);
  });

test('requires explicit projects, backup and apply, and validates nested package keys', () => {
  for (const args of [[], ['one'], ['--apply', 'a', 'b'], ['--backup', 'x', 'a', 'b'],
    ['--min-bytes', '0', 'a', 'b'], ['--min-bytes', '-2', 'a', 'b'], ['--json', '--json', 'a', 'b'],
    ['--package', '../bad', 'a', 'b'], ['--undo', 'x', '--backup', 'y', 'a', 'b']]) {
    assert.throws(() => parseShare(args));
  }
  assert.equal(packageName('node_modules/a/node_modules/@scope/b'), '@scope/b');
  for (const key of ['node_modules/x/../../out', '../node_modules/a', 'node_modules/@scope/a/../b',
    'node_modules/../node_modules/a', 'node_modules/C:\\out', 'node_modules/a./node_modules/b']) {
    assert.equal(packageName(key), undefined);
  }
});

test('preview is anonymous and read-only, apply and undo preserve bytes, versions and dependency roots', options, async t => {
  const { roots, folders, files, data, lock, backup, path } = fixture(t, 3);
  for (const folder of folders) {
    for (const name of ['tool.js', 'addon.node', 'small.js', 'package-lock.json']) {
      writeFileSync(join(folder, name), name === 'small.js' ? 'small' : data);
    }
  }
  const original = files.map(id);
  const before = await scan(path, { mode: 'measure', allocation: true });
  const result = spawnSync(process.execPath, [cli, 'share', '--json', ...roots], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stdout, /private|vendor|index\.js/);
  const preview = JSON.parse(result.stdout);
  assert.equal(preview.preview, true);
  assert.equal(preview.files, 2);
  assert.equal(preview.bytes, String(data.length * 2));
  assert.deepEqual(files.map(id), original);
  assert(!existsSync(backup));
  const action = run('--apply', '--backup', backup, ...roots);
  assert.equal(action.completed, 2);
  assert.equal(new Set(files.map(id)).size, 1);
  assert.equal(run(...roots).files, 0);
  assert.equal(run('--undo', backup, ...roots).files, 2);
  assert.equal(statSync(files[0]).nlink, 3);
  assert.throws(() => run('--undo', backup, ...roots.toReversed()), /same ordered/);
  const after = await audit(roots, { allocation: true, linksOnly: true });
  assert.equal(BigInt(before.totals.allocation.bytes) - BigInt(after.allocation.bytes), BigInt(preview.allocatedBytes));
  assert.equal(before.totals.allocation.uniqueFiles - after.allocation.uniqueFiles, 2);
  assert.equal(after.logicalBytes, before.totals.logicalBytes);
  for (const name of ['tool.js', 'addon.node', 'small.js', 'package-lock.json']) {
    assert.equal(new Set(folders.map(dir => id(join(dir, name)))).size, 3);
  }
  assert.equal(run('--undo', backup, '--apply', ...roots).completed, 2);
  assert.equal(new Set(files.map(id)).size, 3);
  assert.equal(run('--undo', backup, '--apply', ...roots).completed, 0);
  for (const [i, file] of files.entries()) {
    assert.equal(readFileSync(file, 'utf8'), data);
    assert.equal(readFileSync(join(roots[i], 'package-lock.json'), 'utf8'), lock);
    assert(!existsSync(join(roots[i], '.n27-migration.lock')));
  }
});

test('never shares code across different contents, package versions, lifecycle scripts or existing outside links', t => {
  const { path, roots, files, folders, data, lock } = fixture(t);
  writeFileSync(files[1], data.replace('42', '43'));
  assert.equal(run(...roots).files, 0);
  writeFileSync(files[1], data);
  writeFileSync(join(roots[1], 'package-lock.json'), lock.replace('1.0.0', '2.0.0'));
  assert.equal(run(...roots).files, 0);
  writeFileSync(join(roots[1], 'package-lock.json'), lock);
  const manifest = join(folders[1], 'package.json');
  const pkg = readFileSync(manifest, 'utf8');
  writeFileSync(manifest, JSON.stringify({ ...JSON.parse(pkg), scripts: { postinstall: 'do not run' } }));
  assert.equal(run(...roots).files, 0);
  writeFileSync(manifest, pkg);
  linkSync(files[0], join(path, 'outside'));
  assert.equal(run(...roots).files, 0);
  writeFileSync(join(roots[0], 'yarn.lock'), 'mixed');
  assert.throws(() => run(...roots), /conflicting/);
});

test('damaged recovery and changed shared files cannot be silently restored', options, t => {
  const { roots, files, backup } = fixture(t);
  run('--apply', '--backup', backup, ...roots);
  writeFileSync(files[1], 'changed '.repeat(800));
  const undo = run('--undo', backup, '--apply', ...roots);
  assert.equal(undo.completed, 0);
  assert(undo.stats.drift);
  assert.equal(id(files[0]), id(files[1]));
  writeFileSync(join(backup, 'contents.deflate'), 'damaged');
  assert.throws(() => run('--undo', backup, '--apply', ...roots));
  assert.equal(readFileSync(files[0], 'utf8'), 'changed '.repeat(800));
});

test('partial batches remain reversible and stale temporary names are not left on failed rename', options, t => {
  const { roots, files, folders, backup } = fixture(t, 3);
  const rename = fs.renameSync;
  let n = 0;
  t.mock.method(fs, 'renameSync', (...args) => {
    if (++n === 2) throw Object.assign(new Error('busy'), { code: 'EBUSY' });
    return rename(...args);
  });
  syncBuiltinESMExports();
  try { assert.throws(() => run('--apply', '--backup', backup, ...roots), /1 verified changes.*EBUSY/); }
  finally { t.mock.restoreAll(); syncBuiltinESMExports(); }
  assert.equal(new Set(files.map(id)).size, 2);
  for (const dir of folders) assert(!readdirSync(dir).some(name => name.endsWith('.tmp')));
  assert.equal(run('--undo', backup, '--apply', ...roots).completed, 1);
  assert.equal(new Set(files.map(id)).size, 3);
});

test('refuses existing or overlapping backup paths and tampered input files', options, t => {
  const { roots, backup, files } = fixture(t);
  mkdirSync(backup);
  const original = files.map(id);
  assert.throws(() => run('--apply', '--backup', backup, ...roots), /must be new/);
  assert.throws(() => run('--apply', '--backup', join(roots[0], 'recovery'), ...roots), /outside all/);
  assert.throws(() => run(roots[0], roots[0]), /distinct/);
  assert.deepEqual(files.map(id), original);
  fs.unlinkSync(join(roots[1], 'package-lock.json'));
  assert.throws(() => run(...roots), /standalone npm/);
});

test('undo ignores unrelated external links and refuses timestamp drift even with identical bytes', options, t => {
  const { path, roots, folders, files, backup, data } = fixture(t);
  const other = join(folders[0], 'other.js');
  writeFileSync(other, data);
  linkSync(other, join(folders[1], 'other.js'));
  linkSync(other, join(path, 'not-in-selection'));
  assert.equal(run('--apply', '--backup', backup, ...roots).completed, 1);
  const preview = run('--undo', backup, ...roots);
  assert.equal(preview.stats.drift, 0);
  assert.equal(preview.files, 1);
  fs.utimesSync(files[0], 1000000000, 1000000000);
  const result = run('--undo', backup, '--apply', ...roots);
  assert.equal(result.stats.drift, 1);
  assert.equal(result.completed, 0);
  assert.equal(id(files[0]), id(files[1]));
});

test('does not discard alternate streams or extended attributes', options, t => {
  const { roots, files, backup } = fixture(t);
  const original = files.map(id);
  if (process.platform === 'win32') {
    writeFileSync(files[0] + ':n27-test', 'keep');
  } else {
    const python = ['/usr/bin/python3', '/usr/local/bin/python3'].find(p => existsSync(p));
    const result = spawnSync(python, ['-I', '-S', '-c',
      'import os, sys; os.setxattr(sys.argv[1], "user.n27.test", b"keep")', files[0]]);
    if (result.status !== 0) return t.skip('No extended attribute support on this scratch volume');
  }
  const report = run('--apply', '--backup', backup, ...roots);
  assert.equal(report.completed, 0);
  assert(report.stats.permissions > 0);
  assert.deepEqual(files.map(id), original);
  assert(!existsSync(backup));
  if (process.platform === 'win32') assert.equal(readFileSync(files[0] + ':n27-test', 'utf8'), 'keep');
});

test('rejects dirty Git projects and tracked files inside ignored dependency trees', t => {
  const { roots, files } = fixture(t);
  const git = (...args) => spawnSync('git', ['-C', roots[0], ...args], { encoding: 'utf8', windowsHide: true,
    env: { ...process.env, GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } });
  if (git('--version').error?.code === 'ENOENT') return t.skip('Git unavailable');
  assert.equal(git('init', '--quiet', '--template=').status, 0);
  assert.throws(() => run(...roots), /clean projects/);
  mkdirSync(join(roots[0], '.git', 'info'), { recursive: true });
  writeFileSync(join(roots[0], '.git', 'info', 'exclude'), '/*\n');
  assert.equal(git('add', '--force', '--', files[0]).status, 0);
  assert.throws(() => run(...roots), /clean projects/);
});

test('optimize requires explicit confirmation outside a terminal and rejects ambiguous options', () => {
  for (const args of [[], ['a', 'b'], ['a', '--apply'], ['a', '--confirm', 'a'.repeat(64)],
    ['a', '--backup', 'data', '--undo', 'b'], ['a', '--undo', 'b', '--cross-version'],
    ['a', '--min-bytes', '0'], ['a', '--yes'], ['a', '--preview', '--preview']]) {
    assert.throws(() => parseOptimize(args));
  }
});

test('folder discovery, exclusions, plan ID and independent undo preserve project files', options, async t => {
  const { roots, path, backup, files, data, lock } = fixture(t, 3);
  const args = [path, '--exclude', 'private app 2', '--backup', backup];
  const result = await preview(...args);
  const report = result.summary;
  assert.equal(report.installed, 2);
  assert.equal(report.files, 1);
  assert(!existsSync(backup));
  assert.doesNotMatch(JSON.stringify(report), /private|vendor|index\.js/);
  assert.equal(report.planId, (await preview(...args)).summary.planId);
  assert.throws(() => result.execute('wrong'), /confirmation/);
  const prior = files.map(id);
  const done = result.execute(report.planId);
  assert.equal(done.completed, 1);
  assert.equal(done.allocationReduction, report.allocatedBytes);
  assert.equal(done.recoveryBytes, report.estimatedRecoveryBytes);
  assert.equal(id(files[2]), prior[2]);
  assert.equal(id(files[0]), id(files[1]));
  assert.throws(() => result.execute(report.planId));
  // Undo finds the saved subset even if another project is now present.
  const undo = await preview(path, '--undo', backup);
  assert.equal(undo.execute(undo.summary.planId).completed, 1);
  assert.equal(new Set(files.map(id)).size, 3);
  for (const [i, root] of roots.entries()) {
    assert.equal(readFileSync(files[i], 'utf8'), data);
    assert.equal(readFileSync(join(root, 'package-lock.json'), 'utf8'), lock);
    assert.deepEqual(readdirSync(root).sort(), ['node_modules', 'package-lock.json', 'package.json']);
  }
});

test('cross-version comparison requires matching package paths and excludes native code across versions', options, async t => {
  const { roots, path, folders, data, lock } = fixture(t);
  for (const folder of folders) writeFileSync(join(folder, 'addon.node'), data);
  for (const name of ['package-lock.json', 'node_modules/.package-lock.json']) {
    writeFileSync(join(roots[1], name), lock.replace('1.0.0', '2.0.0'));
  }
  writeFileSync(join(folders[1], 'package.json'), JSON.stringify({ name: '@vendor/private-lib', version: '2.0.0' }));
  assert.equal((await preview(path)).summary.files, 0);
  const { summary } = await preview(path, '--native', '--cross-version');
  assert.equal(summary.files, 1);
  assert.equal(summary.stats.crossVersion, 1);
  assert.equal(summary.stats.native, 0);
});

test('optimize keeps dirty sources, excludes tracked modules and never follows a changed approval', options, async t => {
  const { roots, path, files, data } = fixture(t);
  const git = (...args) => spawnSync('git', ['-C', roots[0], ...args], { windowsHide: true,
    env: { ...process.env, GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } });
  if (git('--version').error?.code === 'ENOENT') return t.skip('Git unavailable');
  assert.equal(git('init', '--quiet', '--template=').status, 0);
  const source = join(roots[0], 'work.js');
  writeFileSync(source, data);
  writeFileSync(join(roots[0], '.gitignore'), 'node_modules/\n');
  const p = await preview(path);
  assert.equal(p.summary.files, 1);
  assert.equal(git('add', '-f', '--', files[0]).status, 0);
  assert.throws(() => p.execute(p.summary.planId));
  const next = await preview(path);
  assert.equal(next.summary.files, 0);
  assert.equal(next.summary.rejected.git, 1);
  assert.notEqual(id(files[0]), id(files[1]));
  assert.equal(readFileSync(source, 'utf8'), data);
});

test('Yarn Classic needs installed URL evidence and mixed npm metadata must agree', options, async t => {
  const { roots, path, lock } = fixture(t);
  const entry = JSON.parse(lock).packages['node_modules/@vendor/private-lib'];
  const yarn = '# yarn lockfile v1\n\n"@vendor/private-lib@1.0.0":\n  version "1.0.0"\n  resolved "' +
    entry.resolved + '"\n  integrity ' + entry.integrity + '\n';
  const installed = { lockfileEntries: { '@vendor/private-lib@1.0.0': entry.resolved } };
  for (const root of roots) {
    writeFileSync(join(root, 'yarn.lock'), yarn);
    writeFileSync(join(root, 'node_modules/.yarn-integrity'), JSON.stringify(installed));
  }
  fs.unlinkSync(join(roots[0], 'package-lock.json'));
  fs.unlinkSync(join(roots[0], 'node_modules/.package-lock.json'));
  assert.equal((await preview(path)).summary.files, 1);
  writeFileSync(join(roots[1], 'yarn.lock'), yarn.replace(entry.integrity, 'sha512-' + Buffer.alloc(64).toString('base64')));
  assert.equal((await preview(path)).summary.files, 0);
  writeFileSync(join(roots[1], 'yarn.lock'), yarn);
  writeFileSync(join(roots[0], 'node_modules/.yarn-integrity'), '{"lockfileEntries":{}}');
  assert.equal((await preview(path)).summary.files, 0);
});

test('interactive preview waits for an affirmative answer and cancels on Enter', options, async t => {
  const { path, files } = fixture(t);
  const input = new PassThrough(), output = new PassThrough();
  input.isTTY = output.isTTY = true;
  let text = '', answered = false;
  output.on('data', b => {
    text += b;
    if (!answered && text.includes('YES')) {
      answered = true;
      setImmediate(() => input.write('\n'));
    }
  });
  await runOptimize([path], input, output);
  assert(answered);
  assert.notEqual(id(files[0]), id(files[1]));
  assert.equal(readdirSync(path).length, 2);
});

test('a scripted partial scan cannot authorize a broader plan or a new backup target', options, async t => {
  const { path, backup, files } = fixture(t);
  const unavailable = join(path, 'locked');
  mkdirSync(unavailable);
  const open = fs.opendirSync;
  t.mock.method(fs, 'opendirSync', (dir, opts) => {
    if (dir === unavailable) throw Object.assign(new Error('private'), { code: 'EPERM' });
    return open(dir, opts);
  });
  syncBuiltinESMExports();
  let p;
  try {
    p = await preview(path, '--backup', backup);
    assert(p.summary.partial);
    assert.throws(() => p.execute(p.summary.planId), /partial/i);
    const other = await preview(path, '--backup', backup + '-new');
    assert.throws(() => other.execute(p.summary.planId, true), /confirmation/);
    assert(!existsSync(backup));
    assert.notEqual(id(files[0]), id(files[1]));
    assert.equal(p.execute(p.summary.planId, true).completed, 1);
  } finally { t.mock.restoreAll(); syncBuiltinESMExports(); }
});

test('native opt-in restricts package, version and integrity even in cross-version mode', options, async t => {
  const { roots, path, folders, data, lock } = fixture(t);
  const name = '@next/swc-win32-x64-msvc';
  for (const [i, root] of roots.entries()) {
    const target = join(root, 'node_modules', name);
    mkdirSync(target, { recursive: true });
    writeFileSync(join(target, 'package.json'), JSON.stringify({ name, version: '1.0.0' }));
    writeFileSync(join(target, 'engine.node'), data);
    writeFileSync(join(folders[i], 'engine.node'), data);
    for (const part of ['package-lock.json', 'node_modules/.package-lock.json']) {
      writeFileSync(join(root, part), lock.replaceAll('@vendor/private-lib', name));
    }
  }
  assert.equal((await preview(path)).summary.files, 0);
  const enabled = await preview(path, '--native');
  assert.equal(enabled.summary.files, 1);
  assert.equal(enabled.summary.stats.native, 1);
  for (const part of ['package-lock.json', 'node_modules/.package-lock.json']) {
    writeFileSync(join(roots[1], part), lock.replaceAll('@vendor/private-lib', name).replace('1.0.0', '2.0.0'));
  }
  writeFileSync(join(roots[1], 'node_modules', name, 'package.json'), JSON.stringify({ name, version: '2.0.0' }));
  assert.equal((await preview(path, '--native', '--cross-version')).summary.files, 0);
});

test('a writer racing with approval invalidates the file set and never loses edited bytes', options, async t => {
  const { path, files, backup, data } = fixture(t);
  const p = await preview(path, '--backup', backup);
  writeFileSync(files[1], data.replace('42', '73'));
  assert.throws(() => p.execute(p.summary.planId));
  assert.notEqual(id(files[0]), id(files[1]));
  assert.equal(readFileSync(files[1], 'utf8'), data.replace('42', '73'));
  assert.equal(readFileSync(files[0], 'utf8'), data);
});
