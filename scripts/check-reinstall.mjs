import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Exercise the actual packaged entry point in an isolated, offline project.
// The caller owns the temporary parent and removes it after the test.
export function checkReinstall(parent, bin, prefix = []) {
  const dir = mkdtempSync(join(parent, 'reinstall-'));
  const root = join(dir, 'app');
  const local = join(root, 'local');
  mkdirSync(local, { recursive: true });
  const write = (name, value) => writeFileSync(join(root, name), value, { flag: 'wx' });
  write('local/package.json', '{"name":"fixture","version":"1.0.0"}');
  write('local/index.js', 'module.exports = 42;');
  write('package.json', '{"name":"sample","private":true,"dependencies":{"fixture":"file:./local"}}');
  write('.npmrc', 'confirm-modules-purge=false\n');

  function install(store, frozen, status) {
    const args = [...prefix, 'install', '--offline'];
    if (frozen) args.push('--frozen-lockfile');
    const result = spawnSync(bin, args, {
      cwd: root, encoding: 'utf8', windowsHide: true, timeout: 90000,
      env: {
        ...process.env, CI: 'true', N27_STORE_DIR: join(dir, store),
        npm_config_offline: 'true', npm_config_cache: join(dir, 'cache'),
      },
    });
    if (result.error) throw result.error;
    assert.equal(result.status, status, result.stdout + result.stderr);
    // The previous preview protects at the engine prompt. New previews can
    // stop before starting pnpm by recognizing the recorded store.
    if (status) assert.match(result.stdout + result.stderr, /store-mismatch|ABORTED_REMOVE_MODULES_DIR_NO_TTY/);
  }

  install('original', false, 0);
  write('node_modules/keep.txt', 'preserve this file');
  const files = ['package.json', 'pnpm-lock.yaml', 'node_modules/.modules.yaml', 'node_modules/keep.txt'];
  const snapshot = () => files.map(file => readFileSync(join(root, file)));
  const before = snapshot();
  install('different', true, 1);
  assert.deepEqual(snapshot(), before);
  install('original', true, 0);
  assert.equal(readFileSync(join(root, 'node_modules/keep.txt'), 'utf8'), 'preserve this file');
  console.log('Store change stopped without rewriting dependencies. Original-store reinstall passed.');
}
