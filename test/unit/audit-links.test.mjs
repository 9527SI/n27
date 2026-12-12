import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { link, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { audit } from 'n27';
import { LinkScope } from '../../src/audit/links.mjs';

const cli = fileURLToPath(new URL('../../bin/n27.mjs', import.meta.url));
const row = (files, bytes) => ({ files, bytes: String(bytes) });

async function fixture(t) {
  const tmp = await realpath(tmpdir());
  const base = await mkdtemp(join(tmp, 'n27-link-scope-'));
  t.after(async () => {
    assert.match(relative(tmp, await realpath(base)), /^n27-link-scope-[a-z0-9]+$/i);
    await rm(base, { recursive: true, force: true, maxRetries: 4 });
  });
  const paths = ['first', 'second'].map(name => join(base, name));
  const [a, b] = paths.map(path => join(path, 'node_modules', 'private-pkg'));
  const other = join(paths[0], 'node_modules', 'other');
  for (const path of [a, b, other]) await mkdir(path, { recursive: true });
  // Three names under this package, a fourth under another package.
  const shared = join(a, 'a');
  await writeFile(shared, 'abcde');
  await link(shared, join(a, 'b'));
  await link(shared, join(b, 'c'));
  await link(shared, join(other, 'alias'));
  const elsewhere = join(base, 'outside');
  await writeFile(elsewhere, 'abcde');
  await link(elsewhere, join(b, 'copy'));
  await writeFile(join(a, 'unshared'), 'abc');
  await writeFile(join(a, 'empty'), '');
  return paths;
}

test('link counts separate in-scope aliases, unselected packages and other paths', async t => {
  const paths = await fixture(t);
  const expected = {
    withinScan: row(3, 8), alsoOutside: row(1, 5), unknown: row(0, 0),
  };
  for (const roots of [paths, [...paths].reverse(), [...paths, paths[0]]]) {
    const options = { top: 5, topPackages: 5 };
    const plain = await audit(roots, options);
    assert(!('linkScope' in plain));
    const measured = await audit(roots, { ...options, linkScope: true });
    assert.deepEqual(measured, { ...plain, linkScope: expected });
    assert.equal(measured.logicalBytes, '28');
    assert.equal(measured.uniqueFileBytes, '13');
    assert.equal(measured.hardlinkReuseBytes, '15');
    assert.equal(measured.sameVolumeDuplicateBytes, '5');
    const fast = await audit(roots, { linksOnly: true, linkScope: true, redact: true });
    assert.deepEqual(fast.linkScope, expected);
    assert.equal(fast.sameVolumeDuplicateBytes, null);
    const filtered = await audit(roots, { package: 'private-pkg', linkScope: true, top: 1 });
    assert.deepEqual(filtered.linkScope, {
      withinScan: row(2, 3), alsoOutside: row(2, 10), unknown: row(0, 0),
    });
    assert.equal(filtered.hardlinkReuseBytes, '10');
  }
  const single = await audit([paths[1]], { linkScope: true, linksOnly: true });
  assert.equal(single.hardlinkReuseBytes, '0');
  assert.deepEqual(single.linkScope.alsoOutside, row(2, 10));
  await assert.rejects(audit(paths, { linkScope: 1 }), TypeError);
});

test('link scope does not expose names or change size limits', async t => {
  const paths = await fixture(t);
  const run = (...args) => spawnSync(process.execPath,
    [cli, 'audit', '--links-only', '--link-scope', '--redact', ...args, ...paths],
    { encoding: 'utf8', env: { ...process.env, N27_LANG: 'en' } });
  const over = run('--json', '--max-unique-file-bytes', '12');
  assert.equal(over.status, 2, over.stderr);
  assert.deepEqual(JSON.parse(over.stdout).linkScope.alsoOutside, row(1, 5));
  const text = run();
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /outside the scan.*5 B/);
  assert.equal(run('--link-scope').status, 1);
  const html = run('--html');
  assert.equal(html.status, 0, html.stderr);
  assert.match(html.stdout, /id="link-scope"/);
  for (const result of [over, text, html]) {
    assert.doesNotMatch(result.stdout + result.stderr, /private-pkg|n27-link-scope-|node_modules[/\\]/);
  }
  const empty = await audit(paths, { linkScope: true, package: 'absent' });
  assert.deepEqual(empty.linkScope, { withinScan: row(0, 0), alsoOutside: row(0, 0), unknown: row(0, 0) });
});

test('unknown IDs stay unclassified and inconsistent link counts cannot claim a complete scan', () => {
  const scope = new LinkScope();
  const big = 9007199254740993n;
  scope.first({ ino: 0n, size: big, nlink: 3n }, null);
  scope.first({ ino: 2n, size: 3n, nlink: 0n }, null);
  const stat = { ino: 3n, size: big, nlink: 2n };
  const alias = {};
  const entry = scope.first(stat, alias);
  assert.deepEqual(scope.report().unknown, row(2, big + 3n));
  assert.deepEqual(scope.report().alsoOutside, row(1, big));
  assert.throws(() => scope.again(entry, { ...stat, nlink: 3n }), /changed/);
  assert.throws(() => scope.again(entry, { ...stat, size: 4n }), /changed/);
  assert.equal(scope.again(entry, stat), alias);
  assert.deepEqual(scope.report().withinScan, row(1, big));
  assert.deepEqual(scope.report().alsoOutside, row(0, 0));
  assert.throws(() => scope.again(entry, stat), /changed/);
});

test('a single project can report outside links without read permission for their other names', async t => {
  const [first, second] = await fixture(t);
  const source = fileURLToPath(new URL('../../src', import.meta.url));
  const api = new URL('../../src/index.mjs', import.meta.url).href;
  const flag = process.allowedNodeEnvironmentFlags.has('--permission') ? '--permission' : '--experimental-permission';
  const code = [
    'import { audit } from ' + JSON.stringify(api),
    "if (process.permission.has('fs.read', process.argv[1])) throw Error('Unexpected permission')",
    "const report = await audit(['.'], { linksOnly: true, linkScope: true, redact: true })",
    'console.log(JSON.stringify(report.linkScope))',
  ].join(';');
  const result = spawnSync(process.execPath, [
    flag, '--allow-fs-read=' + source, '--allow-fs-read=' + second,
    '--input-type=module', '-e', code, join(first, 'node_modules', 'private-pkg', 'a'),
  ], { cwd: second, encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).alsoOutside, row(2, 10));
});
