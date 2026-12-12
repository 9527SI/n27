import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, readFile, realpath, rename, stat, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { fixtureRegistry } from './fixture-registry.mjs';
import { fixtureEnvironment } from '../src/engine/fixture-environment.mjs';
import { createScratch } from '../src/scratch.mjs';

const execute = promisify(execFile);
const cli = fileURLToPath(new URL('../bin/n27.mjs', import.meta.url));
const { path: scratch, cleanup } = createScratch('n27-smoke-');
let env;
async function run(cwd, args, settings = env) {
  const result = await execute(process.execPath, args, { cwd, env: settings, timeout: 90000, windowsHide: true });
  return result.stdout.trim();
}

const [a, b, c, local] = ['a', 'b', 'c', 'b/custom'].map(d => join(scratch, d));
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
  assert.deepEqual(await measure(seed), before);
  assert.equal(source.requests(), prior, 'An offline dependency selection contacted the registry');
  console.log('Optional package omitted from both frozen copies. A shared required dependency still ran.');
}

let source;
try {
  env = fixtureEnvironment(scratch);
  source = await fixtureRegistry(scratch, env);
  // Only enable online resolution after the loopback registry is ready.
  env.npm_config_registry = source.registry;
  delete env.npm_config_offline;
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
  await run(a, [cli, 'install', '--import-method', 'hardlink']);
  source.verify();
  const lock = await readFile(join(a, 'pnpm-lock.yaml'), 'utf8');
  await writeFile(join(c, 'pnpm-lock.yaml'), lock);
  const requests = source.requests();
  const demo = await run(a, [cli, 'demo'], { ...env, N27_LANG: 'zh_CN' });
  assert.match(demo, /离线演示/);
  assert.match(demo, /硬链接/);
  assert.equal(source.requests(), requests, 'The demo contacted the project registry');
  assert.equal(await readFile(join(a, 'pnpm-lock.yaml'), 'utf8'), lock);
  await run(c, [cli, 'install', '--offline', '--frozen-lockfile', '--import-method=hardlink']);
  assert.equal(source.requests(), requests, 'An offline install contacted the registry');
  assert.equal(await readFile(join(c, 'pnpm-lock.yaml'), 'utf8'), lock);
  await run(b, [cli, 'install']);
  await run(b, [cli, 'add', 'file:./custom', '--import-method', 'hardlink']);
  for (const p of [a, b, c]) assert.equal(await readFile(join(p, '.npmrc'), 'utf8'), config(p));

  const out = await Promise.all([a, b, c].map(readModules));
  assert.deepEqual(out.map(x => [x.nested, x.root, x.odd, x.custom]), [
    ['6.0.0', '7.0.0', true, null], ['6.0.0', '6.0.0', true, 42], ['6.0.0', '7.0.0', true, null],
  ]);
  const files = await Promise.all(out.map(x => realpath(x.file).then(p => stat(p, { bigint: true }))));
  assert(files[0].ino > 0n);
  for (const s of files) {
    assert.equal(s.dev, files[0].dev);
    assert.equal(s.ino, files[0].ino);
  }
  const installedLocal = await run(b, ['-p', "require('node:path').dirname(require.resolve('n27-local-fixture'))"]);
  await assert.rejects(stat(join(installedLocal, 'SCRIPT_RAN')), { code: 'ENOENT' });
  const audit = JSON.parse(await run(a, [cli, 'audit', '--project-sharing', '--json', a, b, c]));
  assert(BigInt(audit.hardlinkReuseBytes) > 0n);
  const measured = JSON.parse(await run(a, [
    cli, 'audit', '--links-only', '--project-sharing', '--include-store', join(scratch, 'store'), '--json', '--redact', a, b, c,
  ]));
  assert.equal(measured.uniqueFileBytes, audit.uniqueFileBytes);
  assert.deepEqual(measured.sharedAcrossProjects, audit.sharedAcrossProjects);
  assert.deepEqual(measured.projects.map(p => p.sharing), audit.projects.map(p => p.sharing));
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
  const multiple = await refs('--multiple-versions', '--redact', '--children', scratch);
  assert.doesNotMatch(JSON.stringify(multiple), /n27-fixture|n27-smoke|6\.0\.0|7\.0\.0/);
  assert.equal(multiple.projects.length, 3);
  assert.equal(multiple.packages.length, 2);
  assert(multiple.packages.every(p => p.name === multiple.packages[0].name));
  await checkOptionalSelection();
  assert.equal(relative(scratch, await realpath(a)), 'a');
  await rename(a, join(scratch, 'a-moved'));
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
