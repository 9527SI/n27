import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isolatedEnvironment } from '../src/engine/isolated-environment.mjs';
import { createScratch } from '../src/scratch.mjs';

const n27 = fileURLToPath(new URL('../bin/n27.mjs', import.meta.url));
const { path: demo, cleanup } = createScratch('n27-quick-demo-');
const a = join(demo, 'app-a'), b = join(demo, 'app-b');
let env;
function run(cwd, args, quiet = false) {
  const res = spawnSync(process.execPath, args, { cwd, env, windowsHide: true, encoding: 'utf8',
    timeout: 90000, stdio: quiet ? ['ignore', 'pipe', 'pipe'] : 'inherit' });
  if (res.error) throw res.error;
  assert.equal(res.status, 0, res.stderr || 'N27 demo command failed');
  return res.stdout?.trim();
}
function check(dir) {
  const result = run(dir, ['-p', "require('is-odd')(3)"], true);
  assert.equal(result, 'true');
  console.log('node -p "require(\'is-odd\')(3)" → ' + result);
}
try {
  env = isolatedEnvironment(demo, { online: true });
  await mkdir(a); await mkdir(b);
  await writeFile(join(a, 'package.json'), JSON.stringify({ name:'n27-demo', private:true, version:'1.0.0' }));
  console.log('\n1. app-a: add one package (first run needs internet)');
  run(a, [n27, 'add', 'is-odd@3.0.1', '-E']);
  check(a);
  for (const name of ['package.json','pnpm-lock.yaml']) {
    await writeFile(join(b, name), await readFile(join(a, name)));
  }
  console.log('\n2. app-b: install offline from the same store');
  run(b, [n27, 'install', '--offline', '--frozen-lockfile']);
  check(b);
  console.log('\n3. audit both apps without modifying them');
  const audit = JSON.parse(run(a, [n27, 'audit', '--redact', '--json', a, b], true));
  console.log('Logical: ' + audit.logicalBytes + ' B');
  console.log('Already hard-linked within the scan: ' + audit.hardlinkReuseBytes + ' B');
} finally {
  cleanup();
}
