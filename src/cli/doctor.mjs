import { readFileSync, realpathSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { checkModules, checkStandalone, info, lockfiles, regular } from '../project.mjs';
import { migrationPlan } from '../migration/npm.mjs';
import { storeLocation } from '../store.mjs';
import { childProjects } from './children.mjs';

export const doctorUsage = 'n27 doctor [--json] [--redact] [--children] [path ...]';

function inspect(root, store) {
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
    block('invalid-store', 'Choose an accessible absolute N27_STORE_DIR separate from the project root and outside node_modules.');
  }
  let pkg;
  try {
    const manifest = join(root, 'package.json');
    regular(manifest);
    pkg = JSON.parse(readFileSync(manifest, 'utf8'));
    if (!pkg || typeof pkg !== 'object' || Array.isArray(pkg)) throw new Error();
  } catch {
    block('manifest', 'A readable, unlinked package.json containing a JSON object is required.');
    return report;
  }
  try { checkStandalone(root, pkg); }
  catch { block('workspace', 'Use a standalone copy outside any pnpm workspace.'); }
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
  } else if (locks.npmLocks.length && !locks.hasPnpmLock) {
    try {
      migrationPlan(root);
      report.migration = true;
      review('npm-migration', 'An npm import needs approval. Keep a clean copy and allow space for a backup.');
    } catch {
      block('migration-ineligible', 'The project does not meet the requirements for automatic npm migration.');
    }
  } else {
    if (pkg.packageManager && !/^pnpm@/.test(pkg.packageManager)) {
      block('manager', 'The manifest specifies a different package manager. Check the project workflow.');
    }
    try { checkModules(root); }
    catch { block('modules', 'The dependency directory is linked or unrecognized. Start in a clean copy.'); }
  }
  return report;
}

export function doctor(inputs, { redact = false, store = process.env.N27_STORE_DIR } = {}) {
  const projects = [], seen = new Set(), volumes = new Map();
  for (const input of inputs) {
    let path = resolve(input), volume = null, scan;
    try {
      path = realpathSync(path);
      if (seen.has(path)) continue;
      seen.add(path);
      const entry = statSync(path, { bigint: true });
      if (!entry.isDirectory()) throw new Error();
      if (!volumes.has(entry.dev)) volumes.set(entry.dev, 'volume-' + (volumes.size + 1));
      volume = volumes.get(entry.dev);
      scan = inspect(path, store);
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
  return { projects, volumeCount: volumes.size, blocked: projects.some(p => p.status === 'blocked') };
}

export function runDoctor(args) {
  const inputs = args.filter(arg => !['--json', '--redact', '--children'].includes(arg));
  if (inputs.some(arg => arg.startsWith('-'))) throw new Error('Usage: ' + doctorUsage);
  const redact = args.includes('--redact');
  let roots = inputs.length ? inputs : [process.cwd()];
  if (args.includes('--children')) {
    if (!inputs.length) throw new Error('--children requires an explicit parent directory.');
    try { roots = childProjects(inputs); }
    catch (err) {
      if (!redact) throw err;
      throw new Error('Cannot discover projects. Omit --redact locally for details.');
    }
  }
  const report = doctor(roots, { redact });
  if (report.blocked) process.exitCode = 1;
  if (args.includes('--json')) return void console.log(JSON.stringify(report, null, 2));
  for (const project of report.projects) {
    const location = project.store?.volume;
    const store = !location ? 'unavailable' : location === 'unknown' ? 'engine-selected, unchecked' : location + ' volume';
    console.log(project.root.replace(/[\u0000-\u001f\u007f-\u009f]/g, '\ufffd') + '  [' + project.status + ']  ' +
      (project.volume ?? 'unknown volume') + '  store: ' + store);
    for (const item of project.findings) console.log('  ' + item.code + '  ' + item.message);
  }
  if (report.volumeCount > 1) console.log('Multiple volumes detected. Use a separate store on each volume for hard links.');
  console.log('Read-only preflight. No packages or hooks ran. Test your build in a clean copy.');
}
