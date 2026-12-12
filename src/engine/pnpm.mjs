import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { storeLocation } from '../store.mjs';

const require = createRequire(import.meta.url);
const pinned = require('../../package.json').dependencies.pnpm;

// CLI config has priority over project settings. Keep these invariants on every
// path into pnpm, including list, import and store, not just install and add.
const policy = [
  '--config.ignore-scripts=true',
  '--config.ignore-pnpmfile=true',
  '--config.side-effects-cache=false',
  '--config.manage-package-manager-versions=false',
  '--config.verify-store-integrity=true',
  '--config.strict-store-pkg-content-check=true',
  '--config.node-linker=isolated',
  '--config.modules-dir=node_modules',
  '--config.virtual-store-dir=node_modules/.pnpm',
  '--config.enable-global-virtual-store=false',
  '--config.recursive-install=false',
  '--config.git-branch-lockfile=false',
  '--config.lockfile=true',
  '--config.update-notifier=false',
  '--config.force=false',
];

function engine() {
  let manifest;
  try { manifest = require.resolve('pnpm'); }
  catch { throw new Error('pnpm engine missing. Run npm ci --ignore-scripts in the N27 source folder.'); }
  if (require(manifest).version !== pinned) {
    throw new Error('Expected pnpm ' + pinned + '. Reinstall N27 or run npm ci --ignore-scripts in the source folder.');
  }
  return join(dirname(manifest), 'bin', 'pnpm.cjs');
}

export function runPnpm(input, root, options = {}) {
  const env = { ...process.env, ...options.env };
  const store = env.N27_STORE_DIR;
  if (store) storeLocation(root, store);
  const args = [engine(), ...input, ...policy, '--config.lockfile-dir=' + resolve(root)];
  if (store) args.push('--config.store-dir=' + resolve(store));
  // npm projects can still declare npm when importing a lockfile.
  if (input[0] === 'import') args.push('--config.package-manager-strict=false');
  const result = spawnSync(process.execPath, args, {
    cwd: root, env, stdio: options.stdio ?? 'inherit', shell: false, windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error?.code === 'ENOBUFS') throw new Error('pnpm output exceeded 64 MiB. Try a smaller project.');
  if (result.error) throw result.error;
  if (result.signal) throw new Error('pnpm interrupted: ' + result.signal);
  if (options.stdio === 'pipe' && result.status !== 0) {
    throw new Error(String(result.stderr?.length ? result.stderr : result.stdout || 'pnpm failed').trim());
  }
  return options.capture ? String(result.stdout ?? '') : (result.status ?? 1);
}

export function listInstalled(root) {
  const text = runPnpm(['list', '--depth', 'Infinity', '--json'], root, {
    stdio: 'pipe', capture: true,
  });
  const result = JSON.parse(text);
  if (!Array.isArray(result)) throw new Error('Unexpected pnpm list output for ' + root);
  return result;
}
