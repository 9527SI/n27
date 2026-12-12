import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isolatedEnvironment } from '../engine/isolated-environment.mjs';
import { prepareWrite, runPnpm } from '../engine/pnpm.mjs';
import { verifyDirectPackages } from '../engine/verify.mjs';
import { inspectLayout } from '../layout.mjs';
import { withProjectLock } from '../operation-lock.mjs';
import { localDirectory, sameContents, sameEntry } from '../project.mjs';
import { runtimeInputs, runtimeTarget } from '../runtime-inputs.mjs';
import { createScratch } from '../scratch.mjs';
import { storeLocation } from '../store.mjs';
import { formatRuntimeSize, measureRuntime } from './reuse.mjs';
import { splitImportMethod } from './import-method.mjs';

export const runtimeUsage = 'n27 runtime <new-directory> [--no-optional] [--import-method MODE] [--check [--json] | --report-size [--json]]';

function parse(input) {
  const { args, method } = splitImportMethod(input);
  const omitOptional = args.includes('--no-optional');
  const reportSize = args.includes('--report-size');
  const check = args.includes('--check');
  const json = args.includes('--json');
  const flags = ['--no-optional', '--report-size', '--check', '--json'];
  const paths = args.filter(arg => !flags.includes(arg));
  if (paths.length !== 1 || !paths[0].trim() || paths[0].startsWith('-') ||
      /[\x00-\x1f\x7f]/.test(paths[0]) || (check && reportSize) || (json && !check && !reportSize) ||
      flags.some(flag => args.indexOf(flag) !== args.lastIndexOf(flag))) {
    throw new Error('Usage: ' + runtimeUsage);
  }
  return { destination: paths[0], omitOptional, method, reportSize, check, json };
}

function install(target, store, env, method, selection) {
  const args = ['install', '--offline', '--ignore-scripts', '--prod', '--frozen-lockfile'];
  if (selection.omitOptional) args.push('--no-optional');
  runPnpm(args, target, {
    env, isolated: true, store, importMethod: method, stdio: 'pipe', timeout: 120000,
  });
  const { issue, included } = inspectLayout(target, store, selection);
  if (issue || !included?.dependencies || included.optionalDependencies === selection.omitOptional) {
    throw new Error('Unexpected runtime dependency selection.');
  }
}

// An engine error can contain private registry URLs and local paths. Map
// known failures to fixed advice and never forward the raw diagnostic.
function failureReason(error) {
  if (/\bERR_PNPM_(?:OUTDATED_LOCKFILE|LOCKFILE_CONFIG_MISMATCH)\b/.test(error.message)) {
    return 'The frozen lockfile does not match the project or install settings.';
  }
  if (/\bERR_PNPM_NO_OFFLINE_(?:TARBALL|META)\b/.test(error.message)) {
    return 'A package is missing from the offline store. Complete the source install first.';
  }
  return 'Check the lockfile, offline store and permissions.';
}

// Read only the manifest and lockfile already checked by runtimeInputs.
// Resolving the default store would invoke pnpm and load project settings.
function checkRuntime(root, source, target, method, omitOptional) {
  const store = process.env.N27_STORE_DIR;
  const { source: origin } = storeLocation(root, store);
  let targetVolume = 'unknown';
  if (store) targetVolume = target.verify(store, method);
  else target.check();
  source.verify();
  const sections = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];
  const declarations = Object.fromEntries(sections.map(key => [key, Object.keys(source.pkg[key] ?? {}).length]));
  return {
    mode: 'check', production: true, omitOptional, requestedImportMethod: method ?? null, declarations,
    store: { source: origin, targetVolume }, packagesVerified: false,
  };
}

function describeCheck(plan) {
  const { declarations: d, store } = plan;
  return [
    'N27 runtime · Read-only check. No files created. No package manager ran.',
    '  Registry declarations: ' + d.dependencies + ' runtime, ' + d.devDependencies + ' development, ' +
      d.optionalDependencies + ' optional, ' + d.peerDependencies + ' peer.',
    '  Selection: production' + (plan.omitOptional ? ' without optional dependencies.' : ' with optional dependencies.'),
    store.targetVolume === 'unknown' ? '  Engine-selected store unchecked. Set an explicit N27_STORE_DIR to check its layout.' :
      '  N27_STORE_DIR layout checked. ' + (store.targetVolume === 'same'
        ? 'Store and destination on the same volume.'
        : 'Store and destination span volumes. Hard links cannot cross volumes.'),
    'The offline install must still verify the frozen lockfile and package availability.',
  ].join('\n');
}

export async function runRuntime(root, input) {
  const options = parse(input);
  let report;
  try { report = prepareRuntime(root, options); }
  catch (error) {
    // Preflight filesystem errors often include absolute source paths.
    if (error.syscall || error.path) {
      throw new Error('Check the source files, store and destination. Use unlinked regular files and physical directories with the required permissions.');
    }
    throw error;
  }
  if (report?.plan) {
    console.log(options.json ? JSON.stringify(report.plan, null, 2) : describeCheck(report.plan));
    return;
  }
  // The optional measurement starts only after the lock and the temporary
  // home have been released. A reporting problem never retries the install.
  if (report) {
    let size = null;
    try {
      report.verify();
      const result = await measureRuntime(root, report.path);
      report.verify();
      size = result;
    } catch {
      console.error('Runtime size unavailable. Installation succeeded. Check access and run n27 audit --links-only --project-sharing --redact on the two directories.');
    }
    if (options.json) {
      console.log(JSON.stringify({ mode: 'installed', production: true, omitOptional: options.omitOptional, size }, null, 2));
      return;
    }
    if (size) console.log(formatRuntimeSize(size));
  }
  console.log('Runtime dependencies installed offline. Add your built application files and test before deployment.');
}

function prepareRuntime(root, { destination, method, omitOptional, reportSize, check }) {
  const target = runtimeTarget(root, destination, { configuredStore: !process.env.N27_STORE_DIR });
  const source = runtimeInputs(root);
  source.verify();
  if (check) return { plan: checkRuntime(root, source, target, method, omitOptional) };
  const { store } = prepareWrite(root);
  target.verify(store, method);
  const scratch = createScratch('n27-runtime-home-');
  try {
    const env = isolatedEnvironment(scratch.path, { store });
    const selection = { production: true, omitOptional };
    source.verify();
    target.verify(store, method);
    // Reserve the final name. Never merge with an existing directory,
    // rename over it or clean up a partially populated destination.
    mkdirSync(target.path, { mode: 0o700 });
    const created = localDirectory(target.path);
    const verify = () => {
      if (!created.ino || !sameEntry(created, localDirectory(target.path))) {
        throw new Error('Runtime directory changed.');
      }
    };
    withProjectLock(target.path, (retain, verifyMarker) => {
      try {
        const files = new Map([['.gitignore', Buffer.from('*\n')], ['.npmignore', Buffer.from('*\n')], ...source.files]);
        const verifyInputs = () => {
          verifyMarker();
          verify();
          source.verify();
          target.verify(store, method, created);
          for (const [name, data] of files) {
            if (!sameContents(join(target.path, name), data)) {
              throw new Error('An input changed in the runtime directory.');
            }
          }
        };
        for (const [name, data] of files) {
          verifyMarker();
          verify();
          writeFileSync(join(target.path, name), data, { flag: 'wx', mode: 0o600 });
        }
        verifyInputs();
        const entries = readdirSync(target.path);
        if (entries.length !== files.size + 1 || entries.some(name => name !== '.n27-migration.lock' && !files.has(name))) {
          throw new Error('Unexpected runtime files.');
        }
        scratch.verify();
        verifyMarker();
        install(target.path, store, env, method, selection);
        verifyInputs();
        verifyDirectPackages(target.path, source.pkg, store, selection);
        verify();
      } catch (error) {
        retain();
        throw new Error('Runtime incomplete. ' + failureReason(error) +
          ' Keep the partial directory and its operation marker. Retry with a new destination.');
      }
    });
    if (reportSize) return { path: target.path, verify };
  } finally { scratch.cleanup(); }
}
