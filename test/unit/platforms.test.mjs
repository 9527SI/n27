import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { checkPlatform } from '../../scripts/check-platform.mjs';

const runtime = (platform, arch) => ({ platform, arch, versions: { node: '24.0.0' } });

test('the six runner labels cover native x64 and ARM64 on each system', () => {
  for (const [platform, x64, arm64] of [
    ['linux', 'ubuntu-latest', 'ubuntu-24.04-arm'],
    ['win32', 'windows-latest', 'windows-11-arm'],
    ['darwin', 'macos-26-intel', 'macos-latest'],
  ]) {
    checkPlatform(x64, '24', 'X64', runtime(platform, 'x64'));
    checkPlatform(arm64, '24', 'ARM64', runtime(platform, 'arm64'));
    // Even a matching runner and Node binary must fail on the wrong architecture.
    assert.throws(() => checkPlatform(arm64, '24', 'X64', runtime(platform, 'x64')), /Node.js architecture/);
  }
});

test('reject an unknown label, wrong OS, emulated binary or wrong Node major', () => {
  const mac = runtime('darwin', 'x64');
  assert.throws(() => checkPlatform('unknown', '24', 'X64', mac), /Unknown runner/);
  assert.throws(() => checkPlatform('windows-latest', '24', 'X64', mac), /operating system/);
  assert.throws(() => checkPlatform('macos-26-intel', '24', 'ARM64', mac), /runner architecture/);
  assert.throws(() => checkPlatform('macos-26-intel', '22', 'X64', mac), /major version/);
});

test('CI and download jobs share the per-commit Apple silicon queue and retain waiting jobs', () => {
  const groups = ['ci', 'downloads'].map(name => {
    const workflow = readFileSync(new URL('../../.github/workflows/' + name + '.yml', import.meta.url), 'utf8');
    assert.match(workflow, /run: node scripts\/check-platform\.mjs/);
    const job = workflow.match(/^    concurrency:\s+group: (.+)\r?\n      queue: max$/m);
    assert.ok(job, name);
    const [apple, fallback] = job[1].split(' || ');
    assert.match(apple, /matrix\.os == 'macos-latest' && format\('n27-apple-\{0\}', github\.sha\)$/);
    assert.match(fallback, /github\.run_id, strategy\.job-index/);
    return fallback;
  });
  assert.notEqual(groups[0], groups[1]);
});
