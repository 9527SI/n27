import { realpathSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { checkStandalone, info, lockfiles, physicalPath, readManifest } from './project.mjs';
import { inspectLayout, productionLockMessage, optionalLockMessage } from './layout.mjs';
import { migrationLayout } from './migration/plan.mjs';
import { storeLocation } from './store.mjs';
import { inspectDirect } from './installed.mjs';

function inspect(root, { store, production, omitOptional, installed, redact }) {
  const findings = [];
  const block = (code, message) => findings.push({ severity: 'blocked', code, message });
  const review = (code, message) => findings.push({ severity: 'review', code, message });
  const report = { findings, store: null, migration: false };
  if (info(join(root, '.n27-migration.lock'))) {
    block('operation-marker', 'An operation is active or interrupted. Check its status and preserve any backup.');
  }
  try {
    report.store = storeLocation(root, store);
    if (report.store.volume === 'different') {
      review('cross-volume', 'Hard links cannot span these volumes. Choose a store on the project volume.');
    }
  } catch {
    block('invalid-store', 'Choose an absolute N27_STORE_DIR separate from the project root, node_modules, .git and migration backups.');
  }
  let manifest;
  try { manifest = readManifest(root); }
  catch {
    block('manifest', 'Use an unlinked package.json up to 8 MiB containing a valid UTF-8 JSON object.');
    return report;
  }
  const { pkg } = manifest;
  try { checkStandalone(root, pkg); }
  catch (error) {
    if (error.code === 'N27_MIGRATION_BACKUP') block('migration-backup', error.message);
    else block('workspace', 'Use a standalone copy outside any pnpm workspace.');
  }
  if (['preinstall', 'install', 'postinstall', 'prepare'].some(name => pkg.scripts?.[name])) {
    review('scripts', 'Project install scripts are disabled. Check whether your build requires them.');
  }
  let locks;
  try { locks = lockfiles(root); }
  catch {
    block('lockfile', 'A lockfile is linked, unreadable or not a regular file.');
    return report;
  }
  if (locks.foreign.length || locks.npmLocks.length > 1) {
    block('lock-conflict', 'Conflicting or unsupported lockfiles need manual review.');
  } else if (production && !locks.hasPnpmLock) {
    block('production-lock', productionLockMessage);
  } else if (omitOptional && !locks.hasPnpmLock) {
    block('optional-lock', optionalLockMessage);
  } else if (locks.npmLocks.length && !locks.hasPnpmLock) {
    try {
      migrationLayout(root, manifest);
      report.migration = true;
      review('npm-migration', 'An npm import needs approval. Keep a clean copy and allow space for a backup.');
    } catch {
      block('migration-ineligible', 'The project does not meet the requirements for automatic npm migration.');
    }
  } else {
    if (pkg.packageManager && !/^pnpm@/.test(pkg.packageManager)) {
      block('manager', 'The manifest specifies a different package manager. Check the project workflow.');
    }
    try {
      const { issue, included } = inspectLayout(root, report.store?.source === 'N27_STORE_DIR' ? store : undefined,
        { production, omitOptional });
      if (included) report.included = included;
      if (issue) findings.push(issue);
    }
    catch { block('modules', 'The dependency directory is linked or unrecognized. Start in a clean copy.'); }
  }
  if (installed && !findings.some(f => f.severity === 'blocked')) {
    if (!report.included) {
      block('installation-missing', 'Expected an existing pnpm installation with a recorded dependency selection.');
    } else if (['dependencies', 'devDependencies', 'optionalDependencies'].some(key =>
      Object.hasOwn(pkg, key) && (!pkg[key] || typeof pkg[key] !== 'object' || Array.isArray(pkg[key])))) {
      block('dependency-map', 'Expected dependency names and specifications in a JSON object.');
    } else {
      const direct = inspectDirect(root, pkg, report.included, redact);
      report.direct = direct;
      if (direct.failed) block('direct-dependencies', 'Required direct package links or manifests could not be verified. Test a fresh frozen install separately.');
      if (direct.external) review('external-links', 'Declared local links match their recorded paths. Check their targets separately.');
    }
  }
  return report;
}

export function doctor(inputs, { redact = false, store = process.env.N27_STORE_DIR, production = false, omitOptional = false, installed = false } = {}) {
  const projects = [], seen = new Set(), volumes = new Map();
  for (const input of inputs) {
    let path = resolve(input), volume = null, scan;
    try {
      // Keep the spelling pnpm sees for string comparisons with its layout
      // record. Only the deduplication key needs to expand Windows 8.3 names.
      path = realpathSync(path);
      const key = process.platform === 'win32' ? physicalPath(path) : path;
      if (seen.has(key)) continue;
      seen.add(key);
      const entry = statSync(path, { bigint: true });
      if (!entry.isDirectory()) throw new Error();
      if (!volumes.has(entry.dev)) volumes.set(entry.dev, 'volume-' + (volumes.size + 1));
      volume = volumes.get(entry.dev);
      scan = inspect(path, { store, production, omitOptional, installed, redact });
    } catch {
      scan = {
        migration: false, store: null,
        findings: [{ severity: 'blocked', code: 'unreadable', message: 'Cannot inspect this project directory.' }],
      };
    }
    const status = scan.findings.some(f => f.severity === 'blocked') ? 'blocked' :
      scan.findings.length ? 'review' : 'ready';
    projects.push({ root: redact ? 'project-' + (projects.length + 1) : path, volume, status, ...scan });
  }
  return { projects, volumeCount: volumes.size, blocked: projects.some(p => p.status === 'blocked'),
    ...(installed && { installed: true }), ...(production && { production: true }), ...(omitOptional && { omitOptional: true }) };
}
