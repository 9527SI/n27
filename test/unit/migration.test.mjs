import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, realpathSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { migrationPlan, migrateNpm, askMigration } from '../../src/migration/npm.mjs';
function fixture(t) {
 const tmp=realpathSync(tmpdir());
 const d=mkdtempSync(join(tmp,'n27-migrate-test-'));
 assert.match(relative(tmp,realpathSync(d)),/^n27-migrate-test-[A-Za-z0-9]+$/);
 t.after(()=>rmSync(d,{force:true,recursive:true,maxRetries:3}));
 const manifest=join(d,'package.json'), lock=join(d,'package-lock.json'), modules=join(d,'node_modules');
 const pkg={name:'fixture',packageManager:'npm@11.0.0'};
 const original=JSON.stringify(pkg);
 writeFileSync(manifest,original);
 writeFileSync(lock,'{"lockfileVersion":3}');
 mkdirSync(modules);
 writeFileSync(join(modules,'original-marker'),'keep');
 return {d,manifest,lock,modules,pkg,original,plan:migrationPlan(d,['package-lock.json'],[],pkg)};
}
test('opt-in migration preserves npm lock and backs up old dependencies',t=>{
 const x=fixture(t),calls=[];
 const backup=migrateNpm(x.plan,'10.34.10',(args)=>{
  calls.push(args);
  if(args[0]==='import') writeFileSync(join(x.d,'pnpm-lock.yaml'),'lockfileVersion: 9.0');
  else mkdirSync(x.modules);
  return 0;
 });
 assert.deepEqual(calls.map(a=>a[0]),['import','install']);
 assert(calls[1].includes('--frozen-lockfile'));
 assert.equal(readFileSync(x.lock,'utf8'),'{"lockfileVersion":3}');
 assert.equal(JSON.parse(readFileSync(x.manifest)).packageManager,'pnpm@10.34.10');
 assert(existsSync(join(backup,'node_modules','original-marker')));
 assert.equal(readFileSync(join(backup,'.gitignore'),'utf8'),'*\n');
 assert.equal(readFileSync(join(backup,'.npmignore'),'utf8'),'*\n');
 assert(!existsSync(join(x.d,'.n27-migration.lock')));
});
test('failed frozen install restores original manifest, lock and dependency directory',t=>{
 const x=fixture(t);
 assert.throws(()=>migrateNpm(x.plan,'10.34.10',(args)=>{
  if(args[0]==='import'){writeFileSync(join(x.d,'pnpm-lock.yaml'),'temporary');return 0;}
  mkdirSync(x.modules);
  writeFileSync(join(x.modules,'partial'),'incomplete');
  return 1;
 }),/Original project restored/);
 assert.equal(readFileSync(x.manifest,'utf8'),x.original);
 assert.equal(readFileSync(x.lock,'utf8'),'{"lockfileVersion":3}');
 assert(existsSync(join(x.modules,'original-marker')));
 assert(!existsSync(join(x.modules,'partial')));
 assert(!existsSync(join(x.d,'pnpm-lock.yaml')));
});
test('noninteractive calls require explicit approval',async t=>{
 const x=fixture(t);
 await assert.rejects(askMigration(x.plan,false,{stdin:{isTTY:false},stdout:{isTTY:false}}),/no files changed/);
 assert.equal(await askMigration(x.plan,true),true);
});
