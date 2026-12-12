import { shortPaths } from '../../scripts/fixture-windows.mjs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { linkSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { stageAction, actionFiles } from '../../scripts/action-package.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createScratch } from '../../src/scratch.mjs';

function setup(t) {
  const { path: dir, cleanup } = createScratch('n27-workflow-');
  t.after(cleanup);
  const action = stageAction(join(dir, 'action'));
  const workspace = join(dir, 'checkout');
  const first = join(workspace, 'private web', 'node_modules');
  const second = join(workspace, 'apps', 'private api', 'node_modules');
  const output = join(dir, 'output');
  const summary = join(dir, 'summary');
  for (const modules of [first, second]) {
    mkdirSync(modules, { recursive: true });
    writeFileSync(join(modules, 'private.js'), 'sample');
  }
  linkSync(join(first, 'private.js'), join(second, 'linked.js'));
  function run(custom = {}) {
    writeFileSync(output, '');
    writeFileSync(summary, '');
    const result = spawnSync(process.execPath, [action], {
      cwd: workspace, encoding: 'utf8', timeout: 20000,
      env: {
        ...process.env, GITHUB_ACTIONS: 'true', GITHUB_WORKSPACE: workspace,
        GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary,
        INPUT_PROJECTS: 'private web\r\n apps/private api \r\nprivate web',
        INPUT_PACKAGE: '', 'INPUT_EXPECT-FOLDER': '', 'INPUT_LINKS-ONLY': 'false', 'INPUT_LINK-SCOPE': 'false', 'INPUT_PROJECT-SHARING': 'false', 'INPUT_INCLUDE-STORE': '',
        'INPUT_COMPARE-STORE': 'false', 'INPUT_LOOKUP-STORE': '', 'INPUT_MAX-STORE-COPY-BYTES': '',
        'INPUT_MAX-PACKAGE-BYTES': '', 'INPUT_MAX-PACKAGE-DUPLICATE-BYTES': '',
        'INPUT_MAX-DUPLICATE-BYTES': '', 'INPUT_MAX-UNIQUE-FILE-BYTES': '', 'INPUT_MAX-COMBINED-BYTES': '', ...custom,
      },
    });
    if (result.error) throw result.error;
    const out = readFileSync(output, 'utf8');
    const markdown = readFileSync(summary, 'utf8');
    assert.doesNotMatch(result.stdout + result.stderr + out + markdown, /private|n27-workflow-|checkout[\\/]/);
    return { out, markdown, stderr: result.stderr, code: result.status };
  }
  return { workspace, run };
}

test('the standalone Action includes only reviewed sources and documents every input and output', t => {
  const { path, cleanup } = createScratch('n27-package-action-');
  t.after(cleanup);
  const dir = join(path, 'artifact');
  const entry = stageAction(dir);
  assert.equal(entry, join(dir, '.github', 'audit-action.mjs'));
  const files = actionFiles();
  const read = name => files.get(name).toString();
  const metadata = read('action.yml');
  const readme = read('README.md');
  assert.match(metadata, /using: node24\n  main: \.github\/audit-action\.mjs/);
  assert(!files.has('package.json'));
  assert.match(readme, /uses: 9527SI\/n27-action@v\d+\.\d+\.\d+/);
  const interfaceText = metadata.split('\ninputs:\n')[1].split('\nruns:\n')[0];
  for (const [, key] of interfaceText.matchAll(/^  ([a-z-]+):$/gm)) {
    assert(readme.includes('`' + key + '`'), key);
  }
  for (const [name, content] of files) {
    assert.deepEqual(readFileSync(join(dir, name)), content);
    if (!name.endsWith('.mjs')) continue;
    assert.doesNotMatch(content.toString(), /node:(?:https?|net|child_process)|\bfetch\(|\beval\(|\b(?:unlink|rename|rm|mkdir)Sync\b/);
  }
  assert.throws(() => stageAction(dir), { code: 'EEXIST' });
  assert.deepEqual(readFileSync(entry), files.get('.github/audit-action.mjs'));
});

test('the Action guide documents every input and output used in CI', () => {
  const read = file => readFileSync(new URL('../../' + file, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const guide = read('docs/github-action.md');
  const ci = read('.github/workflows/ci.yml');
  assert.match(ci, /deepEqual\(targeted, JSON\.parse\(process\.env\.MARKETPLACE\)\)/);
  const inputs = read('action.yml').split('\ninputs:\n')[1].split('\noutputs:\n')[0];
  for (const [, name] of inputs.matchAll(/^  ([a-z-]+):$/gm)) {
    assert(guide.includes('`' + name + '`') || guide.includes('    ' + name + ':'), name);
  }
  assert.equal(ci.match(/max-combined-bytes: '15'/g)?.length, 2);
  assert.equal(ci.match(/max-store-copy-bytes: '5'/g)?.length, 2);
  assert.equal(ci.match(/max-package-bytes: '11'/g)?.length, 2);
  assert.equal(ci.match(/max-package-duplicate-bytes: '0'/g)?.length, 2);
  assert.equal(ci.match(/expect-folder: present/g)?.length, 2);
  const outputs = read('action.yml').split('\noutputs:\n')[1].split('\nruns:\n')[0];
  const names = [...outputs.matchAll(/^  ([a-z-]+):$/gm)].map(match => match[1]);
  assert(names.includes('project-shared-bytes'));
  for (const name of names) assert(guide.includes('| `' + name + '` |'), name);
});

test('GitHub Action emits only counts, reports budgets and leaves dependencies intact', t => {
  const { workspace, run } = setup(t);
  const result = run();
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(result.out.trim().split('\n'), [
    'projects=2', 'files=3', 'logical-bytes=18', 'unique-file-bytes=12',
    'hardlink-reuse-bytes=6', 'duplicate-bytes=6', 'over-budget=false',
  ]);
  assert.match(result.markdown, /Report only/);
  const exact = run({ 'INPUT_MAX-DUPLICATE-BYTES': '6' });
  assert.equal(exact.code, 0, exact.stderr);
  assert.match(exact.markdown, /Within budget/);
  const over = run({ 'INPUT_MAX-DUPLICATE-BYTES': '0' });
  assert.equal(over.code, 2);
  assert.match(over.stderr, /::error::/);
  assert.match(over.out, /over-budget=true/);
  assert.equal(readFileSync(join(workspace, 'private web', 'node_modules', 'private.js'), 'utf8'), 'sample');
});

test('large-file budgets count only complete matches even with identical headers and tails', t => {
  const { workspace, run } = setup(t);
  const folder = join(workspace, 'private web', 'node_modules', 'private-lib');
  mkdirSync(folder);
  const data = Buffer.alloc(1024 * 1024, 3);
  const write = name => writeFileSync(join(folder, name), data, { flag: 'wx' });
  write('original');
  linkSync(join(folder, 'original'), join(folder, 'alias'));
  write('copy');
  data[data.length - 1]++;
  write('tail');
  data[data.length - 1]--;
  data[data.length / 2]++;
  write('middle');
  const options = {
    INPUT_PROJECTS: 'private web', INPUT_PACKAGE: 'private-lib', 'INPUT_EXPECT-FOLDER': 'present',
    'INPUT_MAX-UNIQUE-FILE-BYTES': '4194304', 'INPUT_MAX-DUPLICATE-BYTES': '1048576',
  };
  const exact = run(options);
  assert.equal(exact.code, 0, exact.stderr);
  const outputs = Object.fromEntries(exact.out.trim().split(/\r?\n/).map(line => line.split('=')));
  assert.equal(outputs['logical-bytes'], '5242880');
  assert.equal(outputs['unique-file-bytes'], '4194304');
  assert.equal(outputs['hardlink-reuse-bytes'], '1048576');
  assert.equal(outputs['duplicate-bytes'], '1048576');
  assert.equal(outputs['over-budget'], 'false');
  const exceeded = run({ ...options, 'INPUT_MAX-DUPLICATE-BYTES': '1048575' });
  assert.equal(exceeded.code, 2);
  assert.match(exceeded.out, /over-budget=true/);
  assert.deepEqual(readFileSync(join(folder, 'middle')), data);
});

test('folder checks detect partial installs and keep budget and folder outcomes separate', t => {
  const { run, workspace } = setup(t);
  const check = { INPUT_PACKAGE: '@private/tool', 'INPUT_EXPECT-FOLDER': 'present', 'INPUT_LINKS-ONLY': 'true' };
  const path = join(workspace, 'private web/node_modules/@private/tool');
  mkdirSync(path, { recursive: true });
  const partial = run(check);
  assert.equal(partial.code, 2);
  assert.match(partial.out, /folder-mismatches=1/);
  assert.match(partial.out, /over-budget=false/);
  assert.match(partial.stderr, /project-2/);
  assert.match(partial.markdown, /project-2/);
  assert.equal(run({ ...check, 'INPUT_EXPECT-FOLDER': 'absent' }).code, 2);
  const missing = run({ ...check, INPUT_PACKAGE: 'missing', 'INPUT_EXPECT-FOLDER': 'absent' });
  assert.equal(missing.code, 0);
  assert.match(missing.out, /folder-mismatches=0/);
  writeFileSync(join(path, 'index.js'), 'example');
  const both = run({ ...check, 'INPUT_MAX-UNIQUE-FILE-BYTES': '0' });
  assert.equal(both.code, 2);
  assert.match(both.out, /folder-mismatches=1/);
  assert.match(both.out, /over-budget=true/);
  for (const options of [{ INPUT_PACKAGE: '' }, { 'INPUT_EXPECT-FOLDER': 'present\nprivate' }]) {
    const invalid = run({ ...check, ...options });
    assert.equal(invalid.code, 1);
    assert.equal(invalid.out + invalid.markdown, '');
    assert.match(invalid.stderr, /expect-folder/);
  }
});

test('a filtered action measures a single installed package without reading contents or exposing its name', t => {
  const { workspace, run } = setup(t);
  const modules = join(workspace, 'private web', 'node_modules', '@private', 'lib');
  mkdirSync(modules, { recursive: true });
  writeFileSync(join(modules, 'index.js'), 'exactly');
  linkSync(join(modules, 'index.js'), join(modules, 'alias.js'));
  const options = { INPUT_PACKAGE: '@private/lib', 'INPUT_LINKS-ONLY': 'true', 'INPUT_MAX-UNIQUE-FILE-BYTES': '7' };
  const within = run(options);
  assert.equal(within.code, 0, within.stderr);
  assert.match(within.out, /matched-folders=1\nlogical-bytes=14\nunique-file-bytes=7\nhardlink-reuse-bytes=7/);
  assert.match(within.out, /duplicate-bytes=\nover-budget=false/);
  assert.match(within.markdown, /Not measured/);
  assert.match(within.markdown, /Within budget/);
  const over = run({ ...options, 'INPUT_MAX-UNIQUE-FILE-BYTES': '0' });
  assert.equal(over.code, 2);
  assert.match(over.out, /over-budget=true/);
  assert.match(over.markdown, /Unique file IDs \| 7 \| 0 \(exceeded\)/);
  const absent = run({ ...options, INPUT_PACKAGE: 'missing', 'INPUT_MAX-UNIQUE-FILE-BYTES': '0' });
  assert.equal(absent.code, 0);
  assert.match(absent.out, /matched-folders=0/);
  assert.match(absent.out, /unique-file-bytes=0/);
  const both = run({ 'INPUT_MAX-UNIQUE-FILE-BYTES': '1', 'INPUT_MAX-DUPLICATE-BYTES': '1' });
  assert.equal(both.code, 2);
  assert.equal(both.stderr.match(/::error::/g).length, 2);
});

test('project sharing lists only numbered projects and leaves global limits unchanged', t => {
  const { workspace, run } = setup(t);
  const options = { 'INPUT_PROJECT-SHARING': 'true', 'INPUT_LINKS-ONLY': 'true' };
  const both = run({ ...options, 'INPUT_MAX-UNIQUE-FILE-BYTES': '11' });
  assert.equal(both.code, 2);
  assert.match(both.out, /project-shared-files=1\nproject-shared-bytes=6\n/);
  assert.match(both.out, /unique-file-bytes=12\n/);
  assert.match(both.markdown, /\| project-1 \| 6 \| 6 \| 0 \|/);
  assert.match(both.markdown, /\| project-2 \| 12 \| 6 \| 6 \|/);
  assert.doesNotMatch(both.markdown, /project-3/);
  const single = run({ ...options, INPUT_PROJECTS: 'private web', 'INPUT_LINK-SCOPE': 'true' });
  assert.match(single.out, /project-shared-files=0\nproject-shared-bytes=0\n/);
  assert.match(single.out, /also-outside-bytes=6/);
  assert.match(single.markdown, /\| project-1 \| 6 \| 0 \| 6 \|/);
  const absent = run({ 'INPUT_PROJECT-SHARING': 'TRUE', INPUT_PACKAGE: 'private-missing' });
  assert.match(absent.markdown, /\| project-2 \| 0 \| 0 \| 0 \|/);
  const many = ['private web'];
  for (let i = 0; i < 49; i++) {
    const project = 'private-' + i;
    mkdirSync(join(workspace, project, 'node_modules'), { recursive: true });
    many.push(project);
  }
  many.push('apps/private api');
  const limited = run({ ...options, INPUT_PROJECTS: many.join('\n') });
  assert.equal(limited.code, 0);
  assert.match(limited.markdown, /\| project-50 \|/);
  assert.doesNotMatch(limited.markdown, /project-51/);
  assert.match(limited.markdown, /first 50 projects/);
  assert.match(limited.out, /projects=51\n/);
  assert.match(limited.out, /project-shared-files=1\nproject-shared-bytes=6\n/);
  const store = join(workspace, 'private store', 'v10');
  const hash = createHash('sha512').update('sample').digest('hex');
  const shard = join(store, 'files', hash.slice(0, 2));
  mkdirSync(shard, { recursive: true });
  mkdirSync(join(store, 'index'));
  writeFileSync(join(shard, hash.slice(2)), 'sample');
  const linked = join(store, 'files', 'linked');
  writeFileSync(linked, '1234');
  linkSync(linked, join(workspace, 'apps', 'private api', 'node_modules', 'private-link'));
  const more = run({
    INPUT_PROJECTS: many.join('\n'), 'INPUT_PROJECT-SHARING': 'true',
    'INPUT_INCLUDE-STORE': 'private store', 'INPUT_COMPARE-STORE': 'true',
  });
  assert.equal(more.code, 0, more.stderr);
  assert.doesNotMatch(more.markdown, /project-51|undefined/);
  assert.match(more.markdown, /\| Remaining projects · Only here \| 10 \| 4 \| 6 \|/);
  assert.match(more.markdown, /\| Shared across projects \| 6 \| 0 \| 6 \|/);
  assert.match(more.out, /store-copy-bytes=12/);
});

test('the Action reports store overlap without extending project limits or exposing store paths', t => {
  const { workspace, run } = setup(t);
  const name = 'private store';
  const store = join(workspace, name, 'v10');
  for (const folder of ['index', 'files']) mkdirSync(join(store, folder), { recursive: true });
  linkSync(join(workspace, 'private web', 'node_modules', 'private.js'), join(store, 'files', 'shared'));
  writeFileSync(join(store, 'index', 'private-index'), '12345');
  const options = {
    'INPUT_LINK-SCOPE': 'true', 'INPUT_INCLUDE-STORE': name, 'INPUT_MAX-UNIQUE-FILE-BYTES': '12', 'INPUT_LINKS-ONLY': 'true',
  };
  const result = run(options);
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.out, /within-scan-bytes=6\nalso-outside-bytes=6\nunknown-link-bytes=0/);
  assert.match(result.out, /store-unique-file-bytes=11\nstore-shared-bytes=6\ncombined-unique-file-bytes=17/);
  assert.match(result.markdown, /Also linked elsewhere \| 1 \| 6/);
  assert.match(result.markdown, /Combined \| 17/);
  assert.match(result.markdown, /Within budget/);
  const exact = run({ ...options, 'INPUT_MAX-COMBINED-BYTES': '17' });
  assert.equal(exact.code, 0);
  assert.equal(exact.out, result.out);
  assert.match(exact.markdown, /Projects and store \| 17 \| 17 \|/);
  const high = run({ 'INPUT_INCLUDE-STORE': name, 'INPUT_MAX-COMBINED-BYTES': '16' });
  assert.equal(high.code, 2);
  assert.match(high.markdown, /Projects and store \| 17 \| 16 \(exceeded\)/);
  assert.match(high.out, /combined-unique-file-bytes=17\nover-budget=true/);
  assert.match(high.stderr, /combined project and store bytes exceeded/);
  const scope = run({ 'INPUT_LINK-SCOPE': 'true' });
  assert.match(scope.out, /also-outside-bytes=6/);
  assert.doesNotMatch(scope.out, /store-/);
  const full = run({ 'INPUT_INCLUDE-STORE': name + '/v10' });
  assert.match(full.out, /combined-unique-file-bytes=17/);
  assert.doesNotMatch(full.out, /also-outside-bytes/);
  const missing = run({ ...options, INPUT_PACKAGE: 'private-absent' });
  assert.match(missing.out, /store-shared-bytes=0\ncombined-unique-file-bytes=11/);
  assert.match(missing.out, /matched-folders=0/);
  const outside = join(workspace, '..', 'private-external');
  mkdirSync(outside);
  symlinkSync(outside, join(workspace, 'private-alias'), process.platform === 'win32' ? 'junction' : 'dir');
  for (const path of ['.', '../private-external', 'private-alias', 'private web/node_modules',
    'private web', store, name + '\n' + name, name + '/..', 'C:/private', 'private-missing']) {
    const failed = run({ ...options, 'INPUT_INCLUDE-STORE': path });
    assert.equal(failed.code, 1);
    assert.equal(failed.out + failed.markdown, '');
  }
});

test('project rows separate store links and copies without counting shared files twice', t => {
  const { workspace, run } = setup(t);
  const name = 'private store';
  const root = join(workspace, name, 'v10');
  const address = createHash('sha512').update('sample').digest('hex');
  const shard = join(root, 'files', address.slice(0, 2));
  mkdirSync(shard, { recursive: true });
  mkdirSync(join(root, 'index'));
  linkSync(join(workspace, 'private web', 'node_modules', 'private.js'), join(shard, address.slice(2)));
  const options = { 'INPUT_PROJECT-SHARING': 'true', 'INPUT_INCLUDE-STORE': name };
  const links = run({ ...options, 'INPUT_LINKS-ONLY': 'true' });
  assert.equal(links.code, 0, links.stderr);
  assert.match(links.markdown, /Group \| Unique bytes \| Linked to store \|\n/);
  assert.match(links.markdown, /\| project-2 · Only here \| 6 \| 0 \|\n/);
  assert.match(links.markdown, /\| Shared across projects \| 6 \| 6 \|\n/);
  assert.doesNotMatch(links.markdown, /Separate matches|Remaining projects|undefined/);
  const compare = { ...options, 'INPUT_COMPARE-STORE': 'true', 'INPUT_MAX-STORE-COPY-BYTES': '5' };
  const both = run(compare);
  assert.equal(both.code, 2, both.stderr);
  assert.match(both.out, /store-copy-bytes=6\nover-budget=true/);
  assert.match(both.markdown, /\| project-1 · Only here \| 0 \| 0 \| 0 \|/);
  assert.match(both.markdown, /\| project-2 · Only here \| 6 \| 0 \| 6 \|/);
  assert.match(both.markdown, /\| Shared across projects \| 6 \| 6 \| 0 \|/);
  assert.doesNotMatch(both.markdown, /Remaining projects|undefined|[a-f0-9]{40}/);
});

test('targeted store checks verify matches without a store size or path disclosure', t => {
  const { workspace, run } = setup(t);
  const store = 'private store';
  const root = join(workspace, store, 'v10');
  const digest = createHash('sha512').update('sample').digest('hex');
  const shard = join(root, 'files', digest.slice(0, 2));
  mkdirSync(shard, { recursive: true });
  mkdirSync(join(root, 'index'));
  writeFileSync(join(root, 'index', 'ignore'), 'privately stored');
  writeFileSync(join(shard, 'unrelated'), 'sample');
  linkSync(join(workspace, 'private web', 'node_modules', 'private.js'), join(shard, digest.slice(2)));
  const options = {
    'INPUT_LOOKUP-STORE': store, 'INPUT_PROJECT-SHARING': 'true', 'INPUT_LINK-SCOPE': 'true',
    'INPUT_MAX-STORE-COPY-BYTES': '6',
  };
  const check = run(options);
  assert.equal(check.code, 0, check.stderr);
  assert.match(check.out, /store-lookup-addresses=1\nstore-lookup-files=1\nstore-shared-bytes=6/);
  assert.match(check.out, /store-copy-files=1\nstore-copy-bytes=6\nover-budget=false/);
  assert.doesNotMatch(check.out, /combined-unique-file-bytes|store-unique-file-bytes/);
  assert.match(check.markdown, /Targeted pnpm lookup/);
  assert.match(check.markdown, /Links for files seen in only one project/);
  assert.match(check.markdown, /\| project-2 \| 6 \| 0 \| 0 \|/);
  assert.match(check.markdown, /\| project-2 · Only here \| 6 \| 0 \| 6 \|/);
  assert.match(check.markdown, /\| Shared across projects \| 6 \| 6 \| 0 \|/);
  assert.doesNotMatch(check.markdown, /undefined|[a-f0-9]{40}|Projects and selected pnpm store/);
  const over = run({ ...options, 'INPUT_LOOKUP-STORE': store + '/v10', 'INPUT_MAX-STORE-COPY-BYTES': '5' });
  assert.equal(over.code, 2);
  assert.match(over.out, /over-budget=true/);
  assert.match(over.markdown, /5 \(exceeded\)/);
  const missing = run({ ...options, INPUT_PACKAGE: 'private-absent' });
  assert.equal(missing.code, 0);
  assert.match(missing.out, /store-lookup-addresses=0\nstore-lookup-files=0\nstore-shared-bytes=0/);
  for (const bad of [{ 'INPUT_LINKS-ONLY': 'true' }, { 'INPUT_COMPARE-STORE': 'true' },
    { 'INPUT_INCLUDE-STORE': store }, { 'INPUT_MAX-COMBINED-BYTES': '9' },
    ...['.', '../private', 'private web', '/private', 'private web/node_modules', store + '\n' + store]
      .map(value => ({ 'INPUT_LOOKUP-STORE': value }))]) {
    const invalid = run({ ...options, ...bad });
    assert.equal(invalid.code, 1);
    assert.equal(invalid.out + invalid.markdown, '');
  }
});

test('store copy limits require content comparison and count each separate project file once', t => {
  const { workspace, run } = setup(t);
  const name = 'private store';
  const root = join(workspace, name, 'v10');
  const address = createHash('sha512').update('sample').digest('hex');
  const shard = join(root, 'files', address.slice(0, 2));
  mkdirSync(shard, { recursive: true });
  mkdirSync(join(root, 'index'));
  for (const suffix of ['', '-exec']) writeFileSync(join(shard, address.slice(2) + suffix), 'sample');
  const base = { 'INPUT_INCLUDE-STORE': name };
  const off = run(base);
  assert.equal(off.code, 0, off.stderr);
  assert.doesNotMatch(off.out + off.markdown, /store-copy|Separate project copies/);
  const compare = { ...base, 'INPUT_COMPARE-STORE': 'true' };
  const report = run(compare);
  assert.equal(report.code, 0, report.stderr);
  assert.match(report.markdown, /Report only/);
  assert.doesNotMatch(report.markdown, /Store matches by project/);
  const exact = run({ ...compare, 'INPUT_MAX-STORE-COPY-BYTES': '12' });
  assert.equal(exact.code, 0, exact.stderr);
  assert.match(exact.out, /duplicate-bytes=6\n/);
  assert.match(exact.out, /store-copy-files=2\nstore-copy-bytes=12\nover-budget=false/);
  assert.match(exact.markdown, /Separate project copies matching the store \(2\) \| 12 \| 12 \|/);
  assert.doesNotMatch(exact.out + exact.markdown, /[a-f0-9]{40}/);
  const strict = { ...compare, 'INPUT_MAX-STORE-COPY-BYTES': '0' };
  const over = run(strict);
  assert.equal(over.code, 2, over.stderr);
  assert.match(over.out, /store-copy-bytes=12\nover-budget=true/);
  assert.match(over.stderr, /copy bytes exceeded the limit of 0/);
  assert.match(over.markdown, /0 \(exceeded\)/);
  const none = run({ ...strict, INPUT_PACKAGE: 'private-absent' });
  assert.equal(none.code, 0, none.stderr);
  assert.match(none.out, /store-copy-files=0\nstore-copy-bytes=0\nover-budget=false/);
  for (const overrides of [
    { 'INPUT_INCLUDE-STORE': '' }, { 'INPUT_LINKS-ONLY': 'true' }, { 'INPUT_COMPARE-STORE': 'false' },
    { 'INPUT_COMPARE-STORE': 'private-value' }, { 'INPUT_MAX-STORE-COPY-BYTES': 'private-value' },
  ]) {
    const invalid = run({ ...strict, ...overrides });
    assert.equal(invalid.code, 1);
    assert.equal(invalid.out + invalid.markdown, '');
  }
});

test('GitHub Action refuses paths outside the checkout, redirected inputs and unsafe output files', t => {
  const { workspace, run } = setup(t);
  const outside = join(workspace, '..', 'private-outside');
  mkdirSync(join(outside, 'node_modules'), { recursive: true });
  symlinkSync(outside, join(workspace, 'alias'), process.platform === 'win32' ? 'junction' : 'dir');
  for (const input of ['', '../private-outside', 'alias', 'private-missing', outside, 'C:/absolute', 'apps']) {
    const result = run({ INPUT_PROJECTS: input });
    assert.equal(result.code, 1);
    assert.equal(result.out, '');
    assert.equal(result.markdown, '');
  }
  assert.equal(run({ 'INPUT_MAX-DUPLICATE-BYTES': '2.5' }).code, 1);
  for (const input of [
    { INPUT_PACKAGE: '@private/thing@1' }, { INPUT_PACKAGE: 'private\nforged=1' },
    { 'INPUT_MAX-COMBINED-BYTES': '0' }, { 'INPUT_MAX-COMBINED-BYTES': '10MB', 'INPUT_INCLUDE-STORE': '.' },
    { 'INPUT_MAX-UNIQUE-FILE-BYTES': '-3' }, { 'INPUT_LINKS-ONLY': 'auto' },
    { 'INPUT_LINK-SCOPE': 'yes' }, { 'INPUT_PROJECT-SHARING': 'yes' },
    { 'INPUT_LINKS-ONLY': 'true', 'INPUT_MAX-DUPLICATE-BYTES': '0' },
  ]) {
    const invalid = run(input);
    assert.equal(invalid.code, 1);
    assert.equal(invalid.out, '');
    assert.equal(invalid.markdown, '');
  }
  const existing = join(workspace, 'notes.md');
  writeFileSync(existing, 'preserve');
  assert.equal(run({ GITHUB_OUTPUT: existing }).code, 1);
  const [short] = shortPaths(workspace);
  if (short && relative(short, workspace)) {
    assert.equal(run({ GITHUB_OUTPUT: join(short, 'notes.md') }).code, 1);
    assert.equal(run({ GITHUB_WORKSPACE: short, GITHUB_OUTPUT: existing }).code, 1);
  }
  assert.equal(readFileSync(existing, 'utf8'), 'preserve');
});

test('per-package limits expose numeric peaks and unassigned bytes without disclosing names', t => {
  const { workspace, run } = setup(t);
  for (const name of ['private web', 'apps/private api']) {
    const dir = join(workspace, name, 'node_modules', '@private', 'tool');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'one'), 'copy');
  }
  const large = join(workspace, 'private web', 'node_modules', 'private-large');
  mkdirSync(large);
  writeFileSync(join(large, 'data'), '0123456789');
  linkSync(join(large, 'data'), join(large, 'hardlink'));
  const size = 'INPUT_MAX-PACKAGE-BYTES', extra = 'INPUT_MAX-PACKAGE-DUPLICATE-BYTES';
  const ok = run({ [size]: '10', [extra]: '4' });
  assert.equal(ok.code, 0, ok.stderr);
  assert.match(ok.out, /^largest-package-bytes=10$/m);
  assert.match(ok.out, /^largest-package-duplicate-bytes=4$/m);
  assert.match(ok.out, /^unattributed-file-bytes=12$/m);
  assert.match(ok.out, /^unattributed-duplicate-bytes=6$/m);
  assert.match(ok.out, /^over-budget=false$/m);
  const over = run({ [size]: '9', [extra]: '3' });
  assert.equal(over.code, 2);
  assert.equal(over.out, ok.out.replace('over-budget=false', 'over-budget=true'));
  assert.match(over.markdown, /Largest package by file ID \| 10 \| 9 \(exceeded\)/);
  assert.match(over.markdown, /Most extra bytes in one package \| 4 \| 3 \(exceeded\)/);
  assert.match(over.markdown, /Bytes without one owner/);
  assert.equal((over.stderr.match(/::error::/g) ?? []).length, 2);
  const quick = run({ [size]: '10', 'INPUT_LINKS-ONLY': 'true' });
  assert.equal(quick.code, 0);
  assert.match(quick.out, /^largest-package-bytes=10$/m);
  assert.doesNotMatch(quick.out, /package-duplicate|unattributed-duplicate/);
  const full = run({ [extra]: '4', 'INPUT_MAX-DUPLICATE-BYTES': '9' });
  assert.equal(full.code, 2);
  assert.match(full.out, /^duplicate-bytes=10$/m);
  assert.match(full.out, /^largest-package-duplicate-bytes=4$/m);
  assert.doesNotMatch(full.out, /largest-package-bytes|unattributed-file/);
  for (const invalid of [
    { [size]: '1.5' }, { [extra]: '-2' }, { [size]: '0', INPUT_PACKAGE: 'private-large' },
    { [extra]: '10', INPUT_PACKAGE: '@private/tool' }, { [extra]: '0', 'INPUT_LINKS-ONLY': 'true' },
  ]) {
    const result = run(invalid);
    assert.equal(result.code, 1);
    assert.equal(result.out + result.markdown, '');
  }
});
