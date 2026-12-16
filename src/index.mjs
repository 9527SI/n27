import { readLimit, rethrowReadLimit } from './audit/progress.mjs';
import { audit as measure, validateRankings, validateStoreComparison } from './audit/index.mjs';
import { resolveScan, scanBounds, scanProjects } from './scan.mjs';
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

const limitNames = { depth: 'maxDepth', projects: 'maxProjects', directories: 'maxDirs' };
const scanKeys = new Set(['mode', 'allocation', 'package', 'packageNames', 'exclude', 'maxReadBytes', 'lookupStore', 'volume', 'paths', 'summary', 'signal', 'onProgress',
  ...Array.from(scanBounds.values(), ([key]) => limitNames[key] ?? key)]);

function checkProgress(signal, onProgress) {
  if (signal !== undefined && !(signal instanceof AbortSignal)) {
    throw new TypeError('signal must be an AbortSignal.');
  }
  if (onProgress !== undefined && typeof onProgress !== 'function') {
    throw new TypeError('onProgress must be a function.');
  }
}

/** Discover package directories under one explicitly selected physical folder. */
export async function scan(directory, options = {}) {
  if (typeof directory !== 'string' || !directory.trim() || /[\x00-\x1f]/.test(directory)) {
    throw new TypeError('Pass one directory to scan.');
  }
  // Reject misspelled bounds instead of silently searching a wider scope.
  if (!options || typeof options !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(options)) ||
      Object.keys(options).some(name => !scanKeys.has(name))) {
    throw new TypeError('Expected a scan options object with supported keys.');
  }
  const input = Object.assign(Object.create(null), options);
  const { mode = 'discover', package: name, volume = false, paths = false, summary = false,
    packageNames = false, lookupStore, signal, onProgress } = input;
  if (!['discover', 'measure', 'duplicates'].includes(mode)) {
    throw new TypeError('mode must be discover, measure or duplicates.');
  }
  if ([volume, paths, summary, packageNames].some(v => typeof v !== 'boolean')) {
    throw new TypeError('volume, paths, summary and packageNames must be booleans.');
  }
  if (name !== undefined && !isPackageName(name)) throw new TypeError('Pass one exact package name.');
  checkProgress(signal, onProgress);
  if (input.allocation !== undefined && typeof input.allocation !== 'boolean') throw new TypeError('allocation must be a boolean.');
  const settings = { volume, paths, summary, allocation: input.allocation, packageNames, lookupStore, exclude: input.exclude, maxReadBytes: input.maxReadBytes,
    measure: mode === 'measure', duplicates: mode === 'duplicates', package: name };
  const limits = {};
  for (const [key, fallback, max] of scanBounds.values()) {
    const field = limitNames[key] ?? key;
    const value = input[field];
    if (value === undefined) continue;
    const min = key === 'depth' ? 0 : 1;
    if (!Number.isInteger(value) || value < min || value > max) {
      throw new RangeError(field + ' must be an integer from ' + min + ' to ' + max + '.');
    }
    const target = fallback === undefined ? settings : limits;
    target[key] = value;
  }
  const config = resolveScan(directory, settings, limits);
  try { return await scanProjects(config, { signal, progress: onProgress }); }
  catch (error) {
    if (signal?.aborted) throw new DOMException('Scan cancelled.', 'AbortError');
    rethrowReadLimit(error);
    const hint = config.exclude?.length ? ' Check that exclusions are distinct, existing physical subfolders.' : '';
    throw new Error('Scan failed.' + hint + ' Check physical folders, access, progress handlers and concurrent changes.');
  }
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
  checkProgress(signal, onProgress);
  // Keep invalid option errors actionable even when filesystem errors are redacted.
  const maxReadBytes = readLimit(options.maxReadBytes);
  if (maxReadBytes !== undefined && linksOnly) throw new TypeError('Use maxReadBytes without linksOnly.');
  const { allocation = false } = options;
  if (typeof allocation !== 'boolean') throw new TypeError('allocation must be a boolean.');
  const settings = { top, topPackages, largestPackages, allocation, linksOnly, linkScope, maxReadBytes,
    projectSharing, includeStore, lookupStore, compareStore, redact, signal, onProgress, package: packageName };
  validateStoreComparison(settings);
  validateRankings(settings);
  try { return await measure(roots, settings); }
  catch (error) {
    if (!redact) throw error;
    if (signal?.aborted) throw new DOMException('Audit cancelled.', 'AbortError');
    rethrowReadLimit(error);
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
