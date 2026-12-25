import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, readFile, realpath, rename, stat, symlink, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { fixtureRegistry } from './fixture-registry.mjs';
import { isolatedEnvironment } from '../src/engine/isolated-environment.mjs';
import { createScratch } from '../src/scratch.mjs';

const execute = promisify(execFile);
const cli = fileURLToPath(new URL('../bin/n27.mjs', import.meta.url));
const { path: scratch, cleanup } = createScratch('n27-smoke-');
let env;
async function run(cwd, args, settings = env) {
  const result = await execute(process.execPath, args, { cwd, env: settings, timeout: 90000, windowsHide: true });
  return result.stdout.trim();
}

const work = join(scratch, 'work');
const [a, b, c, local] = ['a', 'b', 'c', 'b/custom'].map(d => join(work, d));
const manifest = (dir, spec) => writeFile(join(dir, 'package.json'), JSON.stringify(spec));
const modules = String.raw`
  const { createRequire } = require('node:module');
  const nested = createRequire(require.resolve('n27-fixture-odd'));
  function tryLocal() {
    try { return require('n27-local-fixture'); }
    catch (err) { if (err.code === 'MODULE_NOT_FOUND') return null; throw err; }
  }
  console.log(JSON.stringify({
    nested: nested('n27-fixture-number/package.json').version,
    root: require('n27-fixture-number/package.json').version,
    odd: require('n27-fixture-odd')(3), file: nested.resolve('n27-fixture-number'), custom: tryLocal(),
  }));`;
const readModules = async dir => JSON.parse(await run(dir, ['-e', modules]));

async function installLauncher(agent, scope) {
  await run(scratch, [cli, 'skill', 'install', '--agent', agent, '--apply']);
  const status = await run(scratch, [cli, 'skill', 'status', '--agent', agent, '--json']);
  assert.deepEqual(JSON.parse(status), { agent, status: 'ready' });
  return join(env.HOME, scope, 'skills', 'n27', 'scripts', 'n27.mjs');
}

async function checkAgentScan(launcher, expected) {
  // The archived runtime also has dependencies. Exclude it on every pass.
  const permission = process.allowedNodeEnvironmentFlags.has('--permission') ? '--permission' : '--experimental-permission';
  async function scan(...flags) {
    const output = await run(scratch, [
      permission, '--allow-fs-read=*', launcher, 'scan', './work', '--summary', '--json',
      ...flags, '--exclude', 'archive',
    ]);
    assert.doesNotMatch(output, /n27-smoke-|n27-fixture|smoke-project|archive|127\.0\.0\.1|https?:/);
    const report = JSON.parse(output);
    assert.equal(report.partial, false);
    assert(report.skipped.excluded >= 1);
    // b/custom is a local package with a manifest and no installation.
    assert.equal(report.summary.discovered, expected.projects.length + 1);
    assert.equal(report.summary.missing, 1);
    assert.equal(report.installed, expected.projects.length);
    assert.deepEqual(report.projects, []);
    return report;
  }
  const inventory = await scan();
  assert.equal(inventory.mode, 'discover');
  const report = await scan('--measure', '--largest-packages', '5');
  assert.equal(report.mode, 'measure');
  assert(report.totals.largestPackages.length > 0);
  assert.equal(report.totals.sameVolumeDuplicateBytes, null);
  assert.equal(report.totals.uniqueFileBytes, expected.uniqueFileBytes);
  assert.equal(report.totals.sharedAcrossProjects.bytes, expected.sharedAcrossProjects.bytes);
  const compare = ['--duplicates', '--top-packages', '5', '--max-read-bytes'];
  const copies = await scan(...compare, '67108864');
  assert.equal(copies.mode, 'duplicates');
  assert.equal(copies.totals.sameVolumeDuplicateBytes, expected.sameVolumeDuplicateBytes);
  assert.equal(copies.totals.sharedAcrossProjects.bytes, expected.sharedAcrossProjects.bytes);
  assert(copies.totals.topPackages.some(row => BigInt(row.duplicateBytes) > 0n));
  await assert.rejects(scan(...compare, '0'), error => {
    assert.equal(error.code, 1);
    assert.equal(error.stdout, '');
    assert.match(error.stderr, /--max-read-bytes/);
    assert.doesNotMatch(error.stderr, /n27-smoke-|n27-fixture|archive/);
    return true;
  });
}

async function checkFirstLock() {
  // Empty store and metadata cache. Resolve both versions before a
  // production install, then check which archives were actually fetched.
  const spec = {
    name: 'lock-sample', private: true,
    dependencies: { 'n27-fixture-odd': '3.0.1' },
    devDependencies: { 'n27-fixture-number': '7.0.0' },
  };
  const settings = { ...env, N27_STORE_DIR: join(scratch, 'lock-store'), npm_config_cache_dir: join(scratch, 'lock-cache') };
  const [fresh, replay] = ['fresh', 'offline'].map(name => join(scratch, 'first lock', name));
  for (const root of [fresh, replay]) {
    await mkdir(root, { recursive: true });
    await manifest(root, spec);
  }
  const locked = root => readFile(join(root, 'pnpm-lock.yaml'), 'utf8');
  const noTree = root => assert.rejects(stat(join(root, 'node_modules')), { code: 'ENOENT' });
  const prior = source.requests();
  await assert.rejects(run(fresh, [cli, 'lock', '--offline'], settings));
  assert.equal(source.requests(), prior);
  await noTree(fresh);
  await assert.rejects(locked(fresh), { code: 'ENOENT' });
  await run(fresh, [cli, 'lock'], settings);
  assert(source.requests() > prior);
  const lock = await locked(fresh);
  assert.match(lock, /n27-fixture-number@7\.0\.0/);
  assert.match(lock, /n27-fixture-number@6\.0\.0/);
  assert.match(lock, /n27-fixture-odd@3\.0\.1/);
  await noTree(fresh);
  assert.deepEqual(source.archives(), []);
  const metadataReads = source.requests();
  await run(replay, [cli, 'lock', '--offline'], settings);
  assert.equal(source.requests(), metadataReads, 'An offline lock contacted the registry');
  assert.equal(await locked(replay), lock);
  await noTree(replay);
  await run(fresh, [cli, 'install', '--prod'], settings);
  assert.deepEqual(source.archives(), ['/n27-fixture-number-6.0.0.tgz', '/n27-fixture-odd-3.0.1.tgz']);
  assert.equal(await run(fresh, ['-p', "require('n27-fixture-odd')(3)"]), 'true');
  await assert.rejects(stat(join(fresh, 'node_modules', 'n27-fixture-number')), { code: 'ENOENT' });
  assert.equal(await locked(fresh), lock);
  assert.equal(await readFile(join(fresh, 'package.json'), 'utf8'), JSON.stringify(spec));
  console.log('First lock resolved three versions with zero archive requests. Production downloaded only two runtime archives.');
}

async function checkOptionalSelection() {
  // Version 6 is also a dependency of the optional package. Omitting its
  // optional parent must leave the direct, required package available.
  const spec = {
    name: 'optional-sample', private: true,
    dependencies: { 'n27-fixture-number': '6.0.0' },
    devDependencies: { tools: 'npm:n27-fixture-number@7.0.0' },
    optionalDependencies: { 'n27-fixture-odd': '3.0.1' },
  };
  const [seed, dev, prod] = ['seed', 'development', 'runtime'].map(d => join(scratch, 'optional', d));
  for (const root of [seed, dev, prod]) {
    await mkdir(root, { recursive: true });
    await manifest(root, spec);
    await writeFile(join(root, '.npmrc'), 'optional=true\n');
  }
  const locked = root => readFile(join(root, 'pnpm-lock.yaml'), 'utf8');
  const measure = async root => JSON.parse(await run(root, [
    cli, 'audit', '--package', 'n27-fixture-odd', '--links-only', '--json', '--redact',
  ]));
  await run(seed, [cli, 'install']);
  const prior = source.requests();
  const lock = await locked(seed);
  assert.equal(await run(seed, ['-p', "require('n27-fixture-odd')(3)"]), 'true');
  const before = await measure(seed);
  assert(BigInt(before.uniqueFileBytes) > 0n);
  for (const root of [dev, prod]) {
    const flags = root === prod ? ['--prod', '--no-optional'] : ['--no-optional'];
    await writeFile(join(root, 'pnpm-lock.yaml'), lock);
    const check = async () => JSON.parse(await run(root, [cli, 'doctor', ...flags, '--redact', '--json']));
    assert.equal((await check()).omitOptional, true);
    await run(root, [cli, 'install', '--offline', ...flags]);
    // Reinstall with no filter flags and an .npmrc that enables optionals.
    await run(root, [cli, 'install', '--offline', '--frozen-lockfile']);
    assert.deepEqual((await check()).projects[0].included,
      { dependencies: true, devDependencies: root === dev, optionalDependencies: false });
    assert.equal((await measure(root)).matchedFolders, 0);
    assert.equal(await run(root, ['-p', "require('n27-fixture-number')(42)"]), 'true');
    if (root === dev) assert.equal(await run(root, ['-p', "require('tools/package.json').version"]), '7.0.0');
    else await assert.rejects(stat(join(root, 'node_modules', 'tools')), { code: 'ENOENT' });
    await assert.rejects(run(root, [cli, 'add', '-O', 'n27-fixture-odd@3.0.1', '--offline']), /excludes optionalDependencies/);
    assert.equal(await locked(root), lock);
    assert.equal(await readFile(join(root, 'package.json'), 'utf8'), JSON.stringify(spec));
    assert.equal(await readFile(join(root, '.npmrc'), 'utf8'), 'optional=true\n');
  }
  // The isolated runtime ignores project preferences and does not copy
  // credentials or build files. Test both ways to select the warm store.
  await writeFile(join(seed, '.env'), 'private-test');
  await writeFile(join(seed, '.npmrc'), 'only=dev\noptional=false\nstore-dir=' +
    env.N27_STORE_DIR.replaceAll('\\', '/') + '\n');
  for (const omit of [true, false]) {
    const stage = join(scratch, 'optional', omit ? 'minimal runtime' : 'full runtime');
    await run(seed, [cli, 'runtime', stage, ...(omit ? ['--no-optional', '--import-method', 'hardlink'] : [])],
      omit ? env : { ...env, N27_STORE_DIR: '' });
    for (const name of ['.env', '.npmrc', 'node_modules/tools', '.n27-migration.lock']) {
      await assert.rejects(stat(join(stage, name)), { code: 'ENOENT' });
    }
    assert.equal(await run(stage, ['-p', "require('n27-fixture-number')(42)"]), 'true');
    const readiness = JSON.parse(await run(stage, [cli, 'doctor', '--installed', '--prod', '--json', '--redact']));
    assert.equal(readiness.projects[0].direct.verified, 1);
    if (omit) assert.equal((await measure(stage)).matchedFolders, 0);
    else assert.equal(await run(stage, ['-p', "require('n27-fixture-odd')(3)"]), 'true');
    assert.equal(await locked(stage), lock);
    assert.equal(await readFile(join(stage, 'package.json'), 'utf8'), JSON.stringify(spec));
  }
  const cold = join(scratch, 'cold');
  const partial = join(scratch, 'incomplete runtime');
  for (const name of ['files', 'index']) await mkdir(join(cold, 'v10', name), { recursive: true });
  await assert.rejects(run(seed, [cli, 'runtime', partial], { ...env, N27_STORE_DIR: cold }), err =>
    /missing from the offline store/.test(err.stderr) && !/127\.0\.0\.1|n27-smoke-/.test(err.stderr));
  assert((await stat(join(partial, '.n27-migration.lock'))).isFile());
  assert.equal(await locked(seed), lock);
  assert.equal(await readFile(join(seed, '.env'), 'utf8'), 'private-test');
  assert.deepEqual(await measure(seed), before);
  assert.equal(source.requests(), prior, 'An offline dependency selection contacted the registry');
  console.log('Optional package omitted from both frozen copies. A shared required dependency still ran.');
}

let source;
try {
  env = isolatedEnvironment(scratch);
  source = await fixtureRegistry(scratch, env);
  // Only enable online resolution after the loopback registry is ready.
  env.npm_config_registry = source.registry;
  delete env.npm_config_offline;
  // Use the two managed launchers with one isolated home and store.
  assert.equal(await run(scratch, ['-p', 'require("node:os").homedir()']), env.HOME);
  const codex = await installLauncher('codex', '.agents');
  const claude = await installLauncher('claude', '.claude');
  await checkFirstLock();
  for (const p of [a, b, c, local]) await mkdir(p, { recursive: true });
  const config = p => 'package-import-method=' + (p === b ? 'hardlink' : 'copy') + '\n';
  for (const p of [a, b, c]) {
    await manifest(p, {
      name: 'smoke-project', private: true,
      dependencies: {
        'n27-fixture-odd': '3.0.1', 'n27-fixture-number': p === b ? '6.0.0' : '7.0.0',
        '@fixture/num': 'npm:n27-fixture-number@6.0.0',
      },
    });
    await writeFile(join(p, '.npmrc'), config(p));
  }
  await manifest(local, { name: 'n27-local-fixture', version: '1.0.0', scripts: { postinstall: 'node make-marker.cjs' } });
  await writeFile(join(local, 'index.js'), 'module.exports = 42;');
  await writeFile(join(local, 'make-marker.cjs'), "require('node:fs').writeFileSync('SCRIPT_RAN','unwanted')");

  // Check both explicit method precedence over project configuration and
  // the unchanged default when the caller omits the method.
  await run(a, [codex, 'doctor', '--redact']);
  const firstReuse = await run(a, [codex, 'install', '--import-method', 'hardlink', '--report-reuse']);
  await run(a, [codex, 'doctor', '--installed', '--redact']);
  source.verify();
  const lock = await readFile(join(a, 'pnpm-lock.yaml'), 'utf8');
  await writeFile(join(c, 'pnpm-lock.yaml'), lock);
  const requests = source.requests();
  const stage = join(work, 'archive');
  const sizes = await run(a, [cli, 'runtime', stage, '--import-method', 'hardlink', '--report-size']);
  const pair = JSON.parse(await run(a, [
    cli, 'audit', '--links-only', '--project-sharing', '--json', '--redact', a, stage,
  ]));
  assert(BigInt(pair.sharedAcrossProjects.bytes) > 0n);
  assert(sizes.includes('Shared by build and runtime: ' + pair.sharedAcrossProjects.bytes + ' B'));
  assert(sizes.includes('Runtime only: ' + pair.projects[1].sharing.onlyHereBytes + ' B'));
  assert(sizes.includes('Combined: ' + pair.uniqueFileBytes + ' B'));
  assert(!sizes.includes(stage) && !sizes.includes(scratch));
  const staged = await readModules(stage);
  assert.deepEqual([staged.nested, staged.root, staged.odd], ['6.0.0', '7.0.0', true]);
  assert.equal(await run(stage, ['-p', "require('@fixture/num/package.json').version"]), '6.0.0');
  assert.equal(source.requests(), requests, 'The runtime contacted the project registry');
  const demo = await run(a, [claude, 'demo'], { ...env, N27_LANG: 'zh_CN' });
  assert.match(demo, /离线演示/);
  assert.match(demo, /硬链接/);
  assert.equal(source.requests(), requests, 'The demo contacted the project registry');
  assert.equal(await readFile(join(a, 'pnpm-lock.yaml'), 'utf8'), lock);
  const secondReuse = await run(c, [claude, 'install', '--offline', '--frozen-lockfile', '--import-method=hardlink', '--report-reuse']);
  await run(c, [claude, 'doctor', '--installed', '--redact']);
  const agentReport = JSON.parse(await run(c, [
    claude, 'audit', '--lookup-store', env.N27_STORE_DIR, '--package', 'n27-fixture-odd',
    '--redact', '--json', '--project-sharing', a, c,
  ]));
  assert(BigInt(agentReport.sharedAcrossProjects.bytes) > 0n);
  assert.equal(agentReport.sharedAcrossProjects.bytes, agentReport.storeLookup.sharedBytes);
  for (const [agent, root, output] of [[codex, a, firstReuse], [claude, c, secondReuse]]) {
    const tree = JSON.parse(await run(root, [
      agent, 'audit', '--include-store', env.N27_STORE_DIR, '--links-only', '--redact', '--json',
    ]));
    assert(BigInt(tree.store.sharedBytes) >= BigInt(agentReport.storeLookup.sharedBytes));
    const summary = output.slice(output.lastIndexOf('N27 reuse'));
    assert(summary.includes('Linked to the store: ' + tree.store.sharedBytes + ' B'), summary);
    assert.match(summary, /Separate files matching the store: 0 B/);
    assert.doesNotMatch(summary, /n27-smoke-|n27-fixture|127\.0\.0\.1|https?:/);
  }
  assert.equal(agentReport.storeLookup.separateCopies.bytes, '0');
  console.log('Codex and Claude Code launchers shared ' + agentReport.storeLookup.sharedBytes + ' package bytes without extra copies.');
  assert.equal(source.requests(), requests, 'An offline install contacted the registry');
  assert.equal(await readFile(join(c, 'pnpm-lock.yaml'), 'utf8'), lock);
  await run(b, [cli, 'install']);
  const added = await run(b, [cli, 'add', 'file:./custom', '--import-method', 'hardlink', '--report-reuse']);
  assert.match(added, /N27 reuse · \d+ B[^\n]* by file ID/);
  for (const p of [a, b, c]) assert.equal(await readFile(join(p, '.npmrc'), 'utf8'), config(p));

  const out = await Promise.all([a, b, c].map(readModules));
  assert.deepEqual(out.map(x => [x.nested, x.root, x.odd, x.custom]), [
    ['6.0.0', '7.0.0', true, null], ['6.0.0', '6.0.0', true, 42], ['6.0.0', '7.0.0', true, null],
  ]);
  const files = await Promise.all([...out, staged].map(x => realpath(x.file).then(p => stat(p, { bigint: true }))));
  assert(files[0].ino > 0n);
  for (const s of files) {
    assert.equal(s.dev, files[0].dev);
    assert.equal(s.ino, files[0].ino);
  }
  const installedLocal = await run(b, ['-p', "require('node:path').dirname(require.resolve('n27-local-fixture'))"]);
  await assert.rejects(stat(join(installedLocal, 'SCRIPT_RAN')), { code: 'ENOENT' });
  // Identical independent files exercise the hash limit even if pnpm links all packages.
  for (const root of [a, c]) {
    const dir = join(root, 'node_modules', 'n27-fixture-copy');
    await mkdir(dir);
    await writeFile(join(dir, 'data'), 'independent copy', { flag: 'wx' });
  }
  const audit = JSON.parse(await run(a, [cli, 'audit', '--project-sharing', '--json', a, b, c]));
  assert(BigInt(audit.hardlinkReuseBytes) > 0n);
  const measured = JSON.parse(await run(a, [
    cli, 'audit', '--links-only', '--project-sharing', '--include-store', join(scratch, 'store'), '--json', '--redact', a, b, c,
  ]));
  assert.equal(measured.uniqueFileBytes, audit.uniqueFileBytes);
  const beforeScans = source.requests();
  for (const launcher of [codex, claude]) await checkAgentScan(launcher, audit);
  assert.equal(source.requests(), beforeScans, 'A read-only scan contacted the registry');
  console.log('Both launchers excluded the archive, matched the three-project audit and stopped at the read limit.');
  // Project-only counts must agree between the two scans. The second
  // scan also partitions file-ID matches with the explicitly selected store.
  const { storeSharedBytes, ...common } = measured.sharedAcrossProjects;
  assert.deepEqual(common, audit.sharedAcrossProjects);
  assert.equal(storeSharedBytes, common.bytes);
  let storeOverlap = BigInt(storeSharedBytes);
  assert.equal(measured.projects.length, audit.projects.length);
  for (const [i, p] of measured.projects.entries()) {
    const { onlyHereStoreSharedBytes, ...project } = p.sharing;
    assert.deepEqual(project, audit.projects[i].sharing);
    assert(BigInt(onlyHereStoreSharedBytes) <= BigInt(project.onlyHereBytes));
    storeOverlap += BigInt(onlyHereStoreSharedBytes);
  }
  assert.equal(String(storeOverlap), measured.store.sharedBytes);
  assert(BigInt(measured.sharedAcrossProjects.bytes) > 0n);
  assert(measured.projects.every(p => BigInt(p.sharing.sharedBytes) > 0n));
  assert.equal(measured.projects.reduce((n, p) => n + BigInt(p.sharing.onlyHereBytes),
    BigInt(measured.sharedAcrossProjects.bytes)), BigInt(measured.uniqueFileBytes));
  assert(BigInt(measured.store.sharedBytes) > 0n);
  assert.equal(BigInt(measured.store.combinedUniqueFileBytes),
    BigInt(measured.uniqueFileBytes) + BigInt(measured.store.uniqueFileBytes) - BigInt(measured.store.sharedBytes));
  const refs = async (...args) => JSON.parse(await run(a, [cli, 'refs', '--json', ...args]));
  const references = await refs('--package', 'n27-fixture-number', a, b);
  assert.equal(references.cleanupSafe, false);
  assert.deepEqual(references.packages.map(p => p.version), ['6.0.0', '7.0.0']);
  const [six, seven] = references.packages;
  assert(six.projects.some(p => p.kinds.includes('transitive') && p.verified));
  assert(seven.projects.some(p => p.kinds.includes('direct') && p.verified));
  assert.equal(seven.projects.length, 1);
  const alias = await refs('--package', '@fixture/num', a);
  assert.deepEqual(alias.packages.map(p => [p.name, p.version]), [['n27-fixture-number', '6.0.0']]);
  assert.equal(alias.packages[0].projects[0].verified, true);
  const explained = await refs('--why', 'n27-fixture-number', '--multiple-versions', a);
  assert.deepEqual(explained.packages.map(p => p.projects[0].via), [[
    { section: 'dependencies', names: ['@fixture/num'], omitted: 0 },
    { section: 'dependencies', names: ['n27-fixture-odd', 'n27-fixture-number'], omitted: 0 },
  ], [{ section: 'dependencies', names: ['n27-fixture-number'], omitted: 0 }]]);
  const anonymous = await refs('--why', 'n27-fixture-number', '--redact', a);
  assert.doesNotMatch(JSON.stringify(anonymous), /fixture|n27-smoke|6\.0\.0|7\.0\.0/);
  const multiple = await refs('--multiple-versions', '--redact', '--children', work);
  assert.doesNotMatch(JSON.stringify(multiple), /n27-fixture|n27-smoke|6\.0\.0|7\.0\.0/);
  assert.equal(multiple.projects.length, 4); // a, b, c and the standalone runtime
  assert.equal(multiple.packages.length, 2);
  assert(multiple.packages.every(p => p.name === multiple.packages[0].name));
  await checkOptionalSelection();
  assert.equal(relative(work, await realpath(a)), 'a');
  await rename(a, join(scratch, 'a-moved'));
  assert.deepEqual(await readModules(stage), staged, 'The runtime depended on the build directory');
  const checked = await run(stage, [cli, 'doctor', '--installed', '--json', '--redact', b, c, stage]);
  assert.doesNotMatch(checked, /fixture|n27-smoke-/);
  assert.deepEqual(JSON.parse(checked).projects.map(p => p.direct.verified), [4, 3, 3]);
  await rename(join(stage, 'node_modules', '@fixture', 'num'), join(scratch, 'saved-alias'));
  await assert.rejects(run(stage, [cli, 'doctor', '--installed', '--json', '--redact']), err => {
    const entry = JSON.parse(err.stdout).projects[0];
    assert.deepEqual(entry.direct.problems, [{ reason: 'missing' }]);
    return err.code === 1 && entry.status === 'blocked';
  });
  const wrong = await realpath(join(stage, 'node_modules', 'n27-fixture-number'));
  await symlink(wrong, join(stage, 'node_modules', '@fixture', 'num'), process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(run(stage, [cli, 'doctor', '--installed', '--json', '--redact']), err => {
    const entry = JSON.parse(err.stdout).projects[0];
    assert.deepEqual(entry.direct.problems, [{ reason: 'version' }]);
    return err.code === 1 && entry.status === 'blocked';
  });
  const after = await readModules(b);
  assert.equal(after.odd, true);
  assert.equal(after.nested, '6.0.0');
  const relativeDepPath = relative(b, after.file);
  assert(!isAbsolute(relativeDepPath) && !relativeDepPath.startsWith('..' + sep) && relativeDepPath !== '..');
  console.log('Local registry, shared transitive files, version isolation, aliases and skipped install scripts passed.');
  console.log('The frozen offline install made zero requests. Project B still worked after moving project A.');
  console.log('Audited ' + audit.projects.length + ' projects. Hard-linked bytes: ' + audit.hardlinkReuseBytes);
} finally {
  await source?.close();
  cleanup();
}
