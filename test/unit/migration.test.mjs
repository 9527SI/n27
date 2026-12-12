import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { migrationPlan, migrateNpm, askMigration } from '../../src/migration/npm.mjs';
import { createHash } from 'node:crypto';
import { appendFileSync, readdirSync, truncateSync } from 'node:fs';
import { readChunks, regular, sameContents } from '../../src/project.mjs';
import { createScratch } from '../../src/scratch.mjs';

function fixture(t) {
 const { path: d, cleanup } = createScratch('n27-migrate-test-');
 t.after(cleanup);
 const manifest=join(d,'package.json'), lock=join(d,'package-lock.json'), modules=join(d,'node_modules');
 const pkg={name:'fixture',packageManager:'npm@11.0.0'};
 const original=JSON.stringify(pkg);
 writeFileSync(manifest,original);
 writeFileSync(lock,'{"lockfileVersion":3}');
 mkdirSync(modules);
 writeFileSync(join(modules,'original-marker'),'keep');
 return {d,manifest,lock,modules,pkg,original,plan:migrationPlan(d)};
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

test('large locks are streamed without retaining their contents in an approved plan', t => {
  const x = fixture(t);
  const bytes = Buffer.from(JSON.stringify({ description: 'a'.repeat(1024 * 1024 + 17), lockfileVersion: 3 }));
  writeFileSync(x.lock, bytes);
  const plan = migrationPlan(x.d);
  const digest = createHash('sha256').update(bytes).digest('hex');
  assert.equal(plan.lockSha256, digest);
  assert(!('lockBytes' in plan));
  const backup = migrateNpm(plan, '10.34.10', ([cmd]) => {
    if (cmd === 'import') writeFileSync(join(x.d, 'pnpm-lock.yaml'), 'lockfileVersion: 9.0');
    else mkdirSync(x.modules);
    return 0;
  });
  assert.deepEqual(readFileSync(join(backup, 'npm-lock.original')), bytes);
  assert.equal(JSON.parse(readFileSync(join(backup, 'recovery.json'))).lockSha256, digest);
  assert.deepEqual(readFileSync(x.lock), bytes);
});

test('a same-length lock edit after approval stops before backup or package manager access', t => {
  const x = fixture(t);
  const edited = '{"lockfileVersion":2}';
  writeFileSync(x.lock, edited);
  const before = readdirSync(x.d).sort();
  assert.throws(() => migrateNpm(x.plan, '10.34.10', () => assert.fail('unexpected engine call')), /Project changed/);
  assert.deepEqual(readdirSync(x.d).sort(), before);
  assert.equal(readFileSync(x.lock, 'utf8'), edited);
  assert.equal(readFileSync(x.manifest, 'utf8'), x.original);
  assert.equal(readFileSync(join(x.modules, 'original-marker'), 'utf8'), 'keep');
});

test('compare snapshots in bounded chunks including partial and empty files', t => {
  const x = fixture(t);
  const data = Buffer.alloc(300001, 42);
  writeFileSync(x.lock, data);
  assert(sameContents(x.lock, data));
  for (const offset of [0, 131072, data.length - 1]) {
    const different = Buffer.from(data);
    different[offset]++;
    assert(!sameContents(x.lock, different));
  }
  assert(!sameContents(x.lock, data.subarray(1)));
  writeFileSync(x.lock, '');
  assert(sameContents(x.lock, Buffer.alloc(0)));
});

test('snapshot reads reject short and growing files and close the handle on interruption', t => {
  const x = fixture(t);
  for (const change of [() => truncateSync(x.lock, 1), () => appendFileSync(x.lock, 'x')]) {
    writeFileSync(x.lock, Buffer.alloc(300000, 1));
    const stat = regular(x.lock);
    let total = 0;
    assert.throws(() => readChunks(x.lock, stat, chunk => {
      assert(chunk.length <= 128 * 1024);
      if (!total) change();
      total += chunk.length;
    }), /File changed/);
    assert(total > 0 && total <= 300000);
  }
  const failure = new Error('consumer interrupted');
  assert.throws(() => readChunks(x.lock, regular(x.lock), () => { throw failure; }), e => e === failure);
  writeFileSync(x.lock, 'restored');
  const chunks = [];
  readChunks(x.lock, regular(x.lock), chunk => chunks.push(chunk.toString()));
  assert.deepEqual(chunks, ['restored']);
});

test('migration edits only the top-level packageManager field and preserves unrelated bytes', t => {
  const manager = 'pnpm@10.34.10';
  const field = '"packageManager": "' + manager + '"';
  const tricky = '{\r\n\t"name": "例子",\r\n\t"meta": [{"packageManager":"npm@nested","id":9007199254740993}],' +
    '\r\n\t"script": "[]{} \\"packageManager\\" : \\"npm@inside\\"",\r\n\t"package\\u004danager" \t: "npm@11"\r\n}\r\n';
  const cases = [
    [tricky, tricky.replace('"npm@11"', '"' + manager + '"')],
    ['{}', '{' + field + '}'],
    ['{ \n}\n', '{ \n  ' + field + ' \n}\n'],
    ['{"id":9007199254740993}', '{"id":9007199254740993,' + field + '}'],
    ['{\r\n\t"name" : "A\\u0020B"\r\n}\r\n', '{\r\n\t"name" : "A\\u0020B",\r\n\t' + field + '\r\n}\r\n'],
    ['\uFEFF{ "n": 1e+30 }', '\uFEFF{ "n": 1e+30, ' + field + ' }'],
    ['{ "packageManager":"pnpm@10.34.10" }', '{ "packageManager":"pnpm@10.34.10" }'],
  ];
  for (const [before, after] of cases) {
    const x = fixture(t);
    writeFileSync(x.manifest, before);
    const backup = migrateNpm(migrationPlan(x.d), '10.34.10', ([cmd]) => {
      if (cmd === 'import') writeFileSync(join(x.d, 'pnpm-lock.yaml'), 'lockfileVersion: 9.0');
      else mkdirSync(x.modules);
      return 0;
    });
    assert.equal(readFileSync(join(backup, 'package.json'), 'utf8'), before);
    assert.equal(readFileSync(x.manifest, 'utf8'), after);
    assert.equal(JSON.parse(after.replace(/^\uFEFF/, '')).packageManager, manager);
  }
});

test('ambiguous or invalid manager fields require review before an npm migration', t => {
  const x = fixture(t);
  const files = readdirSync(x.d);
  for (const text of [
    '{"packageManager":"npm@9","packageManager":"npm@10"}',
    '{"packageManager":{},"package\\u004danager":"npm@10"}',
    '{"packageManager":["npm@10"]}', '{"packageManager":null}', '{"packageManager":""}',
  ]) {
    writeFileSync(x.manifest, text);
    assert.throws(() => migrationPlan(x.d), /packageManager/);
    assert.equal(readFileSync(x.manifest, 'utf8'), text);
    assert.deepEqual(readdirSync(x.d), files);
  }
});

test('migration does not adopt a dependency directory created by another writer during import', t => {
  const x = fixture(t);
  assert.throws(() => migrateNpm(x.plan, '10.34.10', ([cmd]) => {
    assert.equal(cmd, 'import');
    writeFileSync(join(x.d, 'pnpm-lock.yaml'), 'lock');
    mkdirSync(x.modules);
    writeFileSync(join(x.modules, 'other'), 'preserve');
    return 0;
  }), /Unexpected dependency directory.*rollback incomplete/);
  assert.equal(readFileSync(join(x.modules, 'other'), 'utf8'), 'preserve');
  const backup = readdirSync(x.d).find(name => name.startsWith('.n27-migration-'));
  assert.equal(readFileSync(join(x.d, backup, 'node_modules', 'original-marker'), 'utf8'), 'keep');
  assert(existsSync(join(x.d, '.n27-migration.lock')));
});

test('an npm lock edit during import prevents the second engine call and preserves the edit', t => {
  const x = fixture(t), calls = [];
  assert.throws(() => migrateNpm(x.plan, '10.34.10', ([cmd]) => {
    calls.push(cmd);
    writeFileSync(join(x.d, 'pnpm-lock.yaml'), 'lock');
    writeFileSync(x.lock, 'concurrent edit');
    return 0;
  }), /Project changed.*rollback incomplete/);
  assert.deepEqual(calls, ['import']);
  assert.equal(readFileSync(x.lock, 'utf8'), 'concurrent edit');
  assert.equal(readFileSync(x.manifest, 'utf8'), x.original);
  assert.equal(readFileSync(join(x.modules, 'original-marker'), 'utf8'), 'keep');
  assert(existsSync(join(x.d, '.n27-migration.lock')));
});
