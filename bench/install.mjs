import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, realpath, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { runPnpm } from '../src/engine/pnpm.mjs';

const rounds = Number(process.argv[2] ?? '3');
if (!Number.isInteger(rounds) || rounds < 1 || rounds > 10 || process.argv.length > 3) {
  console.error('Usage: npm run bench -- [1–10 rounds]');
  process.exit(2);
}
const cli = fileURLToPath(new URL('../bin/n27.mjs', import.meta.url));
const root = await realpath(tmpdir());
const work = await mkdtemp(join(root, 'n27-bench-'));
const cleanRel = relative(root, await realpath(work));
assert(cleanRel.startsWith('n27-bench-') && !isAbsolute(cleanRel) && !cleanRel.includes(sep));
const fixture = { name:'n27-bench-fixture', private:true, dependencies:{
  'is-odd':'3.0.1', 'is-number':'7.0.0', 'picocolors':'1.1.1'
}};
const manifest = JSON.stringify(fixture);
const measurements = [];
function run(args, cwd, env) {
  const p = spawnSync(process.execPath, args, { cwd, env:{...process.env,...env}, encoding:'utf8', timeout:90000 });
  if (p.error) throw p.error;
  assert.equal(p.status, 0, p.stdout + p.stderr);
  return p.stdout.trim();
}
function timed(fn) {
  const start = performance.now();
  return { value: fn(), ms: Math.round(performance.now() - start) };
}
try {
  for (let i=1; i<=rounds; i++) {
    const base = join(work, String(i));
    const resolved = join(base,'resolved'), cold = join(base,'cold'), warm = join(base,'warm');
    const env = { CI:'true', npm_config_registry:'https://registry.npmjs.org/', N27_STORE_DIR:join(base,'install-store') };
    for (const p of [resolved,cold,warm]) {
      await mkdir(p,{recursive:true});
      await writeFile(join(p,'package.json'), manifest);
    }
    const resolve = timed(() => runPnpm(['install','--lockfile-only','--ignore-scripts','--config.side-effects-cache=false'],
      resolved, {env:{...env,N27_STORE_DIR:join(base,'resolution-store')},stdio:'pipe'}));
    const lock = await readFile(join(resolved,'pnpm-lock.yaml'),'utf8');
    for (const p of [cold,warm]) await writeFile(join(p,'pnpm-lock.yaml'), lock);
    const first = timed(() => run([cli,'install','--frozen-lockfile'],cold,env));
    const second = timed(() => run([cli,'install','--offline','--frozen-lockfile'],warm,env));
    for (const p of [cold,warm]) {
      assert.equal(run(['-p',"require('is-odd')(3) + ':' + require('is-number/package.json').version"],p,env),'true:7.0.0');
      assert.equal(await readFile(join(p,'pnpm-lock.yaml'),'utf8'),lock);
    }
    const audit = timed(() => JSON.parse(run([cli,'audit','--json',cold,warm],cold,env)));
    measurements.push({round:i,resolveMs:resolve.ms,coldFrozenMs:first.ms,
      offlineWarmMs:second.ms,auditMs:audit.ms,hardlinkReuseBytes:audit.value.hardlinkReuseBytes});
  }
  const medianMs = Object.fromEntries(['resolveMs','coldFrozenMs','offlineWarmMs','auditMs'].map(key=>{
    const v=measurements.map(r=>r[key]).sort((a,b)=>a-b), mid=Math.floor(v.length/2);
    return [key, v.length%2?v[mid]:(v[mid-1]+v[mid])/2];
  }));
  console.log(JSON.stringify({platform:process.platform,arch:process.arch,node:process.version,
    fixture:fixture.dependencies,measurements,medianMs},null,2));
} finally {
  await rm(work,{recursive:true,force:true,maxRetries:4,retryDelay:200});
}
