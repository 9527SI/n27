import test from 'node:test';
import assert from 'node:assert/strict';
import { link, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseRefsArgs, printRefs, refs } from '../../src/refs/index.mjs';
import { manifestLimit } from '../../src/project.mjs';

async function installation(t) {
  const tmp = await realpath(tmpdir());
  const root = await mkdtemp(join(tmp, 'n27-refs-fixture-'));
  t.after(async () => {
    assert.match(relative(tmp, await realpath(root)), /^n27-refs-fixture-[a-z0-9]+$/i);
    await rm(root, { recursive: true, maxRetries: 3 });
  });
  const modules = join(root, 'node_modules');
  await mkdir(modules);
  await writeFile(join(modules, '.modules.yaml'), 'layoutVersion: 5\n');
  return { root, modules };
}

test('refs accepts BOM and the manifest size boundary, rejecting invalid UTF-8 or extra bytes', async t => {
  const { root, modules } = await installation(t);
  const dependencies = {};
  const limit = Number(manifestLimit);
  const json = (version = '1.0.0') => JSON.stringify({ name: 'lib', version, extra: '!' });
  const invalid = Buffer.from(json('4.0.0'));
  invalid[invalid.indexOf('!')] = 0xff;
  for (const [alias, version, body] of [
    ['bom', '1.0.0', '\ufeff' + json()],
    ['boundary', '1.0.0', json().padEnd(limit)],
    ['oversize', '2.0.0', json('2.0.0').padEnd(limit + 1)],
    ['broken', '3.0.0', '{'],
    ['invalid', '4.0.0', invalid],
    ['empty', '5.0.0', ''],
  ]) {
    const path = join(modules, alias);
    await mkdir(path);
    await writeFile(join(path, 'package.json'), body);
    dependencies[alias] = { path, version, from: 'lib' };
  }
  const list = path => [{ path, dependencies }];
  const report = await refs([root], null, list);
  assert.deepEqual(report.packages.map(p => p.projects[0].verified), [true, false, false, false, false]);
  assert.equal(report.warnings.length, 1);
  assert.equal((await refs([root], null, list, { multipleVersions: true })).packages.length, 0);
});

test('refs verifies internal aliases and hard-linked manifests without following external directories', async t => {
  const { root, modules } = await installation(t);
  const physical = join(modules, '.pnpm', 'lib', 'node_modules', 'lib');
  const outside = join(root, 'outside');
  const alias = join(modules, 'alias'), external = join(modules, 'external');
  await mkdir(physical, { recursive: true });
  await mkdir(outside);
  const content = '{"name":"lib","version":"2.0.0"}';
  await writeFile(join(outside, 'package.json'), content);
  await link(join(outside, 'package.json'), join(physical, 'package.json'));
  const type = process.platform === 'win32' ? 'junction' : 'dir';
  await symlink(physical, alias, type);
  await symlink(outside, external, type);
  const row = path => ({ from: 'lib', version: '2.0.0', path });
  const list = path => [{ path, dependencies: {
    alias: { ...row(alias), dependencies: { lib: row(physical) } },
    external: row(external), bad: { ...row(alias), from: 'bad' },
    missing: null, malformed: { path: join(modules, 'a\0b') }, 'not a name': null,
  } }];
  const internal = await refs([root], 'alias', list);
  assert(internal.packages[0].projects[0].verified);
  assert(!(await refs([root], 'external', list)).packages[0].projects[0].verified);
  const report = await refs([root], null, list);
  const [use] = report.packages.find(p => p.name === 'lib').projects;
  assert.deepEqual(use.kinds, ['direct', 'transitive']);
  assert.equal(use.verified, false);
  assert.equal(report.warnings.length, 5);
  const hidden = await refs([root], null, list, { redact: true });
  assert.deepEqual(await refs([root], null, list, { redact: true }), hidden);
  assert.doesNotMatch(JSON.stringify(hidden), /n27-refs-fixture|alias|lib|2\.0\.0|external"/);
});

test('refs options select explicit roots and a single scoped package', () => {
  assert.deepEqual(parseRefsArgs(['project-a','--package','@example/test','--json']),
    { roots: ['project-a'], filter: '@example/test', json: true, children: false, redact: false, multipleVersions: false });
  assert.throws(()=>parseRefsArgs(['--package','../outside']), /exact package name/);
  assert.throws(()=>parseRefsArgs(['--prune']), /Usage/);
  assert.throws(() => parseRefsArgs(['--package', '--json']), /exact/);
  assert.throws(() => parseRefsArgs(['--children']), /explicit/);
  assert.deepEqual(parseRefsArgs(['--multiple-versions', '--redact', '--children', '--', '-folder']),
    { roots: ['-folder'], filter: null, json: false, children: true, redact: true, multipleVersions: true });
});

test('refs rechecks cached manifest names and versions for aliases and redacts private labels', async t => {
  const tmp = await realpath(tmpdir());
  const root = await mkdtemp(join(tmp, 'n27-private-'));
  t.after(async () => {
    assert.match(relative(tmp, await realpath(root)), /^n27-private-[a-z0-9]+$/i);
    await rm(root, { recursive: true, force: true, maxRetries: 4 });
  });
  const modules = join(root, 'node_modules');
  const a = join(modules, 'a'), b = join(modules, 'b');
  for (const dir of [a, b]) await mkdir(dir, { recursive: true });
  await writeFile(join(modules, '.modules.yaml'), 'layoutVersion: 5\n');
  const name = '@private/lib';
  const one = '1.2.3-private', two = '2.1.0-private';
  await writeFile(join(a, 'package.json'), JSON.stringify({ name, version: one }));
  await writeFile(join(b, 'package.json'), JSON.stringify({ name, version: two }));
  const list = path => [{ path, dependencies: {
    other: { from: 'private-other', version: one, path: a },
    alias: { from: name, version: one, path: a },
    second: { from: name, version: two, path: b },
  } }];
  const all = await refs([root], null, list);
  assert.equal(all.packages.find(p => p.name === 'private-other').projects[0].verified, false);
  assert.equal(all.warnings.length, 1);
  const alias = await refs([root], 'alias', list);
  assert.deepEqual(alias.packages.map(p => p.name), [name]);
  assert(alias.packages[0].projects[0].verified);
  const hidden = await refs([root], null, list, { redact: true, multipleVersions: true });
  assert.deepEqual(hidden.packages.map(p => p.version), ['version-1', 'version-2']);
  assert.equal(hidden.packages[0].name, hidden.packages[1].name);
  assert.doesNotMatch(JSON.stringify(hidden) + printRefs(hidden), /private|1\.2\.3|2\.1\.0/);
  const mismatched = path => {
    const result = list(path);
    result[0].dependencies.second.version = '3.0.0';
    return result;
  };
  assert.equal((await refs([root], null, mismatched, { multipleVersions: true })).packages.length, 0);
  const unverified = await refs([root], 'second', mismatched);
  assert.equal(unverified.packages[0].projects[0].verified, false);
  const cli = fileURLToPath(new URL('../../bin/n27.mjs', import.meta.url));
  const failure = spawnSync(process.execPath, [cli, 'refs', '--redact', join(root, 'private-missing')], { encoding: 'utf8' });
  assert.equal(failure.status, 1);
  assert.match(failure.stderr, /Reference check failed/);
  assert.doesNotMatch(failure.stdout + failure.stderr, /private/);
});
test('refs verifies local manifests and marks unavailable entries as unverified', async t=> {
  const tmp = await realpath(tmpdir());
  const root = await mkdtemp(join(tmp,'n27-refs-test-'));
  const r = relative(tmp, root);
  assert(r.startsWith('n27-refs-test-') && !isAbsolute(r) && !r.includes(sep));
  t.after(()=>rm(root,{recursive:true,force:true,maxRetries:3}));
  const modules = join(root,'node_modules');
  await mkdir(modules);
  const list = async path => [{path, dependencies:{example:{from:'example',version:'1.0.0',path:join(modules,'example'),
    dependencies:{nested:{from:'nested',version:'2.0.0',path:join(modules,'missing')}}}}}];
  await assert.rejects(refs([root],null,list), /No supported local pnpm installation/);
  await writeFile(join(modules,'.modules.yaml'),'layoutVersion: 5\n');
  await mkdir(join(modules,'example'));
  await writeFile(join(modules,'example','package.json'),'{"name":"example","version":"1.0.0"}');
  const check=await refs([root,root],null,list);
  assert.equal(check.projects.length,1);
  assert.equal(check.cleanupSafe,false);
  assert.deepEqual(check.packages.map(p=>[p.name,p.version,p.projects[0].kinds,p.projects[0].verified]),[
    ['example','1.0.0',['direct'],true],['nested','2.0.0',['transitive'],false]
  ]);
  assert.equal(check.warnings.length,1);
});
