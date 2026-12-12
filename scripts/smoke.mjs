import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, realpath, stat, rm, readFile, rename } from 'node:fs/promises';
import { join, relative, sep, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
const cli = fileURLToPath(new URL('../bin/n27.mjs', import.meta.url));
const temp = await realpath(tmpdir());
const scratch = await mkdtemp(join(temp,'n27-smoke-'));
const scratchRel = relative(temp, await realpath(scratch));
assert(scratchRel.startsWith('n27-smoke-') && !isAbsolute(scratchRel) && !scratchRel.includes(sep));
const env = {...process.env, N27_STORE_DIR:join(scratch,'store'),
  npm_config_registry:'https://registry.npmjs.org/', CI:'true'};
function run(cwd, args) {
  const p = spawnSync(process.execPath,args,{cwd,env,encoding:'utf8',timeout:90000});
  if (p.error) throw p.error;
  assert.equal(p.status,0,p.stdout + p.stderr);
  return p.stdout.trim();
}
const [a,b,c,local] = ['a','b','c','b/custom'].map(d=>join(scratch,d));
const manifest = (dir, spec) => writeFile(join(dir,'package.json'), JSON.stringify(spec));
try {
  for (const p of [a,b,c,local]) await mkdir(p,{recursive:true});
  for (const p of [a,b,c]) await manifest(p,{name:'smoke-project',private:true,
    dependencies:{'is-odd':'3.0.1','is-number':p===b?'6.0.0':'7.0.0','@fixture/num':'npm:is-number@6.0.0'}});
  // Test explicit method precedence over project config as well as the
  // unchanged default when the caller deliberately omits this option.
  for (const p of [a,b,c]) await writeFile(join(p,'.npmrc'),'package-import-method='+(p===b?'hardlink':'copy')+'\n');
  await manifest(local,{name:'n27-local-fixture',version:'1.0.0',scripts:{postinstall:'node make-marker.cjs'}});
  await writeFile(join(local,'index.js'),'module.exports = 42;');
  await writeFile(join(local,'make-marker.cjs'),"require('node:fs').writeFileSync('SCRIPT_RAN','unwanted')");
  run(a,[cli,'install','--import-method','hardlink']);
  const lock = await readFile(join(a,'pnpm-lock.yaml'),'utf8');
  await writeFile(join(c,'pnpm-lock.yaml'),lock);
  run(c,[cli,'install','--offline','--frozen-lockfile','--import-method=hardlink']);
  assert.equal(await readFile(join(c,'pnpm-lock.yaml'),'utf8'),lock);
  run(b,[cli,'install']);
  run(b,[cli,'add','file:./custom','--import-method','hardlink']);
  for (const p of [a,b,c]) {
    assert.equal(await readFile(join(p,'.npmrc'),'utf8'),'package-import-method='+(p===b?'hardlink':'copy')+'\n');
  }
  const expression = "const {createRequire}=require('node:module');const n=createRequire(require.resolve('is-odd'));process.stdout.write(JSON.stringify({nested:n('is-number/package.json').version,root:require('is-number/package.json').version,odd:require('is-odd')(3),file:n.resolve('is-number'),custom:tryLocal()}));function tryLocal(){try{return require('n27-local-fixture')}catch{return null}}";
  const out = [a,b,c].map(d=>JSON.parse(run(d,['-e',expression])));
  assert.deepEqual(out.map(x=>[x.nested,x.root,x.odd,x.custom]),[['6.0.0','7.0.0',true,null],['6.0.0','6.0.0',true,42],['6.0.0','7.0.0',true,null]]);
  const files = await Promise.all(out.map(x=>realpath(x.file).then(p=>stat(p,{bigint:true}))));
  assert(files[0].ino > 0n);
  for (const s of files) {
    assert.equal(s.dev,files[0].dev);
    assert.equal(s.ino,files[0].ino);
  }
  const installedLocal = run(b,['-p',"require('node:path').dirname(require.resolve('n27-local-fixture'))"]);
  await assert.rejects(stat(join(installedLocal, 'SCRIPT_RAN')), {code:'ENOENT'});
  const audit = JSON.parse(run(a,[cli,'audit','--json',a,b,c]));
  assert(BigInt(audit.hardlinkReuseBytes)>0n);
  const references = JSON.parse(run(a,[cli,'refs','--json','--package','is-number',a,b]));
  assert.equal(references.cleanupSafe,false);
  assert.deepEqual(references.packages.map(p=>p.version),['6.0.0','7.0.0']);
  const six = references.packages[0], seven = references.packages[1];
  assert(six.projects.some(p=>p.kinds.includes('transitive') && p.verified));
  assert(seven.projects.some(p=>p.kinds.includes('direct') && p.verified));
  assert.equal(seven.projects.length,1);
  const alias = JSON.parse(run(a, [cli, 'refs', '--json', '--package', '@fixture/num', a]));
  assert.deepEqual(alias.packages.map(p => [p.name, p.version]), [['is-number', '6.0.0']]);
  assert.equal(alias.packages[0].projects[0].verified, true);
  const hidden = run(a, [cli, 'refs', '--json', '--multiple-versions', '--redact', '--children', scratch]);
  assert.doesNotMatch(hidden, /is-number|is-odd|n27-smoke|6\.0\.0|7\.0\.0/);
  const multiple = JSON.parse(hidden);
  assert.equal(multiple.projects.length, 3);
  assert.equal(multiple.packages.length, 2);
  assert(multiple.packages.every(p => p.name === multiple.packages[0].name));
  assert.equal(relative(scratch,await realpath(a)), 'a');
  const moved = join(scratch,'a-moved');
  await rename(a,moved);
  const after = JSON.parse(run(b,['-e',expression]));
  assert.equal(after.odd,true);
  assert.equal(after.nested,'6.0.0');
  const relativeDepPath = relative(b,after.file);
  assert(!isAbsolute(relativeDepPath) && !relativeDepPath.startsWith('..' + sep) && relativeDepPath !== '..');
  console.log('Refs and project isolation after moving A out of its original path: passed.');
  console.log('Shared transitive file ID, offline frozen install, isolated versions, local package, blocked postinstall, audit: passed.');
  console.log('Audited ' + audit.projects.length + ' projects. Hard-linked bytes: ' + audit.hardlinkReuseBytes);
} finally {
  assert.match(relative(temp,await realpath(scratch)), /^n27-smoke-[a-z0-9]+$/i);
  await rm(scratch,{recursive:true,force:true,maxRetries:4});
}
