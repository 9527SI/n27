import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { audit } from '../src/audit/index.mjs';
import { isolatedEnvironment } from '../src/engine/isolated-environment.mjs';
import { createScratch } from '../src/scratch.mjs';

const npm = process.env.npm_execpath;
if (!npm || process.argv.length !== 2) throw new Error('Usage: npm run bench:optimize');
const cli = fileURLToPath(new URL('../bin/n27.mjs', import.meta.url));
const version = '5.9.3';
const manifest = { name: 'n27-optimize-example', private: true, dependencies: { typescript: version } };
const lock = JSON.stringify({
  name: manifest.name, lockfileVersion: 3, requires: true,
  packages: {
    '': { name: manifest.name, dependencies: manifest.dependencies },
    'node_modules/typescript': {
      version, resolved: 'https://registry.npmjs.org/typescript/-/typescript-' + version + '.tgz',
      integrity: 'sha512-jl1vZzPDinLr9eUt3J/t7V6FgNEw9QjvBPdysz9KfQDD41fQrC2Y4vKQdiaUpFT4bXlb1RHhLpp8wtm6M5TgSw==',
      bin: { tsc: 'bin/tsc', tsserver: 'bin/tsserver' },
    },
  },
});
const sha256 = data => createHash('sha256').update(data).digest('hex');

// Compare names and bytes independently of file IDs. Include the manifest,
// both npm locks and every dependency, even files ineligible for sharing.
function digest(root) {
  const rows = [];
  function visit(dir, prefix) {
    for (const name of readdirSync(dir).sort()) {
      const path = join(dir, name);
      const stat = lstatSync(path);
      if (stat.isDirectory()) visit(path, prefix + name + '/');
      else {
        assert(stat.isFile(), 'Expected plain files and directories.');
        rows.push([prefix + name, sha256(readFileSync(path))]);
      }
    }
  }
  visit(root, '');
  return sha256(JSON.stringify(rows));
}

function recoverySize(dir) {
  let logical = 0n, allocated = 0n;
  for (const name of readdirSync(dir)) {
    const stat = lstatSync(join(dir, name), { bigint: true });
    assert(stat.isFile() && stat.nlink === 1n && stat.blocks >= 0n);
    logical += stat.size;
    allocated += stat.blocks * 512n;
  }
  return { logicalBytes: String(logical), allocatedBytes: String(allocated) };
}

const { path: work, verify, cleanup } = createScratch('n27-optimize-');
try {
  const env = isolatedEnvironment(work, { online: true });
  delete env.npm_config_cache_dir; // pnpm metadata setting. npm uses npm_config_cache.
  function run(cwd, args) {
    verify();
    return execFileSync(process.execPath, args, { cwd, env, encoding: 'utf8', timeout: 180000, windowsHide: true });
  }
  const parent = join(work, 'projects');
  const backup = join(work, 'recovery');
  mkdirSync(parent);
  const roots = ['one', 'two', 'three'].map((name, index) => {
    const root = join(parent, name);
    mkdirSync(root);
    writeFileSync(join(root, 'package.json'), JSON.stringify(manifest), { flag: 'wx' });
    writeFileSync(join(root, 'package-lock.json'), lock, { flag: 'wx' });
    run(root, [npm, 'ci', '--ignore-scripts', '--no-bin-links', '--no-audit', '--no-fund', ...(index ? ['--offline'] : [])]);
    assert.equal(readFileSync(join(root, 'package.json'), 'utf8'), JSON.stringify(manifest));
    assert.equal(readFileSync(join(root, 'package-lock.json'), 'utf8'), lock);
    return root;
  });
  const original = digest(roots[0]);
  async function measure() {
    verify();
    for (const root of roots) assert.equal(digest(root), original, 'Project files differ.');
    const { logicalBytes, uniqueFileBytes, allocation } = await audit(roots, {
      linksOnly: true, allocation: true, redact: true,
    });
    assert(allocation, 'This benchmark requires file IDs and allocation counts.');
    return { logicalBytes, uniqueFileBytes, allocatedBytes: allocation.bytes };
  }
  function optimize(mode) {
    const invoke = (...flags) => JSON.parse(run(work, [cli, 'optimize', parent, mode, backup, '--json', ...flags]));
    const plan = invoke('--preview');
    assert(plan.preview && !plan.partial && plan.files > 0 && plan.involved === roots.length,
      'Expected eligible files across all three projects on a hard-link-capable volume.');
    const result = invoke('--apply', '--confirm', plan.planId);
    assert.equal(result.completed, plan.files);
    assert.equal(result.planId, plan.planId);
    return result;
  }

  const before = await measure();
  assert.equal(before.logicalBytes, before.uniqueFileBytes);
  const applied = optimize('--backup');
  const shared = await measure();
  const recovery = recoverySize(backup);
  const recoveryHash = digest(backup);
  assert.equal(shared.logicalBytes, before.logicalBytes);
  assert.equal(String(BigInt(before.uniqueFileBytes) - BigInt(shared.uniqueFileBytes)), applied.bytes);
  assert.equal(recovery.logicalBytes, applied.recoveryBytes);
  assert.equal(recovery.allocatedBytes, applied.recoveryAllocation);
  const gross = BigInt(before.allocatedBytes) - BigInt(shared.allocatedBytes);
  const net = gross - BigInt(recovery.allocatedBytes);
  assert.equal(String(gross), applied.allocationReduction);
  assert.equal(String(net), applied.netAllocationReduction);

  const undone = optimize('--undo');
  const restored = await measure();
  assert.equal(undone.completed, applied.completed);
  assert.equal(restored.logicalBytes, before.logicalBytes);
  assert.equal(restored.uniqueFileBytes, before.uniqueFileBytes);
  assert.equal(String(BigInt(shared.allocatedBytes) - BigInt(restored.allocatedBytes)), undone.allocationReduction);
  assert.equal(digest(backup), recoveryHash);
  assert.deepEqual(recoverySize(backup), recovery);
  const withRecovery = stage => String(BigInt(stage.allocatedBytes) + BigInt(recovery.allocatedBytes));
  console.log(JSON.stringify({
    platform: process.platform, arch: process.arch, node: process.version,
    npm: run(work, [npm, '--version']).trim(), n27: run(work, [cli, '--version']).trim(),
    projects: roots.length, dependencies: manifest.dependencies, lockfileSha256: sha256(lock),
    before, shared, recovery, restored, replacements: applied.completed, undone: undone.completed,
    allocatedWithRecovery: { shared: withRecovery(shared), restored: withRecovery(restored) },
    grossAllocationReduction: String(gross), netAllocationReduction: String(net),
  }, null, 2));
} finally {
  cleanup();
}
