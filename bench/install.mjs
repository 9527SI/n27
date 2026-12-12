import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { lstat, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { createScratch } from '../src/scratch.mjs';

const rounds = Number(process.argv[2] ?? '3');
if (!Number.isInteger(rounds) || rounds < 1 || rounds > 10 || process.argv.length > 3) {
  console.error('Usage: npm run bench -- [1–10 rounds]');
  process.exit(2);
}
const cli = fileURLToPath(new URL('../bin/n27.mjs', import.meta.url));
const { path: work, cleanup } = createScratch('n27-bench-');
const fixture = { name:'n27-bench-fixture', private:true, dependencies:{
  'is-odd':'3.0.1', 'is-number':'7.0.0', 'picocolors':'1.1.1'
}};
const manifest = JSON.stringify(fixture);
const measurements = [];
function run(args, cwd, env) {
  const p = spawnSync(process.execPath, args, { cwd, env:{...process.env,...env}, encoding:'utf8', timeout:90000, windowsHide:true });
  if (p.error) throw p.error;
  assert.equal(p.status, 0, p.stdout + p.stderr);
  return p.stdout.trim();
}
function timed(fn) {
  const start = performance.now();
  return { value: fn(), ms: Math.round(performance.now() - start) };
}
try {
  const settings = join(work, 'empty.npmrc');
  await writeFile(settings, '', { flag: 'wx' });
  for (let i=1; i<=rounds; i++) {
    const base = join(work, String(i));
    const resolved = join(base,'resolved'), cold = join(base,'cold'), warm = join(base,'warm');
    const env = {
      CI: 'true', npm_config_registry: 'https://registry.npmjs.org/', N27_STORE_DIR: join(base, 'install-store'),
      npm_config_userconfig: settings, npm_config_cache: join(base, 'npm-cache'), npm_config_cache_dir: join(base, 'metadata'),
    };
    for (const p of [resolved,cold,warm]) {
      await mkdir(p,{recursive:true});
      await writeFile(join(p,'package.json'), manifest);
    }
    const resolve = timed(() => run([cli, 'lock'], resolved, { ...env, N27_STORE_DIR: join(base, 'resolution-store') }));
    await assert.rejects(lstat(join(resolved, 'node_modules')), { code: 'ENOENT' });
    assert.equal(await readFile(join(resolved, 'package.json'), 'utf8'), manifest);
    await assert.rejects(lstat(env.N27_STORE_DIR), { code: 'ENOENT' });
    const lock = await readFile(join(resolved,'pnpm-lock.yaml'),'utf8');
    for (const p of [cold,warm]) await writeFile(join(p,'pnpm-lock.yaml'), lock);
    const first = timed(() => run([cli,'install','--frozen-lockfile'],cold,env));
    const second = timed(() => run([cli,'install','--offline','--frozen-lockfile'],warm,env));
    for (const p of [cold,warm]) {
      assert.equal(run(['-p',"require('is-odd')(3) + ':' + require('is-number/package.json').version"],p,env),'true:7.0.0');
      assert.equal(await readFile(join(p,'pnpm-lock.yaml'),'utf8'),lock);
    }
    const audit = timed(() => JSON.parse(run([cli,'audit','--json','--redact',cold,warm],cold,env)));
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
  cleanup();
}
