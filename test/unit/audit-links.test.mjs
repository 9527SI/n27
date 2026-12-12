import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { link, mkdir, writeFile } from 'node:fs/promises';
import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { audit } from '@9527si/n27';
import { LinkScope, ProjectSharing } from '../../src/audit/links.mjs';
import { createScratch } from '../../src/scratch.mjs';

const cli = fileURLToPath(new URL('../../bin/n27.mjs', import.meta.url));
const row = (files, bytes) => ({ files, bytes: String(bytes) });

async function fixture(t) {
  const { path: base, cleanup } = createScratch('n27-link-scope-');
  t.after(cleanup);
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

const split = (inside, outside, unknown = 0) => ({
  withinScanBytes: String(inside), alsoOutsideBytes: String(outside), unknownBytes: String(unknown),
});

const sharing = (total, common) => ({
  uniqueFileBytes: String(total), sharedBytes: String(common), onlyHereBytes: String(total - common),
});

test('project sharing counts each ID only once across projects and once in each project', async t => {
  const [a, b] = await fixture(t);
  const c = join(a, '..', 'third'), d = join(a, '..', 'empty');
  const dir = root => join(root, 'node_modules', 'private-pkg');
  for (const root of [c, d]) await mkdir(dir(root), { recursive: true });
  await link(join(dir(a), 'a'), join(dir(c), 'first'));
  await link(join(dir(a), 'a'), join(dir(c), 'second'));
  await link(join(dir(a), 'empty'), join(dir(c), 'zero'));
  await link(join(dir(b), 'copy'), join(dir(c), 'last'));
  const ids = new Map([[a, [0, 1, 2]], [b, [0, 3]], [c, [0, 2, 3]], [d, []]]);
  const sizes = [5, 3, 0, 5];
  const sum = keys => keys.reduce((n, k) => n + sizes[k], 0);
  for (let mask = 1; mask < 16; mask++) {
    const selected = [a, b, c, d].filter((_, i) => mask & (1 << i));
    const all = selected.flatMap(p => ids.get(p));
    const common = [...new Set(all.filter((k, i) => all.indexOf(k) < i))];
    for (const linksOnly of [true, false]) {
      const roots = linksOnly ? selected : [...selected].reverse();
      const options = linksOnly ? { linksOnly, package: 'private-pkg' } :
        { top: 3, topPackages: 3, largestPackages: 3, linkScope: true };
      const report = await audit([...roots, roots[0]], { ...options, projectSharing: true, redact: true });
      assert.deepEqual(report.sharedAcrossProjects, row(common.length, sum(common)));
      assert.deepEqual(report.projects.map(p => p.sharing), roots.map(root => {
        const keys = ids.get(root);
        const expected = sharing(sum(keys), sum(keys.filter(k => common.includes(k))));
        if (options.linkScope) {
          const within = root === a ? 3 : 0;
          expected.onlyHereLinks = split(within, Number(expected.onlyHereBytes) - within);
        }
        return expected;
      }));
      assert.equal(String(report.projects.reduce((n, p) => n + BigInt(p.sharing.onlyHereBytes),
        BigInt(report.sharedAcrossProjects.bytes))), report.uniqueFileBytes);
      assert.doesNotMatch(JSON.stringify(report), /private-pkg|n27-link-scope-/);
    }
  }
  const normal = await audit([a, b], { linksOnly: true });
  assert(!('sharedAcrossProjects' in normal) && !('sharing' in normal.projects[0]));
  for (const projectSharing of [1, 'false', null]) await assert.rejects(audit([a], { projectSharing }), TypeError);
});

test('project sharing preserves large counters and treats unknown identities as separate files', () => {
  const tracker = new ProjectSharing(3);
  const big = 9007199254740993n;
  const entry = { size: big };
  tracker.first(0, { size: big }, entry);
  tracker.first(1, { size: big }, null);
  tracker.again(1, entry);
  tracker.again(1, entry);
  tracker.again(2, entry);
  assert.deepEqual(tracker.total(), row(1, big));
  assert.deepEqual(tracker.row(0), sharing(big, big));
  assert.deepEqual(tracker.row(1), sharing(big * 2n, big));
  assert.deepEqual(tracker.row(2), sharing(big, big));
});

test('only-here bytes distinguish local aliases, external links, filtered folders and shared projects', async t => {
  const [a, b] = await fixture(t);
  const local = join(a, 'node_modules', 'private-pkg', 'unshared');
  await link(local, local + '-alias');
  const other = join(a, 'node_modules', 'other', 'external-to-filter');
  await link(local, other);
  const outside = join(b, 'node_modules', 'private-pkg', 'copy');
  await link(outside, outside + '-alias');
  for (const linksOnly of [true, false]) {
    for (const pkg of [undefined, 'private-pkg']) {
      const options = { projectSharing: true, linkScope: true, linksOnly, package: pkg, redact: true };
      for (const roots of [[a, b], [b, a]]) {
        const r = await audit(roots, options);
        assert.equal(r.sharedAcrossProjects.bytes, '5');
        for (const [i, { sharing: s }] of r.projects.entries()) {
          const expected = roots[i] === b ? split(0, 5) : pkg ? split(0, 3) : split(3, 0);
          assert.deepEqual(s.onlyHereLinks, expected);
          assert.equal(BigInt(s.onlyHereBytes),
            Object.values(s.onlyHereLinks).reduce((sum, value) => sum + BigInt(value), 0n));
        }
      }
      const alone = await audit([a], options);
      assert.deepEqual(alone.projects[0].sharing.onlyHereLinks, pkg ? split(0, 8) : split(3, 5));
    }
  }
  const plain = await audit([b], { projectSharing: true });
  assert(!('onlyHereLinks' in plain.projects[0].sharing));
});

test('the project link breakdown preserves unknown IDs and counts above Number precision', () => {
  const sharing = new ProjectSharing(1, true);
  const size = 9007199254740993n;
  sharing.first(0, { size, ino: 0n, nlink: 1n }, null);
  sharing.first(0, { size, ino: 1n, nlink: 0n }, null);
  sharing.first(0, { size, ino: 2n, nlink: 1n }, null);
  sharing.first(0, { size, ino: 3n, nlink: 2n }, { remaining: 1n });
  assert.deepEqual(sharing.row(0).onlyHereLinks, split(size, size, size * 2n));
});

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
    [cli, 'audit', '--links-only', '--link-scope', '--redact', '--project-sharing', ...args, ...paths],
    { encoding: 'utf8', env: { ...process.env, N27_LANG: 'en' } });
  const over = run('--json', '--max-unique-file-bytes', '12');
  assert.equal(over.status, 2, over.stderr);
  assert.deepEqual(JSON.parse(over.stdout).linkScope.alsoOutside, row(1, 5));
  assert.deepEqual(JSON.parse(over.stdout).sharedAcrossProjects, row(1, 5));
  assert.equal(run('--project-sharing').status, 1);
  const text = run();
  assert.match(text.stdout, /Shared across selected projects.*5 B/);
  assert.match(text.stdout, /project-1 .*8 B.*5 B.*3 B/);
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /outside the scan.*5 B/);
  assert.equal(run('--link-scope').status, 1);
  const html = run('--html');
  assert.equal(html.status, 0, html.stderr);
  assert.match(html.stdout, /id="link-scope"/);
  assert.match(html.stdout, /id="project-sharing"/);
  assert.match(html.stdout, /id="links-by-project"/);
  assert.match(text.stdout, /all links here: 3 B +linked outside: 0 B/);
  assert.match(text.stdout, /all links here: 0 B +linked outside: 5 B/);
  for (const result of [over, text, html]) {
    assert.doesNotMatch(result.stdout + result.stderr, /private-pkg|n27-link-scope-|node_modules[/\\]/);
  }
  const empty = await audit(paths, { linkScope: true, package: 'absent' });
  assert.deepEqual(empty.linkScope, { withinScan: row(0, 0), alsoOutside: row(0, 0), unknown: row(0, 0) });
});

test('every audit mode rejects inconsistent observations of one hard-linked file ID', async t => {
  const paths = await fixture(t);
  const alias = join(paths[1], 'node_modules', 'private-pkg', 'c');
  // Simulate a concurrent edit between project walks. Changing a stat
  // result keeps the test independent of filesystem timestamp resolution.
  const { lstat } = fs;
  let field;
  t.mock.method(fs, 'lstat', async (path, options) => {
    const stat = await lstat(path, options);
    if (path === alias) stat[field]++;
    return stat;
  });
  syncBuiltinESMExports();
  try {
    for (field of ['size', 'nlink', 'mtimeNs', 'ctimeNs']) {
      for (const options of [{}, { linksOnly: true }, { top: 1 }, { linkScope: true },
        { topPackages: 1 }, { largestPackages: 1 }, { projectSharing: true }]) {
        await assert.rejects(audit(paths, options), /Hard links changed/, field + ' ' + JSON.stringify(options));
      }
      await assert.rejects(audit(paths, { redact: true }), /^Error: Audit failed\./);
    }
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
  const restored = await audit(paths);
  assert.equal(restored.hardlinkReuseBytes, '15');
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
    "const report = await audit(['.'], { linksOnly: true, linkScope: true, projectSharing: true, redact: true })",
    "if (report.sharedAcrossProjects.files) throw Error('Unexpected sharing')",
    "if (report.projects[0].sharing.onlyHereLinks.alsoOutsideBytes !== '10') throw Error('Missing external links')",
    'console.log(JSON.stringify(report.linkScope))',
  ].join(';');
  const result = spawnSync(process.execPath, [
    flag, '--allow-fs-read=' + source, '--allow-fs-read=' + second,
    '--input-type=module', '-e', code, join(first, 'node_modules', 'private-pkg', 'a'),
  ], { cwd: second, encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).alsoOutside, row(2, 10));
});
