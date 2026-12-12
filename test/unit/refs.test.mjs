import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute, sep } from 'node:path';
import { parseRefsArgs, refs } from '../../src/refs/index.mjs';

test('refs options select explicit roots and a single scoped package', () => {
  assert.deepEqual(parseRefsArgs(['project-a','--package','@example/test','--json']),
    {roots:['project-a'],filter:'@example/test',json:true});
  assert.throws(()=>parseRefsArgs(['--package','../outside']), /exact package name/);
  assert.throws(()=>parseRefsArgs(['--prune']), /Usage/);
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
