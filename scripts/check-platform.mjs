import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

// A runner label can change its default architecture while Node still matches the host.
const targets = new Map([
  ['ubuntu-latest', ['linux', 'x64']],
  ['ubuntu-24.04-arm', ['linux', 'arm64']],
  ['windows-latest', ['win32', 'x64']],
  ['windows-11-arm', ['win32', 'arm64']],
  ['macos-latest', ['darwin', 'arm64']],
  ['macos-26-intel', ['darwin', 'x64']],
]);

export function checkPlatform(label, nodeMajor, runnerArch, runtime = process) {
  const target = targets.get(label);
  assert.ok(target, 'Unknown runner label: ' + label);
  const [platform, arch] = target;
  assert.equal(runtime.platform, platform, label + ' operating system');
  assert.equal(runtime.arch, arch, label + ' Node.js architecture');
  assert.equal(runnerArch, arch.toUpperCase(), label + ' runner architecture');
  assert.equal(runtime.versions.node.split('.')[0], nodeMajor, label + ' Node.js major version');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { N27_RUNNER, N27_NODE, RUNNER_ARCH } = process.env;
  checkPlatform(N27_RUNNER, N27_NODE, RUNNER_ARCH);
  console.log(N27_RUNNER, process.platform, process.arch, process.version);
}
