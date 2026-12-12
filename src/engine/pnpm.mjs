import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, isAbsolute, join } from 'node:path';
const require = createRequire(import.meta.url);

export function runPnpm(input, root, options = {}) {
  let pnpmManifest;
  try { pnpmManifest = require.resolve('pnpm'); }
  catch { throw new Error('pnpm engine missing. Run npm install in the N27 source folder.'); }
  const launcher = join(dirname(pnpmManifest), 'bin', 'pnpm.cjs');
  const opts = options.env?.N27_STORE_DIR ?? process.env.N27_STORE_DIR;
  const env = {
    ...process.env,
    ...options.env,
    npm_config_manage_package_manager_versions: 'false',
  };
  if (opts && !isAbsolute(opts)) throw new Error('N27_STORE_DIR must be an absolute path.');
  if (opts) env.npm_config_store_dir = opts;
  // Invoke the pinned JS launcher directly rather than invoking a shell or .cmd shim.
  const result = spawnSync(process.execPath, [launcher, ...input], {
    cwd: root, env, stdio: options.stdio ?? 'inherit', shell: false,
  });
  if (result.error) throw result.error;
  if (result.signal) throw new Error('pnpm interrupted: ' + result.signal);
  if (options.stdio === 'pipe' && result.status !== 0) {
    throw new Error(String(result.stderr || result.stdout || 'pnpm failed'));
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
