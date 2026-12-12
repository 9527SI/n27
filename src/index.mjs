import { audit as scan, validateRankings, validateStoreComparison } from './audit/index.mjs';
import { doctor as check } from './doctor.mjs';
import { inspectBackups } from './migration/backups.mjs';
import { isPackageName } from './package-name.mjs';

function selectedProjects(paths) {
  if (!Array.isArray(paths) || !paths.length ||
      Array.from(paths).some(p => typeof p !== 'string' || !p.trim() || p.includes('\0'))) {
    throw new TypeError('Pass a nonempty array of project directory paths.');
  }
  return [...paths];
}

/** Measure existing dependency directories without running project code. */
export async function audit(paths, options = {}) {
  const roots = selectedProjects(paths);
  const { top = 0, topPackages = 0, largestPackages = 0, linksOnly = false, linkScope = false,
    projectSharing = false, redact = false, signal, onProgress, includeStore, lookupStore, compareStore = false, package: packageName } = options;
  if (includeStore !== undefined &&
      (typeof includeStore !== 'string' || !includeStore.trim() || includeStore.includes('\0'))) {
    throw new TypeError('Pass a directory path to includeStore.');
  }
  if (packageName !== undefined && !isPackageName(packageName)) {
    throw new TypeError('Pass one exact package name.');
  }
  if (typeof linksOnly !== 'boolean' || typeof linkScope !== 'boolean' || typeof redact !== 'boolean') {
    throw new TypeError('linksOnly, linkScope and redact must be booleans.');
  }
  if (typeof projectSharing !== 'boolean') throw new TypeError('projectSharing must be a boolean.');
  if (signal !== undefined && !(signal instanceof AbortSignal)) {
    throw new TypeError('signal must be an AbortSignal.');
  }
  if (onProgress !== undefined && typeof onProgress !== 'function') {
    throw new TypeError('onProgress must be a function.');
  }
  // Keep invalid option errors actionable even when filesystem errors are redacted.
  const settings = { top, topPackages, largestPackages, linksOnly, linkScope,
    projectSharing, includeStore, lookupStore, compareStore, redact, signal, onProgress, package: packageName };
  validateStoreComparison(settings);
  validateRankings(settings);
  try { return await scan(roots, settings); }
  catch (error) {
    if (!redact) throw error;
    if (signal?.aborted) throw new DOMException('Audit cancelled.', 'AbortError');
    throw new Error('Audit failed. Check paths, access and concurrent changes.');
  }
}

/** Inspect standalone project layouts and the optional explicit store. */
export function doctor(paths, options = {}) {
  const roots = selectedProjects(paths);
  const { redact = false, store, production = false, omitOptional = false, installed = false } = options;
  if (typeof installed !== 'boolean') throw new TypeError('installed must be a boolean.');
  if (typeof production !== 'boolean') throw new TypeError('production must be a boolean.');
  if (typeof omitOptional !== 'boolean') throw new TypeError('omitOptional must be a boolean.');
  if (typeof redact !== 'boolean' || (store !== undefined && typeof store !== 'string')) {
    throw new TypeError('redact must be a boolean and store must be a directory path.');
  }
  return check(roots, { redact, store, production, omitOptional, installed });
}

/** Check the saved npm files in one project and optionally measure its dependency trees. */
export async function backups(project, options = {}) {
  if (typeof project !== 'string' || !project.trim() || project.includes('\0')) {
    throw new TypeError('Pass one project directory path.');
  }
  const { redact = false, measure = false, compare = false, signal } = options;
  if ([redact, measure, compare].some(v => typeof v !== 'boolean')) {
    throw new TypeError('redact, measure and compare must be booleans.');
  }
  if (signal !== undefined && !(signal instanceof AbortSignal)) {
    throw new TypeError('signal must be an AbortSignal.');
  }
  try { return await inspectBackups(project, { redact, measure, compare, signal }); }
  catch (error) {
    if (!redact) throw error;
    if (signal?.aborted) throw new DOMException('Backup check cancelled.', 'AbortError');
    throw new Error('Cannot inspect backups. Check access and rerun after installers have stopped.');
  }
}
