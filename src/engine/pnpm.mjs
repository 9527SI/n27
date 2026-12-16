import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { info } from '../project.mjs';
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
  '--config.global=false',
  '--config.recursive=false',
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

// pnpm resolves store-dir from multiple config files, environment variables
// and the project volume. Ask that same engine, then pin the validated path
// for the whole operation, including both phases of npm migration.
function configuredStore(root) {
  // Keep an actionable missing or mismatched engine diagnostic. Never echo
  // warnings or malformed paths from the subprocess.
  engine();
  let reply;
  try {
    reply = runPnpm(['store', 'path', '--config.package-manager-strict=false', '--config.color=false'], root, {
      capture: true, stdio: 'pipe', timeout: 30000,
    });
  } catch {
    throw new Error('Could not resolve the pnpm store. Check n27 store path or set an absolute N27_STORE_DIR.');
  }
  const path = reply.replace(/\r?\n$/, '');
  if (!isAbsolute(path) || basename(path) !== 'v10' || /[\x00-\x1f\x7f]/.test(path) || !relative(root, dirname(path))) {
    throw new Error('Unexpected pnpm store path. Choose an absolute N27_STORE_DIR separate from the project root.');
  }
  storeLocation(root, dirname(path));
  return path;
}

export function prepareWrite(root, importMethod) {
  const store = process.env.N27_STORE_DIR || configuredStore(root);
  const { volume } = storeLocation(root, store);
  if (importMethod === 'hardlink' && volume === 'different') {
    throw new Error('Hard links require a store on the project volume. Choose N27_STORE_DIR on that volume.');
  }
  return {
    store,
    run(input, options) {
      return runPnpm(input, root, { ...options, importMethod, store });
    },
  };
}

export function runPnpm(input, root, options = {}) {
  const env = options.isolated ? { ...options.env } : { ...process.env, ...options.env };
  const store = options.store ?? env.N27_STORE_DIR;
  if (store) storeLocation(root, store);
  const args = [engine(), ...input, ...policy, '--config.lockfile-dir=' + resolve(root)];
  if (store) args.push('--config.store-dir=' + resolve(store));
  const write = input[0] === 'install' || input[0] === 'add';
  if (input[0] === 'install' && options.lockfileOnly) {
    // This path resolves all dependency categories for a new lockfile.
    // It never accepts selectors or reuses an existing dependency tree.
    args.push('--config.lockfile-only=true', '--config.enable-modules-dir=false',
      '--config.frozen-lockfile=false', '--config.frozen-lockfile-if-exists=false',
      '--config.merge-git-branch-lockfiles=false', '--config.update=false',
      '--config.only=', '--config.production=false', '--config.dev=false', '--config.optional=true');
  } else if (write) {
    // A lockfile or virtual store alone can look like a successful install
    // even when Node cannot resolve any of the selected packages.
    args.push('--config.lockfile-only=false', '--config.enable-modules-dir=true', '--config.symlink=true');
  }
  if (write && options.included) {
    // Preserve the prior selection across changes to project/user config or CI.
    // pnpm 10 interprets production=false + dev=false + an empty "only" as both.
    const { dependencies, devDependencies, optionalDependencies } = options.included;
    const only = !dependencies ? 'dev' : !devDependencies ? 'prod' : '';
    args.push('--config.only=' + only, '--config.production=' + (only === 'prod'),
      '--config.dev=' + (only === 'dev'), '--config.optional=' + optionalDependencies);
  }
  if (input[0] === 'install' && input.includes('--prod')) {
    if (!options.included) args.push('--config.only=prod', '--config.dev=false');
  }
  if (write && options.importMethod) args.push('--config.package-import-method=' + options.importMethod);
  const protectExisting = write && Boolean(info(join(root, 'node_modules')));
  if (protectExisting) {
    // pnpm 10 skips its purge confirmation in CI. Make removal require an
    // interactive confirmation and give this child no interactive input.
    args.push('--config.ci=false', '--config.confirm-modules-purge=true');
    const ci = env.CI !== 'false' && (env.CI || env.GITHUB_ACTIONS || env.GITLAB_CI ||
      env.CONTINUOUS_INTEGRATION || env.BUILD_NUMBER || env.TF_BUILD || env.TEAMCITY_VERSION);
    if (ci && input[0] === 'install' && !input.includes('--frozen-lockfile')) {
      args.push('--config.frozen-lockfile-if-exists=true');
    }
  }
  // npm projects can still declare npm when importing a lockfile.
  if (input[0] === 'import') args.push('--config.package-manager-strict=false');
  const result = spawnSync(process.execPath, args, {
    cwd: root, env, stdio: options.stdio ?? (write ? ['ignore', 'inherit', 'inherit'] : 'inherit'),
    shell: false, windowsHide: true, timeout: options.timeout,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error?.code === 'ENOBUFS') throw new Error('pnpm output exceeded 64 MiB. Try a smaller project.');
  if (result.error) throw result.error;
  if (result.signal) throw new Error('pnpm interrupted: ' + result.signal);
  if (process.platform === 'win32' && (result.status | 0) === -4048 && !options.stdio) {
    console.error('Windows denied a pnpm operation (EPERM). If the failure mentions symlink, check directory junction support. Existing npm installs can preview file-only sharing with n27 share --help.');
  }
  if (protectExisting && result.status !== 0 && !options.stdio) {
    console.error('N27 blocks automatic node_modules recreation. If the layout or store changed, preserve the current project and test in a clean copy.');
  }
  if (options.stdio === 'pipe' && result.status !== 0) {
    throw new Error(String(result.stderr?.length ? result.stderr : result.stdout || 'pnpm failed').trim());
  }
  return options.capture ? String(result.stdout ?? '') : (result.status ?? 1);
}

export function listInstalled(root, isolatedEnv) {
  const text = runPnpm(['list', '--depth', 'Infinity', '--json'], root, {
    stdio: 'pipe', capture: true, isolated: Boolean(isolatedEnv), env: isolatedEnv,
  });
  const result = JSON.parse(text);
  if (!Array.isArray(result)) throw new Error('Unexpected pnpm list output for ' + root);
  return result;
}
