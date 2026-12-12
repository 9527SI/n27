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
import { runtimeSize } from './reuse.mjs';
import { splitImportMethod } from './import-method.mjs';

export const runtimeUsage = 'n27 runtime <new-directory> [--no-optional] [--import-method MODE] [--report-size]';

function parse(input) {
  const { args, method } = splitImportMethod(input);
  const omitOptional = args.includes('--no-optional');
  const reportSize = args.includes('--report-size');
  const paths = args.filter(arg => arg !== '--no-optional' && arg !== '--report-size');
  if (paths.length !== 1 || !paths[0].trim() || paths[0].startsWith('-') ||
      /[\x00-\x1f\x7f]/.test(paths[0]) || args.length !== 1 + Number(omitOptional) + Number(reportSize)) {
    throw new Error('Usage: ' + runtimeUsage);
  }
  return { destination: paths[0], omitOptional, method, reportSize };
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

export async function runRuntime(root, input) {
  let report;
  try { report = prepareRuntime(root, input); }
  catch (error) {
    // Preflight filesystem errors often include absolute source paths.
    if (error.syscall || error.path) {
      throw new Error('Check the source files, store and destination. Use unlinked regular files and physical directories with the required permissions.');
    }
    throw error;
  }
  // The optional measurement starts only after the lock and the temporary
  // home have been released. A reporting problem never retries the install.
  if (report) {
    try {
      report.verify();
      const summary = await runtimeSize(root, report.path);
      report.verify();
      console.log(summary);
    } catch {
      console.error('Runtime size unavailable. Installation succeeded. Check access and run n27 audit --links-only --project-sharing --redact on the two directories.');
    }
  }
}

function prepareRuntime(root, input) {
  const { destination, method, omitOptional, reportSize } = parse(input);
  const target = runtimeTarget(root, destination, { configuredStore: !process.env.N27_STORE_DIR });
  const source = runtimeInputs(root);
  source.verify();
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
