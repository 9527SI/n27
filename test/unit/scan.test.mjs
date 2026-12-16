import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { linkSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import syncFs from 'node:fs';
import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { join, parse, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { scan } from '../../src/index.mjs';
import { text } from '../../src/audit/html-text.mjs';
import { scanHtml } from '../../src/audit/scan-html.mjs';
import { audit } from '../../src/audit/index.mjs';
import { assignExtra } from '../../src/audit/candidates.mjs';
import { parseScanArgs } from '../../src/cli/scan.mjs';
import { scanProjects } from '../../src/scan.mjs';
import { createScratch } from '../../src/scratch.mjs';

const cli = fileURLToPath(new URL('../../bin/n27.mjs', import.meta.url));
const kind = process.platform === 'win32' ? 'junction' : 'dir';

function fixture(t) {
  const { path: root, cleanup } = createScratch('n27-scan-test-');
  t.after(cleanup);
  const parent = join(root, 'private projects');
  const add = (name, installed = true) => {
    const dir = join(parent, name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'package.json'), '{invalid and private', { flag: 'wx' });
    const modules = join(dir, 'node_modules');
    if (installed) mkdirSync(modules);
    return { dir, modules };
  };
  const run = (...args) => {
    const r = spawnSync(process.execPath, [cli, 'scan', ...args], { cwd: root, encoding: 'utf8', timeout: 10000 });
    if (r.error) throw r.error;
    if (!args.includes('--paths')) assert.doesNotMatch(r.stdout + r.stderr, /private|n27-scan-test|package\.json/);
    assert.doesNotMatch(r.stdout + r.stderr, /secret|hook/);
    return r;
  };
  return { root, parent, add, run };
}

test('discovery is bounded, skips hidden and generated trees, and never reads the manifest as code', async t => {
  const { parent, add, run } = fixture(t);
  const a = add('private web');
  writeFileSync(join(a.dir, 'package-lock.json'), '{}');
  writeFileSync(join(a.dir, '.pnpmfile.cjs'), 'throw Error("hook")');
  writeFileSync(join(a.dir, '.env'), 'secret');
  const b = add('other/apps/private api', false);
  writeFileSync(join(b.dir, 'pnpm-lock.yaml'), 'not yaml');
  for (const folder of ['.git', 'node_modules', 'vendor', '.n27-migration-backup', 'build', 'dist', '.hidden']) {
    add(folder + '/ignored');
  }
  add('private web/node_modules/dont-visit');
  const result = run(parent, '--json', '--progress');
  assert.equal(result.status, 0, result.stderr);
  const data = JSON.parse(result.stdout);
  assert.equal(data.mode, 'discover');
  assert.equal(data.totals, undefined);
  assert.equal(data.partial, false);
  assert.deepEqual(data.projects, [
    { id: 'project-1', state: 'installed', lockfile: 'npm', review: false },
    { id: 'project-2', state: 'missing', lockfile: 'pnpm', review: false },
  ]);
  assert.match(result.stderr, /\[discovery\]/);
  const local = JSON.parse(run(parent, '--paths', '--json').stdout);
  assert.deepEqual(local.projects.map(p => p.path), ['private web', join('other', 'apps', 'private api')]);
  assert.equal(readFileSync(join(a.dir, 'package.json'), 'utf8'), '{invalid and private');
  for (const [limit, n] of [['--max-projects', 1], ['--max-depth', 1], ['--max-dirs', 2]]) {
    const limited = run(parent, limit, String(n), '--json');
    assert.equal(limited.status, 2, limited.stderr);
    const report = JSON.parse(limited.stdout);
    assert(report.partial);
    assert(report.projects.length <= 1);
  }
});

test('summary counts every project and lockfile type without listing paths or identifiers', t => {
  const { parent, add, run } = fixture(t);
  const installations = [
    ['package-lock.json', 'npm-shrinkwrap.json'], ['pnpm-lock.yaml'], ['yarn.lock'],
    ['bun.lock', 'bun.lockb'], ['yarn.lock', 'package-lock.json'], [],
  ];
  for (const [i, names] of installations.entries()) {
    const { dir, modules } = add('private-' + i, i < 4);
    for (const name of names) writeFileSync(join(dir, name), '{}');
    if (i === 4) writeFileSync(modules, 'ineligible');
    if (i >= 4) continue;
    mkdirSync(join(modules, 'secret'));
    writeFileSync(join(modules, 'secret', 'source'), 'same');
    writeFileSync(join(modules, 'different'), String(i));
  }
  for (const args of [[], ['--measure'], ['--duplicates', '--package', 'secret']]) {
    const full = JSON.parse(run(parent, ...args, '--json').stdout);
    const r = run(parent, ...args, '--summary', '--json', '--progress');
    assert.equal(r.status, 0, r.stderr);
    assert.doesNotMatch(r.stdout + r.stderr, /project-\d/);
    const data = JSON.parse(r.stdout);
    assert.deepEqual(data, { ...full, projects: [], summary: {
      discovered: 6, missing: 1, skippedInstalls: 1, review: 2,
      lockfiles: { npm: 1, pnpm: 1, yarn: 1, bun: 1, mixed: 1, none: 1 },
    } });
    assert.equal(data.installed, 4);
  }
  const plain = run(parent, '--summary', '--duplicates', '--package', 'secret');
  assert.equal(plain.status, 0, plain.stderr);
  assert.match(plain.stdout, /6 projects · 4 installed/);
  assert.match(plain.stdout, /Missing installs: 1 · skipped installs: 1 · flagged for review: 2/);
  assert.match(plain.stdout, /4 physical folders in 4 projects/);
  assert.match(plain.stdout, /Separate equal-content bytes: 12 B/);
  assert.doesNotMatch(plain.stdout, /project-\d/);
});

test('summary preserves partial exit status and handles empty selections', t => {
  const { parent, add, run } = fixture(t);
  add('a', false);
  add('b', false);
  const limited = run(parent, '--summary', '--max-projects', '1', '--json');
  assert.equal(limited.status, 2);
  const result = JSON.parse(limited.stdout);
  assert.equal(result.partial, true);
  assert.equal(result.stoppedBy, 'projects');
  assert.equal(result.summary.discovered, 1);
  assert.equal(result.summary.review, 1);
  const empty = join(parent, 'empty');
  mkdirSync(empty);
  const zero = JSON.parse(run(empty, '--summary', '--measure', '--json').stdout);
  assert.equal(zero.partial, false);
  assert.equal(zero.summary.discovered, 0);
  assert.equal(zero.totals, undefined);
  for (const opts of [['--paths'], ['--summary'], ['--top', '1'], ['--top-copies', '1']]) {
    assert.throws(() => parseScanArgs([parent, '--summary', '--duplicates', ...opts]), /--summary/);
  }
});

test('metadata-only and duplicate scans distinguish shared file IDs from separate copies', async t => {
  const { parent, add, run } = fixture(t);
  const a = add('private app'), b = add('private nested/b');
  const file = join(a.modules, 'a');
  writeFileSync(file, 'same');
  linkSync(file, join(b.modules, 'b'));
  writeFileSync(join(b.modules, 'c'), 'same');
  const meta = JSON.parse(run(parent, '--measure', '--json').stdout);
  assert.equal(meta.installed, 2);
  assert(meta.projects.every(p => p.review && p.lockfile === 'none'));
  assert.equal(meta.totals.uniqueFileBytes, '8');
  assert.equal(meta.totals.hardlinkReuseBytes, '4');
  assert.equal(meta.totals.sameVolumeDuplicateBytes, null);
  assert.deepEqual(meta.projects.map(p => p.onlyHereBytes), ['0', '4']);
  assert.equal(meta.totals.sharedAcrossProjects.bytes, '4');
  assert.equal(meta.projects[1].onlyHereLinks.withinScanBytes, '4');
  linkSync(join(b.modules, 'c'), join(parent, 'outside'));
  const external = JSON.parse(run(parent, '--measure', '--json').stdout);
  assert.deepEqual(external.projects[1].onlyHereLinks, { withinScanBytes: '0', alsoOutsideBytes: '4', unknownBytes: '0' });
  assert.match(run(parent, '--measure').stdout, /linked outside: 4 B/);
  const full = run(parent, '--duplicates', '--json', '--progress');
  assert.equal(full.status, 0, full.stderr);
  assert.equal(JSON.parse(full.stdout).totals.sameVolumeDuplicateBytes, '4');
  assert.match(full.stderr, /bytes read for hashing 8/);
  assert.equal(readFileSync(file, 'utf8'), 'same');
});

test('a package scan isolates nested npm and pnpm files without exposing the requested name', async t => {
  const { parent, add, run } = fixture(t);
  const a = add('a'), b = add('b'), c = add('c'), d = add('d');
  add('e', false);
  const name = '@private/secret';
  function put(project, path, content = 'same') {
    const directory = join(project.modules, path);
    mkdirSync(directory, { recursive: true });
    const file = join(directory, 'index');
    writeFileSync(file, content, { flag: 'wx' });
    return file;
  }
  const file = put(a, name);
  const nested = 'lib/node_modules/' + name;
  const virtual = '.pnpm/@private+secret@1.0.0/node_modules/' + name;
  mkdirSync(join(b.modules, virtual), { recursive: true });
  linkSync(file, join(b.modules, virtual, 'index'));
  put(c, nested);
  mkdirSync(join(c.modules, name), { recursive: true }); // A second, empty folder.
  // Files of exactly the same size and content under other package names
  // must not enter the digest comparison, even below a matching package.
  const outside = [
    put(a, name + '/node_modules/other'), put(b, '@other/secret'),
    put(c, name + '-extra'), put(d, 'secret'), put(d, 'lib'),
  ];
  const args = [parent, '--package', name];
  const meta = JSON.parse(run(...args, '--measure', '--json').stdout);
  assert.equal(meta.installed, 4);
  assert.equal(meta.matchedProjects, 3);
  assert.equal(meta.totals.matchedFolders, 4);
  assert.deepEqual(meta.projects.map(p => p.matchedFolders), [1, 1, 2, 0, undefined]);
  assert.equal(meta.totals.logicalBytes, '12');
  assert.equal(meta.totals.uniqueFileBytes, '8');
  assert.equal(meta.totals.hardlinkReuseBytes, '4');
  assert.equal(meta.totals.sameVolumeDuplicateBytes, null);
  const top = JSON.parse(run(...args, '--measure', '--top', '10', '--json').stdout);
  assert.deepEqual(top.projects.map(p => p.id), ['project-3', 'project-1', 'project-2']);
  assert.equal(top.ranking.discovered, 5);
  assert.deepEqual(top.totals, meta.totals);
  const result = run(...args, '--duplicates', '--top-copies', '1', '--json', '--progress');
  assert.equal(result.status, 0, result.stderr);
  const copies = JSON.parse(result.stdout);
  assert.equal(copies.matchedProjects, 3);
  assert.equal(copies.totals.sameVolumeDuplicateBytes, '4');
  assert.equal(copies.ranking.assignedBytes, '4');
  assert.equal(copies.ranking.omitted, 4);
  assert.equal(copies.projects[0].id, 'project-3');
  assert.match(result.stderr, /bytes read for hashing 8\b/);
  const text = run(...args, '--measure').stdout;
  assert.match(text, /4 physical folders in 3 projects/);
  assert.match(text, /matching folders: 2/);
  assert.match(text, /Unique matching file bytes across projects: 8 B/);

  const { open, lstat } = fs;
  const calls = [];
  t.mock.method(fs, 'open', async (path, ...options) => {
    calls.push(path);
    return open(path, ...options);
  });
  t.mock.method(fs, 'lstat', async (path, ...options) => {
    assert(!outside.includes(path));
    return lstat(path, ...options);
  });
  syncBuiltinESMExports();
  try {
    const scan = mode => scanProjects(parseScanArgs([...args, mode]));
    await scan('--measure');
    assert.deepEqual(calls, []);
    await scan('--duplicates');
    assert.deepEqual(calls.sort(), [file, join(c.modules, nested, 'index')].sort());
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
});

test('offline folder reports cover discovery, rankings and incomplete selections in every language', async t => {
  const { parent, add, run } = fixture(t);
  const a = add('a-private');
  const b = add('b-private');
  add('c-private', false);
  writeFileSync(join(a.dir, 'package-lock.json'), '{}');
  writeFileSync(join(b.dir, 'pnpm-lock.yaml'), '');
  const contents = Buffer.alloc(2048, 88);
  for (const { modules } of [a, b]) {
    mkdirSync(join(modules, 'private-lib'));
    writeFileSync(join(modules, 'private-lib', 'secret'), contents);
  }
  const read = async (...args) => scanProjects(parseScanArgs([parent, '--html', ...args]));
  const ranked = await read('--duplicates', '--top-copies', '1', '--largest-packages', '1', '--top-packages', '1');
  const partial = await read('--measure', '--max-projects', '1');
  const summary = await read('--summary', '--measure');
  const inventory = await read();
  assert.equal(ranked.summary.discovered, 3);
  assert.equal(ranked.summary.missing, 1);
  assert.equal(ranked.summary.review, 1);
  assert.equal(ranked.projects[0].id, 'project-2');
  const poison = 'private"><script>alert(1)</script>';
  ranked.projects[0].path = ranked.projects[0].lockfile = poison;
  ranked.totals.topPackages[0].name = ranked.totals.largestPackages[0].name = poison;
  for (const [language, t] of Object.entries(text)) {
    const html = scanHtml(ranked, language);
    assert(html.includes('<html lang="' + language + '">'));
    for (const key of ['scanTitle', 'full', 'projectDetails', 'coverage', 'installed', 'review', 'lockfiles', 'omitted',
      'assigned', 'unassigned', 'baseline', 'packages', 'largestPackages', 'scope']) {
      assert(html.includes(t[key]), key);
    }
    assert(html.includes(t.omitted + ' · 2'));
    assert.match(html, /project-2/);
    assert.doesNotMatch(html, /project-[13]/);
    const limited = scanHtml(partial, language);
    assert(limited.includes(t.partial) && limited.includes('--max-projects'));
    assert(limited.includes(t.quick) && limited.includes(t.localLinks));
    const totals = scanHtml(summary, language);
    assert.doesNotMatch(totals, /project-\d|id="projects"/);
    const list = scanHtml(inventory, language);
    assert(list.includes(t.inventory) && list.includes('project-3') && list.includes('npm 1 · pnpm 1'));
    assert.doesNotMatch(list, /id="bytes"|id="link-scope"/);
    for (const page of [html, limited, totals, list]) {
      assert.match(page, /default-src 'none'/);
      assert.doesNotMatch(page, /private|secret|undefined|NaN|Infinity|<script|\shref=|\ssrc=|https?:/i);
    }
  }
  const output = run(parent, '--html', '--measure', '--max-projects', '1', '--progress');
  assert.equal(output.status, 2);
  assert.match(output.stdout, /^<!doctype html>[^]+class="status over"/);
  assert.match(output.stderr, /\[discovery\]/);
  assert.equal(readFileSync(join(a.modules, 'private-lib', 'secret')).length, contents.length);
  for (const option of ['--html', '--json', '--paths', '--package-names']) {
    assert.throws(() => parseScanArgs([parent, '--measure', '--largest-packages', '1', '--html', option]));
  }
});

test('folder HTML preserves project IDs and shows only verified store matches without paths', async t => {
  const { parent, add, run } = fixture(t);
  const data = 'private-dependency';
  const hash = createHash('sha512').update(data).digest('hex');
  const store = join(parent, 'private-store', 'v10');
  const dir = join(store, 'files', hash.slice(0, 2));
  mkdirSync(dir, { recursive: true });
  mkdirSync(join(store, 'index'));
  const file = join(dir, hash.slice(2));
  writeFileSync(file, data);
  const a = add('a-private'), b = add('b-private');
  for (const { modules } of [a, b]) mkdirSync(join(modules, 'private-lib'));
  linkSync(file, join(a.modules, 'private-lib', 'a'));
  writeFileSync(join(b.modules, 'private-lib', 'b'), data);
  const args = [parent, '--html', '--duplicates', '--lookup-store', store, '--top-store-copies', '1', '--package', 'private-lib'];
  const report = await scanProjects(parseScanArgs(args));
  const html = scanHtml(report, 'en');
  assert(html.includes(text.en.lookup) && html.includes(text.en.storeCopies) && html.includes(text.en.folders));
  assert(html.includes('Assigned · ' + data.length + ' B'));
  assert.match(html, /project-2/);
  assert.doesNotMatch(html, /private|project-1|undefined|[a-f0-9]{48}/);
  const cli = run(...args);
  assert.equal(cli.status, 0, cli.stderr);
  assert.match(cli.stdout, /id="store-lookup"/);
  const none = run(...args.slice(0, -1), 'absent');
  assert.equal(none.status, 0, none.stderr);
  assert.doesNotMatch(none.stdout, /project-\d|undefined|NaN/);
});

test('folder scans rank packages and projects in one pass with separate privacy controls', async t => {
  const { parent, add, run } = fixture(t);
  const a = add('private-a'), b = add('private-b'), c = add('private-c');
  const put = (project, owner, data) => {
    const dir = join(project.modules, owner);
    mkdirSync(dir, { recursive: true });
    const file = join(dir, 'data');
    if (typeof data === 'string') writeFileSync(file, data);
    return file;
  };
  const compiler = '@scope/compiler';
  const shared = put(a, compiler, 'abcdefghijklmnop');
  linkSync(shared, put(b, '.pnpm/compiler/node_modules/' + compiler));
  put(c, 'tools/node_modules/' + compiler, 'abcdefghijklmnop');
  put(a, 'second', 'alt');
  put(b, 'second', 'alt');
  put(a, 'left', 'four');
  put(c, 'right', 'four');
  writeFileSync(join(a.modules, '.metadata'), 'x');

  const size = ['--largest-packages', '1'];
  const flags = ['--duplicates', '--top-packages', '1', ...size];
  const output = run(parent, ...flags, '--top-copies', '1', '--progress', '--json');
  assert.equal(output.status, 0, output.stderr);
  assert.doesNotMatch(output.stdout + output.stderr, /compiler|second|\.pnpm|tools/);
  assert.match(output.stderr, /bytes read for hashing 46/);
  const report = JSON.parse(output.stdout);
  assert.equal(report.projects[0].id, 'project-3');
  assert.equal(report.projects[0].extraCopyBytes, '20');
  assert.equal(report.ranking.assignedBytes, '23');
  const totals = report.totals;
  assert.equal(totals.uniqueFileBytes, '47');
  assert.equal(totals.hardlinkReuseBytes, '16');
  assert.deepEqual(totals.largestPackages, [{ files: 2, uniqueFileBytes: '32' }]);
  assert.equal(totals.otherPackageUniqueFileBytes, '14');
  assert.equal(totals.unattributedUniqueFileBytes, '1');
  assert.equal(totals.sameVolumeDuplicateBytes, '23');
  assert.deepEqual(totals.topPackages, [{ duplicateBytes: '16', duplicateGroups: 1, extraFiles: 1 }]);
  assert.equal(totals.otherPackageDuplicateBytes, '3');
  assert.equal(totals.unattributedDuplicateBytes, '4');

  const paths = run(parent, ...flags, '--paths', '--json');
  assert.match(paths.stdout, /private-a/);
  assert.doesNotMatch(paths.stdout, /compiler|second|\.pnpm|tools/);
  const named = JSON.parse(run(parent, ...flags, '--package-names', '--summary', '--json').stdout);
  assert.deepEqual(named.projects, []);
  assert.equal(named.totals.largestPackages[0].name, compiler);
  assert.equal(named.totals.topPackages[0].name, compiler);
  assert.equal(named.totals.sameVolumeDuplicateBytes, '23');
  const text = run(parent, '--measure', ...size, '--package-names').stdout;
  assert.match(text, /@scope\/compiler +32 B/);
  assert.doesNotMatch(text, /Duplicate bytes by package/);
  const meta = JSON.parse(run(parent, '--measure', ...size, '--json').stdout);
  assert.deepEqual(meta.totals.largestPackages, totals.largestPackages);
  assert.equal(meta.totals.sameVolumeDuplicateBytes, null);
  const anonymous = run(parent, ...flags, '--summary').stdout;
  assert.match(anonymous, /#1 +16 B +extra files: 1/);
  assert.doesNotMatch(anonymous, /compiler|second|project-\d/);
});

test('a locked copy leaves only fully verified bytes in the package ranking', async t => {
  const { parent, add } = fixture(t);
  const dirs = ['a', 'b', 'c'].map(name => join(add(name).modules, 'private-lib'));
  for (const dir of dirs) {
    mkdirSync(dir);
    writeFileSync(join(dir, 'file'), 'same');
  }
  const locked = join(dirs[2], 'file');
  const { open } = fs;
  const finished = Promise.withResolvers();
  let closed = 0;
  t.mock.method(fs, 'open', async (path, ...args) => {
    if (path === locked) {
      // The last open fails after the other digests completed.
      await finished.promise;
      throw Object.assign(new Error('private'), { code: 'EBUSY' });
    }
    const handle = await open(path, ...args);
    const close = handle.close.bind(handle);
    handle.close = async () => {
      await close();
      if (++closed === 2) setImmediate(finished.resolve);
    };
    return handle;
  });
  syncBuiltinESMExports();
  try {
    const result = await scanProjects(parseScanArgs([parent, '--duplicates', '--top-packages', '2',
      '--top-copies', '1', '--largest-packages', '1']));
    assert(result.partial);
    assert.equal(result.skipped.unavailable, 1);
    assert.equal(result.ranking.assignedBytes, '4');
    assert.equal(result.totals.largestPackages[0].uniqueFileBytes, '12');
    assert.equal(result.totals.sameVolumeDuplicateBytes, '4');
    assert.equal(result.totals.topPackages[0].duplicateBytes, '4');
    assert.equal(result.totals.unattributedDuplicateBytes, '0');
    assert.doesNotMatch(JSON.stringify(result), /private/);
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
});

test('package rankings require explicit modes, valid limits and opt-in names', () => {
  for (const args of [
    ['--package-names'], ['--measure', '--package-names'], ['--largest-packages', '2'],
    ['--measure', '--top-packages', '1'], ['--duplicates', '--package', 'foo', '--largest-packages', '1'],
    ['--duplicates', '--top-packages', '1', '--package', 'foo'],
    ['--duplicates', '--top-packages', '3', '--package-names', '--package-names'],
  ]) assert.throws(() => parseScanArgs(['.', ...args]));
  for (const flag of ['--top-packages', '--largest-packages']) {
    for (const limit of ['0', '-1', '101', '2.2', '02']) {
      assert.throws(() => parseScanArgs(['.', '--duplicates', flag, limit]));
    }
    assert.throws(() => parseScanArgs(['.', '--duplicates', flag, '5', flag, '5']));
  }
});

test('package filters preserve partial coverage and distinguish missing installs and absent packages', t => {
  const { parent, add, run } = fixture(t);
  const missing = add('a', false);
  const app = add('b');
  mkdirSync(join(app.modules, 'typescript'));
  const args = ['--measure', '--package', 'typescript', '--top', '5', '--json'];
  const empty = JSON.parse(run(missing.dir, ...args).stdout);
  assert.equal(empty.matchedProjects, 0);
  assert.equal(empty.totals, undefined);
  assert.deepEqual(empty.projects, []);
  const limited = run(parent, ...args, '--max-projects', '1');
  assert.equal(limited.status, 2);
  const partial = JSON.parse(limited.stdout);
  assert.equal(partial.partial, true);
  assert.equal(partial.matchedProjects, 0);
  const zero = JSON.parse(run(parent, ...args).stdout);
  assert.equal(zero.matchedProjects, 1);
  assert.equal(zero.totals.uniqueFileBytes, '0');
  const absent = JSON.parse(run(parent, '--duplicates', '--package', 'other', '--top', '4', '--json').stdout);
  assert.equal(absent.matchedProjects, 0);
  assert.equal(absent.totals.matchedFolders, 0);
  assert.deepEqual(absent.projects, []);
  const result = run(parent, '--package', '@private/secret');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /requires --measure or --duplicates/);
  for (const values of [[], ['--json'], [''], ['foo@1'], ['@secret'], ['../x'], ['a/b'], ['*'], ['x', '--package', 'y']]) {
    assert.throws(() => parseScanArgs([parent, '--measure', '--package', ...values]), /exact package name/);
  }
});

test('top projects rank by internal-only bytes and keep all IDs and totals from the full scan', async t => {
  const { parent, add, run } = fixture(t);
  add('a missing', false);
  const a = add('b private');
  const b = add('c private');
  const c = add('d private');
  const d = add('e private');
  const file = join(a.modules, 'copy');
  writeFileSync(file, '123456789');
  linkSync(file, join(parent, 'external'));
  writeFileSync(join(a.modules, 'shared'), 'shared');
  linkSync(join(a.modules, 'shared'), join(b.modules, 'shared'));
  for (const { modules } of [b, c, d]) writeFileSync(join(modules, 'small'), 'abc');
  for (const mode of ['--measure', '--duplicates']) {
    const full = JSON.parse(run(parent, mode, '--json').stdout);
    const result = run(parent, mode, '--top', '2', '--json');
    assert.equal(result.status, 0, result.stderr);
    const view = JSON.parse(result.stdout);
    assert.deepEqual(view.ranking, {
      by: 'onlyHereLinks.withinScanBytes', limit: 2, discovered: 5, omitted: 3, review: 5,
    });
    assert.equal(view.installed, 4);
    assert.equal(view.partial, false);
    assert.deepEqual(view.projects, full.projects.slice(2, 4));
    assert.deepEqual(view.totals, full.totals);
    assert.equal(view.totals.uniqueFileBytes, '24');
    assert.equal(view.totals.sharedAcrossProjects.bytes, '6');
    assert.equal(view.totals.sameVolumeDuplicateBytes, mode === '--measure' ? null : '6');
    assert.equal(view.projects[0].onlyHereLinks.withinScanBytes, '3');
  }
  const one = run(parent, '--top', '1', '--measure', '--paths');
  assert.match(one.stdout, /5 projects · 4 installed/);
  assert.match(one.stdout, /4 rows omitted · 5 flagged for review/);
  assert.match(one.stdout, /project-3 "c private"/);
  assert.doesNotMatch(one.stdout, /project-[1245] /);
  const limited = run(parent, '--duplicates', '--max-projects', '3', '--top', '2', '--json');
  assert.equal(limited.status, 2);
  assert.equal(JSON.parse(limited.stdout).ranking.discovered, 3);
  const empty = JSON.parse(run(join(parent, 'a missing'), '--measure', '--top', '100', '--json').stdout);
  assert.deepEqual(empty.projects, []);
  assert.equal(empty.ranking.omitted, 1);
  assert.equal(empty.totals, undefined);
});

test('extra copies favor shared IDs, ignore clean size, and include omitted rows in totals', async t => {
  const { parent, add, run } = fixture(t);
  add('a private missing', false);
  const large = add('b private large');
  const first = add('c private first');
  const second = add('d private second');
  const third = add('e private third');
  const put = (p, name, data) => {
    const path = join(p.modules, name);
    writeFileSync(path, data, { flag: 'wx' });
    return path;
  };
  put(large, 'unique', 'x'.repeat(2048));
  // Three equal IDs. The earliest is the baseline. An additional name in
  // the second project does not increase the attributed size.
  put(first, 'one', 'abc');
  linkSync(put(second, 'two', 'abc'), join(second.modules, 'alias'));
  put(third, 'three', 'abc');
  put(large, 'different', 'abc'.toUpperCase());
  // Reserve the ID linked across two projects instead of an independent
  // copy in an earlier project. The second outside-linked ID is unassigned.
  put(first, 'independent', '1234567');
  linkSync(put(second, 'shared', '1234567'), join(third.modules, 'shared'));
  linkSync(put(large, 'external', '1234567'), join(parent, 'external-link'));
  put(second, 'inside-a', 'defgh');
  put(second, 'inside-b', 'defgh');
  const args = [parent, '--duplicates', '--top-copies'];
  const result = run(...args, '10', '--json', '--progress');
  assert.equal(result.status, 0, result.stderr);
  const full = JSON.parse(result.stdout);
  assert.equal(full.totals.sameVolumeDuplicateBytes, '25');
  assert.equal(full.totals.sharedAcrossProjects.bytes, '7');
  assert.equal(full.totals.hardlinkReuseBytes, '10');
  assert.deepEqual(full.ranking, {
    by: 'extraCopyBytes', limit: 10, discovered: 5, omitted: 2, review: 5,
    assignedBytes: '18', unassignedBytes: '7',
  });
  assert.deepEqual(full.projects.map(p => [p.id, p.extraCopyBytes]), [
    ['project-4', '8'], ['project-3', '7'], ['project-5', '3'],
  ]);
  assert.match(result.stderr, /bytes read for hashing 43\b/);
  const top = JSON.parse(run(...args, '1', '--json', '--paths').stdout);
  assert.equal(top.projects[0].path, 'd private second');
  assert.equal(top.ranking.omitted, 4);
  assert.equal(top.ranking.assignedBytes, '18');
  assert.deepEqual(top.totals, full.totals);
  const text = run(...args, '1').stdout;
  assert.match(text, /Extra copies: 8 B/);
  assert.match(text, /unassigned: 7 B/);
  assert.doesNotMatch(text, /project-[1235]\b/);
  const limited = run(...args, '2', '--max-projects', '3', '--json');
  assert.equal(limited.status, 2);
  const partial = JSON.parse(limited.stdout);
  assert.equal(partial.partial, true);
  assert.deepEqual(partial.projects.map(p => [p.id, p.extraCopyBytes]), [['project-3', '7']]);
  assert.equal(partial.ranking.unassignedBytes, '0');
  assert.equal(partial.totals.sameVolumeDuplicateBytes, '7');
  const ordinary = JSON.parse(run(parent, '--duplicates', '--json').stdout);
  assert.deepEqual(ordinary.totals, full.totals);
  assert(!ordinary.projects.some(row => 'extraCopyBytes' in row));
});

test('copy ranking retains the first ID in a tie and works for an empty selection', async t => {
  const { parent, add, run } = fixture(t);
  add('a missing', false);
  const scan = () => scanProjects(parseScanArgs([parent, '--duplicates', '--top-copies', '10']));
  const empty = await scan();
  assert.equal(empty.ranking.omitted, 1);
  assert.equal(empty.totals, undefined);
  assert.equal(run(parent, '--duplicates', '--top-copies', '10').status, 0);
  const payload = Buffer.alloc(1024 * 1024, 47);
  for (const name of ['d', 'c', 'b']) {
    const { modules } = add(name);
    writeFileSync(join(modules, 'a'), payload);
    if (name === 'd') payload[payload.length - 1]++;
  }
  const report = await scan();
  assert.deepEqual(report.projects.map(p => p.id), ['project-3']);
  assert.equal(report.ranking.assignedBytes, '1048576');
  assert.equal(report.ranking.unassignedBytes, '0');
});

test('extra-copy attribution is independent of digest order and does not infer unknown IDs', () => {
  const size = 9007199254740993n;
  const count = (...ids) => {
    const bytes = [0n, 0n, 0n];
    let baseline;
    for (const id of ids) baseline = assignExtra(bytes, baseline, id, size);
    return bytes;
  };
  assert.deepEqual(count(undefined, 2, undefined), [0n, 0n, 0n]);
  assert.deepEqual(count(2, 0, 1, 2), [0n, size, size * 2n]);
  assert.deepEqual(count(1, 2, 2, 0), count(2, 0, 1, 2));
  assert.deepEqual(count(1, undefined, 2, 0, -1, -1), [size, size, size]);
  assert.deepEqual(count(-1, 2, -1, 0, 1), count(1, 0, 2, -1, -1));
});

test('ranking by copies requires explicit content comparison and a single bounded limit', () => {
  for (const value of ['0', '-1', '101', '001', '1.5', '1e2', '']) {
    assert.throws(() => parseScanArgs(['.', '--duplicates', '--top-copies', value]));
  }
  for (const extra of [[], ['--measure'], ['--duplicates', '--top', '1'], ['--duplicates', '--top-copies', '5']]) {
    assert.throws(() => parseScanArgs(['.', '--top-copies', '2', ...extra]));
  }
  assert.equal(parseScanArgs(['--top-copies', '100', '.', '--duplicates']).topCopies, 100);
});

test('top is a bounded display option only for measurements', () => {
  assert.throws(() => parseScanArgs(['.', '--top', '5']), /requires/);
  for (const value of ['0', '101', '-1', '1e2', '01', '', '3.5']) {
    assert.throws(() => parseScanArgs(['.', '--duplicates', '--top', value]));
  }
  assert.throws(() => parseScanArgs(['--measure', '.', '--top', '1', '--top', '1']));
  assert.throws(() => parseScanArgs(['--measure', '.', '--top']));
  assert.equal(parseScanArgs(['.', '--duplicates', '--top', '100']).top, 100);
});

test('explicit subtrees stay out of discovery, content reads, project limits and reports', async t => {
  const { parent, add, run } = fixture(t);
  const excluded = ['private archive', 'team/secret'];
  const keep = add('team/live');
  const skip = [add('private archive'), add('team/secret'), add('team/secret/nested')];
  for (const { modules } of [keep, ...skip]) writeFileSync(join(modules, 'file'), 'same');
  const { opendirSync } = syncFs;
  const opened = [];
  const dir = t.mock.method(syncFs, 'opendirSync', (path, ...args) => {
    opened.push(path);
    return opendirSync(path, ...args);
  });
  syncBuiltinESMExports();
  try {
    const report = await scan(parent, {
      mode: 'duplicates', paths: true, exclude: excluded, maxDirs: 3,
      onProgress() { excluded.length = 0; },
    });
    assert.deepEqual(report.projects.map(p => p.path), [join('team', 'live')]);
    assert.equal(report.directories, 3);
    assert.equal(report.skipped.excluded, 3); // Two opt-outs and the remaining node_modules.
    assert.equal(report.partial, false);
    assert.equal(report.totals.sameVolumeDuplicateBytes, '0');
    assert.equal(report.totals.logicalBytes, '4');
    assert(opened.length >= 3);
    assert(!opened.some(path => /private archive|secret/.test(path)));
  } finally { dir.mock.restore(); syncBuiltinESMExports(); }
  const args = [parent, '--exclude', './private archive/', '--exclude', join('team', 'secret')];
  const result = run(...args, '--measure', '--summary', '--progress', '--json');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).summary.discovered, 1);
  assert.equal(run(...args, '--duplicates', '--html').status, 0);
  assert.equal((await scan(parent)).projects.length, 4);
});

test('invalid or overlapping exclusions stop before discovery and do not echo private input', async t => {
  const { root, parent, add, run } = fixture(t);
  const app = add('alpha');
  mkdirSync(join(app.dir, 'secret'));
  symlinkSync(app.dir, join(parent, 'private-link'), kind);
  const rejected = ['.', '..', '../private', 'a/../b', 'a/.', '/private', 'E:\\private', 'C:private',
    'a//b', './', 'node_modules', 'app/node_modules/test', 'a/.git/b', 'a/*', 'a/?', 'x\0', 'x\n', '-a',
    'a.', ' x', '', 'a'.repeat(1025), 'a/'.repeat(128) + 'b'];
  for (const value of rejected) assert.throws(() => parseScanArgs([parent, '--exclude', value]));
  assert.throws(() => parseScanArgs([parent, '--exclude']));
  for (const exclude of ['private', null, {}, Array(1), [null], [1], Array(33).fill('alpha')]) {
    await assert.rejects(scan(parent, { exclude }), TypeError);
  }
  let progress = false;
  for (const exclude of [['private missing'], ['private-link'], ['private-link/secret'], ['alpha/package.json'],
    ['alpha', 'alpha'], ['alpha/secret', 'alpha']]) {
    await assert.rejects(scan(parent, { exclude, onProgress() { progress = true; } }),
      error => /Scan failed/.test(error.message) && !error.message.includes(root));
  }
  assert(!progress);
  for (const value of ['private missing', 'private-link/secret', '../private']) {
    const result = run(parent, '--exclude', value, '--json');
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
  }
});

test('exclusion identities survive neither a replacement nor an overlapping store selection', async t => {
  const { parent, add, store, version, addStoreFile, run } = scanStore(t);
  const kept = add('kept'), hidden = add('secret');
  for (const app of [kept, hidden]) writeFileSync(join(app.modules, 'file'), 'same');
  addStoreFile('same');
  const result = run(parent, '--duplicates', '--lookup-store', store, '--exclude', 'secret', '--json');
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.installed, 1);
  assert.deepEqual(report.totals.storeLookup.separateCopies, { files: 1, bytes: '4' });
  for (const [lookupStore, path] of [[store, 'private-store'], [version, 'private-store'], [store, 'private-store/v10/files']]) {
    await assert.rejects(scan(parent, { mode: 'duplicates', lookupStore, exclude: [path] }), /Scan failed/);
  }
  await assert.rejects(scan(parent, { exclude: ['secret'], onProgress() {
    syncFs.renameSync(hidden.dir, join(parent, 'moved'));
    mkdirSync(hidden.dir);
  } }), /Scan failed/);
});

test('excluded directories cannot be revisited by an alternate store path or a device crossing', async t => {
  const { parent, add, store, version } = scanStore(t);
  const hidden = add('private');
  mkdirSync(join(hidden.dir, 'child'));
  const { lstatSync } = syncFs;
  const other = lstatSync(store, { bigint: true });
  let crossDevice = false;
  t.mock.method(syncFs, 'lstatSync', (path, options) => {
    const stat = lstatSync(path, options);
    if (path === hidden.dir && options?.bigint) {
      if (crossDevice) stat.dev += 1n;
      else stat.ino = other.ino;
    }
    return stat;
  });
  syncBuiltinESMExports();
  try {
    const lookup = [parent, '--duplicates', '--lookup-store'];
    for (const [path, exclude] of [[version, 'private'], [store, 'private/child']]) {
      await assert.rejects(scanProjects(parseScanArgs([...lookup, path, '--exclude', exclude])), /overlap/);
    }
    crossDevice = true;
    await assert.rejects(scanProjects(parseScanArgs([parent, '--exclude', 'private/child'])), /selected volume/);
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
});

test('discovery does not follow a linked root, project or dependency folder', async t => {
  const { parent, add, run, root } = fixture(t);
  const outside = join(root, 'private outside');
  mkdirSync(join(outside, 'node_modules'), { recursive: true });
  writeFileSync(join(outside, 'package.json'), '{}');
  writeFileSync(join(outside, 'node_modules', 'secret'), 'secret');
  const app = add('private linked', false);
  symlinkSync(outside, join(parent, 'private alias'), kind);
  symlinkSync(join(outside, 'node_modules'), app.modules, kind);
  const result = run(parent, '--json', '--duplicates');
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.projects.length, 1);
  assert.equal(report.projects[0].state, 'skipped');
  assert.equal(report.projects[0].review, true);
  assert.equal(report.totals, undefined);
  assert(report.skipped.links >= 2);
  assert.equal(run(join(parent, 'private alias'), '--measure').status, 1);
  assert.equal(run(join(parent, 'private missing')).status, 1);
  assert.equal(readFileSync(join(outside, 'node_modules', 'secret'), 'utf8'), 'secret');
});

test('path diagnostics show relative locations only on request and redact error text', async t => {
  const { parent, add } = fixture(t);
  const dir = add('locked project').dir;
  const open = syncFs.opendirSync;
  t.mock.method(syncFs, 'opendirSync', (path, options) => {
    if (path === dir) throw Object.assign(new Error('secret and arbitrary details'), {
      code: 'EPERM', path: resolve(parent, '..', 'private-outside'),
    });
    return open(path, options);
  });
  syncBuiltinESMExports();
  try {
    const hidden = await scan(parent, { summary: true });
    assert(hidden.partial);
    assert.deepEqual(hidden.unavailableByCode, { EPERM: 1 });
    assert.doesNotMatch(JSON.stringify(hidden), /secret|locked project|unavailablePaths|private-outside/);
    const local = await scan(parent, { paths: true });
    assert.deepEqual(local.unavailablePaths, [{ phase: 'discovery', code: 'EPERM', path: 'locked project' }]);
    assert.doesNotMatch(JSON.stringify(local), /secret|private-outside/);
  } finally { t.mock.restoreAll(); syncBuiltinESMExports(); }
});

test('allocation counts each project file ID once and is opt-in for measured reports', async t => {
  const { parent, add, run } = fixture(t);
  const a = add('a'), b = add('b');
  const file = join(a.modules, 'data');
  writeFileSync(file, Buffer.alloc(9001));
  linkSync(file, join(b.modules, 'alias'));
  const blocks = syncFs.statSync(file, { bigint: true }).blocks;
  const expected = { uniqueFiles: 1, bytes: String(blocks * 512n) };
  assert.equal((await scan(parent, { mode: 'measure' })).totals.allocation, undefined);
  assert.deepEqual((await scan(parent, { mode: 'duplicates', allocation: true })).totals.allocation, expected);
  assert.deepEqual((await audit([a.dir, b.dir], { linksOnly: true, allocation: true })).allocation, expected);
  assert.throws(() => parseScanArgs([parent, '--allocation']), /requires/);
  await assert.rejects(scan(parent, { allocation: true }), /requires/);
  assert.match(run(parent, '--allocation', '--measure', '--html').stdout, /Allocated in project files/);
});

test('inaccessible dependencies yield partial scans without relaxing explicit audits', async t => {
  const { parent, add } = fixture(t);
  const a = add('a private');
  const b = add('b private');
  for (const { dir } of [a, b]) writeFileSync(join(dir, 'package-lock.json'), '{}');
  const denied = join(a.modules, 'denied');
  const locked = join(a.modules, 'locked');
  const deniedStat = join(a.modules, 'metadata');
  const unopened = join(a.modules, 'folder');
  const deniedDir = join(a.modules, 'directory');
  const large = join(a.modules, 'large');
  for (const file of [denied, locked, deniedStat, join(a.modules, 'ok'), join(b.modules, 'ok')]) {
    writeFileSync(file, 'same');
  }
  for (const folder of [unopened, deniedDir]) {
    mkdirSync(folder);
    writeFileSync(join(folder, 'private'), 'same');
  }
  for (const file of [large, join(b.modules, 'large')]) writeFileSync(file, Buffer.alloc(1024 * 1024));
  const fail = code => { throw Object.assign(new Error('private access error'), { code }); };
  const { open, opendir, lstat } = fs;
  let code = 'EACCES';
  t.mock.method(fs, 'lstat', async (path, options) => {
    if ([deniedStat, deniedDir].includes(path)) fail(code);
    return lstat(path, options);
  });
  t.mock.method(fs, 'opendir', async (path, options) => {
    if (path === unopened) fail('EPERM');
    return opendir(path, options);
  });
  t.mock.method(fs, 'open', async (path, ...args) => {
    if (path === locked) fail('EBUSY');
    if (path === denied || path === large) fail('EACCES');
    return open(path, ...args);
  });
  syncBuiltinESMExports();
  try {
    const scan = (...args) => scanProjects(parseScanArgs([parent, ...args]));
    const fast = await scan('--measure');
    assert.equal(fast.partial, true);
    assert.equal(fast.skipped.unavailable, 3);
    assert.deepEqual(fast.projects.map(p => p.files), [4, 2]);
    const full = await scan('--duplicates');
    assert.equal(full.partial, true);
    assert.equal(full.skipped.unavailable, 6);
    assert.deepEqual(full.unavailableByCode, { EACCES: 4, EPERM: 1, EBUSY: 1 });
    const detail = await scan('--duplicates', '--paths');
    assert.equal(detail.unavailablePaths.length, 6);
    assert(detail.unavailablePaths.every(row => row.phase === 'dependencies' && row.path === join('a private', 'node_modules')));
    assert.equal(full.totals.uniqueFileBytes, fast.totals.uniqueFileBytes);
    assert.deepEqual(full.projects.map(p => p.review), [true, false]);
    assert.equal(full.totals.sameVolumeDuplicateBytes, '4');
    assert.doesNotMatch(JSON.stringify(full), /private|denied|locked|metadata/);
    const top = await scan('--duplicates', '--top-copies', '1');
    assert.equal(top.partial, true);
    assert.equal(top.ranking.assignedBytes, '4');
    assert.equal(top.ranking.review, 1);
    assert.deepEqual(top.projects.map(p => p.id), ['project-2']);
    const summary = await scan('--duplicates', '--summary');
    assert.equal(summary.summary.review, 1);
    assert.equal(summary.partial, true);
    assert.deepEqual(summary.totals, full.totals);
    await assert.rejects(audit([a.dir]), /private access error/);
    code = 'EIO';
    await assert.rejects(scan('--measure'), { code: 'EIO' });
    code = 'ENOENT';
    await assert.rejects(scan('--duplicates'), { code: 'ENOENT' });
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
});

test('access errors from callbacks and changes after opening a file still abort measurement', async t => {
  const { parent, add } = fixture(t);
  const { modules } = add('private');
  for (const name of ['one', 'two']) writeFileSync(join(modules, name), 'same');
  const options = parseScanArgs([parent, '--duplicates']);
  const denied = Object.assign(new Error('notification failed'), { code: 'EACCES' });
  await assert.rejects(scanProjects(options, {
    progress(event) { if (event.phase === 'comparing') throw denied; },
  }), error => error === denied);
  const { open } = fs;
  let closed = false;
  t.mock.method(fs, 'open', async (path, ...args) => {
    const file = await open(path, ...args);
    if (path === join(modules, 'one')) {
      file.read = async () => { throw denied; };
      const close = file.close.bind(file);
      file.close = async () => { await close(); closed = true; };
    }
    return file;
  });
  syncBuiltinESMExports();
  try {
    await assert.rejects(scanProjects(options), error => error === denied);
    assert.equal(closed, true);
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
});

test('a dependency root on another device is inventoried but never measured', async t => {
  const { parent, add } = fixture(t);
  const { modules } = add('private mounted');
  const { lstatSync } = syncFs;
  t.mock.method(syncFs, 'lstatSync', (path, options) => {
    const result = lstatSync(path, options);
    if (path === modules && options?.bigint) result.dev += 1n;
    return result;
  });
  syncBuiltinESMExports();
  try {
    for (const args of [[], ['--measure'], ['--duplicates']]) {
      const data = await scanProjects(parseScanArgs([parent, ...args]));
      assert.equal(data.partial, !!args.length);
      assert.equal(data.skipped.otherVolumes, 1);
      assert.equal(data.installed, 0);
      assert.equal(data.totals, undefined);
      assert.equal(data.projects[0].state, 'skipped');
      assert.equal(data.projects[0].review, true);
    }
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
});

test('measurement stops at nested device boundaries and repeated directories before listing or hashing', async t => {
  const { parent, add } = fixture(t);
  const { modules } = add('a private');
  const clean = add('b private');
  for (const project of ['a private', 'b private']) writeFileSync(join(parent, project, 'package-lock.json'), '{}');
  const mount = join(modules, 'mounted');
  const cycle = join(modules, 'alias');
  const other = join(modules, 'file-on-other-device');
  const contents = 'data';
  for (const folder of [mount, cycle]) {
    mkdirSync(folder);
    writeFileSync(join(folder, 'private'), contents);
  }
  for (const file of [other, join(modules, 'local'), join(clean.modules, 'local')]) writeFileSync(file, contents);
  const ancestor = await fs.lstat(modules, { bigint: true });
  // Simulate a different mount and a repeated directory ID. Real mounts
  // are not needed and all files under test are disposable fixtures.
  const { lstat, opendir, open } = fs;
  const visited = [], opened = [];
  t.mock.method(fs, 'lstat', async (path, options) => {
    const stat = await lstat(path, options);
    if (path === mount || path === other) stat.dev = ancestor.dev + 1n;
    if (path === cycle) stat.ino = ancestor.ino;
    return stat;
  });
  t.mock.method(fs, 'opendir', async (path, options) => {
    visited.push(path);
    return opendir(path, options);
  });
  t.mock.method(fs, 'open', async (path, ...args) => {
    opened.push(path);
    return open(path, ...args);
  });
  syncBuiltinESMExports();
  try {
    for (const mode of ['--measure', '--duplicates']) {
      const data = await scanProjects(parseScanArgs([parent, mode]));
      assert.equal(data.partial, true);
      assert.equal(data.skipped.otherVolumes, 2);
      assert.equal(data.skipped.links, 1);
      assert.deepEqual(data.projects.map(p => p.review), [true, false]);
      assert.deepEqual(data.projects.map(p => p.files), [1, 1]);
      assert.equal(data.totals.uniqueFileBytes, '8');
      assert.equal(data.totals.sameVolumeDuplicateBytes, mode === '--measure' ? null : '4');
      assert(!visited.includes(mount) && !visited.includes(cycle));
      if (mode === '--measure') assert.deepEqual(opened, []);
    }
    assert.deepEqual(opened.sort(), [join(modules, 'local'), join(clean.modules, 'local')].sort());
    const top = await scanProjects(parseScanArgs([parent, '--duplicates', '--top-copies', '1']));
    assert.equal(top.partial, true);
    assert.equal(top.ranking.review, 1);
    assert.equal(top.ranking.assignedBytes, '4');
    assert.equal(top.projects[0].id, 'project-2');
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
});

test('scanning requires an explicit root and whole volumes require separate opt-in', () => {
  const root = parse(resolve('.')).root;
  for (const args of [[], ['--volume'], [root], ['.', '--volume'], [root + '.', '--volume'],
    ['node_modules'], ['a', 'b'], ['--measure', '--duplicates', '.'], ['--max-dirs', '0', '.'],
    ['--max-depth', '-1', '.'], ['--max-projects', '1000000', '.'], ['--max-depth', '1', '--max-depth', '2', '.'],
    ['--paths', '--paths', '.'], ['--delete', '.'], ['--apply', '.']]) {
    assert.throws(() => parseScanArgs(args));
  }
  for (const dir of ['.git', 'node_modules', '.n27-migration-backup']) {
    assert.throws(() => parseScanArgs([join('app', dir, 'nested')]));
  }
  if (process.platform === 'win32') {
    for (const path of ['D:', 'C:folder', '//server/share/folder']) assert.throws(() => parseScanArgs([path]));
  }
  // Only exercise argument handling here. Never scan a real drive.
  assert.equal(parseScanArgs([root, '--volume']).volume, true);
  assert.equal(parseScanArgs(['.', '--max-depth', '0']).limits.depth, 0);
});

test('a partial or mixed installation stays visible without treating metadata as recovery proof', async t => {
  const { parent, add } = fixture(t);
  const a = add('one', false);
  const b = add('two', false);
  for (const f of ['yarn.lock', 'bun.lockb']) writeFileSync(join(a.dir, f), 'secret');
  writeFileSync(join(b.dir, '.n27-migration.lock'), 'secret');
  const options = parseScanArgs([parent]);
  const r = await scanProjects(options);
  assert.deepEqual(r.projects.map(p => [p.lockfile, p.review]), [['mixed', true], ['none', true]]);
  const controller = new AbortController();
  await assert.rejects(scanProjects(options, {
    signal: controller.signal, progress: () => controller.abort(),
  }), { name: 'AbortError' });
});

test('a replaced root after an async progress handler is rejected before discovery opens it', async t => {
  const { parent, add } = fixture(t);
  add('original');
  const open = t.mock.method(syncFs, 'opendirSync');
  syncBuiltinESMExports();
  try {
    await assert.rejects(scanProjects(parseScanArgs([parent]), {
      async progress() {
        await fs.rename(parent, parent + '-kept');
        await fs.mkdir(parent);
      },
    }), /Selected folder changed/);
    assert.equal(open.mock.callCount(), 0);
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
});

test('large inventories yield to cancellation and leave all directories readable', async t => {
  const { parent, add } = fixture(t);
  add('one', false);
  for (let i = 0; i < 80; i++) mkdirSync(join(parent, 'subfolder-' + i));
  const options = parseScanArgs([parent]);
  const controller = new AbortController();
  setImmediate(() => controller.abort());
  await assert.rejects(scanProjects(options, { signal: controller.signal }), { name: 'AbortError' });
  const retry = await scanProjects(options);
  assert.equal(retry.directories, 82);
  assert.equal(retry.projects.length, 1);
  assert.equal(retry.partial, false);
});

function scanStore(t) {
  const fixtureData = fixture(t);
  const { parent } = fixtureData;
  const store = join(parent, 'private-store');
  const version = join(store, 'v10');
  for (const child of ['index', 'files']) mkdirSync(join(version, child), { recursive: true });
  const addStoreFile = (contents, data = contents, suffix = '') => {
    const key = createHash('sha512').update(contents).digest('hex');
    const shard = join(version, 'files', key.slice(0, 2));
    mkdirSync(shard, { recursive: true });
    const path = join(shard, key.slice(2) + suffix);
    writeFileSync(path, data, { flag: 'wx' });
    return path;
  };
  return { ...fixtureData, store, version, addStoreFile };
}

test('folder lookup counts store aliases, separate IDs and project duplicates independently', async t => {
  const { parent, store, version, addStoreFile, add, run } = scanStore(t);
  const [a, b, c] = ['a', 'b', 'c'].map(name => {
    const dir = join(add(name).modules, 'secret-tool');
    mkdirSync(dir);
    return dir;
  });
  // Project discovery must not enter the selected store or process its index.
  writeFileSync(join(version, 'index', 'package.json'), 'never read');
  const shared = addStoreFile('shared');
  linkSync(shared, join(a, 'shared'));
  linkSync(shared, join(b, 'shared'));
  linkSync(addStoreFile('hello'), join(a, 'alias'));
  addStoreFile('both');
  writeFileSync(join(a, 'both'), 'both');
  linkSync(join(a, 'both'), join(b, 'both'));
  addStoreFile('one');
  writeFileSync(join(a, 'small'), 'one');
  addStoreFile('copy-two', 'copy-two', '-exec');
  for (const dir of [b, c]) writeFileSync(join(dir, 'large'), 'copy-two');

  const flags = [parent, '--duplicates', '--lookup-store', store];
  const full = await scanProjects(parseScanArgs(flags));
  assert.doesNotMatch(JSON.stringify(full), /secret|private/);
  assert.equal(full.partial, false);
  assert.equal(full.projects.length, 3);
  assert.equal(full.totals.uniqueFileBytes, '34');
  assert.equal(full.totals.sameVolumeDuplicateBytes, '8');
  assert.equal(full.totals.storeLookup.addresses, 5);
  assert.equal(full.totals.storeLookup.sharedBytes, '11');
  assert.deepEqual(full.totals.storeLookup.separateCopies, { files: 4, bytes: '23' });
  assert.equal(full.totals.sharedAcrossProjects.storeSharedBytes, '6');
  assert.equal(full.totals.sharedAcrossProjects.storeCopyBytes, '4');
  assert.deepEqual(full.projects.map(row => row.onlyHereStoreSharedBytes), ['5', '0', '0']);
  assert.deepEqual(full.projects.map(row => row.onlyHereStoreCopyBytes), ['3', '8', '8']);

  const ranks = [...flags, '--top-store-copies', '1', '--largest-packages', '1', '--top-packages', '1'];
  const json = run(...ranks, '--json', '--progress');
  assert.equal(json.status, 0, json.stderr);
  const report = JSON.parse(json.stdout);
  assert.deepEqual(report.ranking, {
    // None of the three apps has a lockfile, including the omitted rows.
    by: 'onlyHereStoreCopyBytes', limit: 1, discovered: 3, omitted: 2, review: 3,
    assignedBytes: '19', unassignedBytes: '4',
  });
  assert.deepEqual(report.projects, [full.projects[1]]);
  assert.equal(report.totals.largestPackages[0].storeCopyBytes, '23');
  assert.equal(report.totals.topPackages[0].duplicateBytes, '8');
  const text = run(...ranks);
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /separate copies matching the store/);
  assert.match(text.stdout, /Store copies in just one project: 19 B.*across multiple projects: 4 B/);
  assert.match(text.stdout, /Shared file IDs: 2 files.*11 B/);
  const summary = await scan(parent, { mode: 'duplicates', lookupStore: version, package: 'secret-tool', summary: true });
  assert.doesNotMatch(JSON.stringify(summary), /secret|private/);
  assert.deepEqual(summary.projects, []);
  assert.equal(summary.summary.discovered, 3);
  assert.equal(summary.matchedProjects, 3);
  assert.deepEqual(summary.totals.storeLookup, full.totals.storeLookup);
  const top = await scan(parent, { mode: 'duplicates', lookupStore: store, topStoreCopies: 1, paths: true });
  assert.equal(top.projects[0].path, 'b');
  assert.deepEqual(top.ranking, report.ranking);
  const copies = await scan(parent, { mode: 'duplicates', lookupStore: store, topCopies: 2 });
  assert.equal(copies.ranking.assignedBytes, '8');
  assert.deepEqual(copies.totals.storeLookup, full.totals.storeLookup);
});

test('folder lookup requires explicit content access and verifies bytes behind store addresses', async t => {
  const { parent, store, addStoreFile, add, run } = scanStore(t);
  const flags = [parent, '--duplicates', '--lookup-store', store];
  const rank = ['--top-store-copies', '2'];
  for (const argv of [[parent, '--lookup-store', store], [parent, '--measure', '--lookup-store', store],
    [parent, '--duplicates', ...rank], [...flags, '--lookup-store', store], [...flags, ...rank, '--top', '3'],
    [...flags, ...rank, '--summary'], [...flags, ...rank, '--top-copies', '2'], [...flags, ...rank, ...rank],
    [...flags, '--top-store-copies', '101'], [...flags, '--top-store-copies', '0'], [parent, '--duplicates', '--lookup-store'],
    [parent, '--duplicates', '--lookup-store', '--json'], [parent, '--duplicates', '--lookup-store', ' '],
    [parent, '--duplicates', '--lookup-store', join(parent, 'node_modules', 'store')]]) {
    assert.throws(() => parseScanArgs(argv), undefined, argv.join(' '));
  }
  const empty = await scanProjects(parseScanArgs([...flags, ...rank]));
  assert.deepEqual(empty.projects, []);
  assert.equal(empty.totals, undefined);
  for (const options of [{ lookupStore: store }, { mode: 'measure', lookupStore: store },
    { mode: 'duplicates', lookupStore: false }, { mode: 'duplicates', topStoreCopies: 1 },
    { mode: 'duplicates', lookupStore: store, topStoreCopies: 1, top: 1 }]) {
    await assert.rejects(scan(parent, options), TypeError);
  }
  const { modules } = add('app');
  writeFileSync(join(modules, 'main.js'), 'one');
  addStoreFile('one', 'two');
  const result = await scanProjects(parseScanArgs([...flags, ...rank]));
  assert.deepEqual(result.projects, []);
  assert.equal(result.ranking.assignedBytes, '0');
  assert.equal(result.totals.storeLookup.files, 1);
  assert.equal(result.totals.storeLookup.separateCopies.bytes, '0');
  const missing = run(parent, '--duplicates', '--lookup-store', join(parent, 'private-missing'));
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /pnpm 10 store on the same volume/);
  const alias = join(parent, 'private-alias');
  symlinkSync(store, alias, kind);
  assert.equal(run(parent, '--duplicates', '--lookup-store', alias).status, 1);
});

test('folder lookup aborts if the selected store moves during discovery', async t => {
  const { parent, store, version, add } = scanStore(t);
  add('app');
  let moved = false;
  await assert.rejects(scan(parent, {
    mode: 'duplicates', lookupStore: store,
    onProgress(event) {
      if (event.phase !== 'discovery' || moved) return;
      moved = true;
      syncFs.renameSync(join(version, 'files'), join(version, 'old'));
      mkdirSync(join(version, 'files'));
    },
  }), error => /Scan failed/.test(error.message) && !error.message.includes(parent));
  assert(moved);
});

test('a store on another device is rejected before scanning a project', async t => {
  const { store, parent, version, add } = scanStore(t);
  add('app');
  const files = join(version, 'files');
  const { lstatSync } = syncFs;
  let progress = false;
  t.mock.method(syncFs, 'lstatSync', (path, options) => {
    const result = lstatSync(path, options);
    if (path === files && options?.bigint) result.dev += 1n;
    return result;
  });
  syncBuiltinESMExports();
  try {
    await assert.rejects(scanProjects(parseScanArgs([parent, '--duplicates', '--lookup-store', store]), {
      progress: () => { progress = true; },
    }), /selected volume/);
    assert(!progress);
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
});

test('locked files of different lengths never contribute addresses to a partial store ranking', async t => {
  const { store, parent, addStoreFile, add } = scanStore(t);
  addStoreFile('same');
  const { modules } = add('b');
  const locked = new Set();
  for (const data of ['same', 'longer']) {
    const file = join(modules, data);
    writeFileSync(file, data);
    locked.add(file);
  }
  writeFileSync(join(add('a').modules, 'file'), 'same');
  const { open } = fs;
  t.mock.method(fs, 'open', async (path, ...args) => {
    if (locked.has(path)) throw Object.assign(new Error('private'), { code: 'EBUSY' });
    return open(path, ...args);
  });
  syncBuiltinESMExports();
  try {
    const result = await scan(parent, { mode: 'duplicates', lookupStore: store, topStoreCopies: 2 });
    assert(result.partial);
    assert.equal(result.skipped.unavailable, 2);
    assert.equal(result.totals.sameVolumeDuplicateBytes, '0');
    assert.equal(result.totals.storeLookup.addresses, 1);
    assert.equal(result.totals.storeLookup.separateCopies.bytes, '4');
    assert.equal(result.ranking.assignedBytes, '4');
    assert.equal(result.projects.length, 1);
    assert.equal(result.projects[0].id, 'project-1');
    assert.doesNotMatch(JSON.stringify(result), /private/);
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
});
