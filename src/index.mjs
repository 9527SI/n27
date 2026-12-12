import { audit as scan } from './audit/index.mjs';
import { doctor as check } from './doctor.mjs';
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
  const { top = 0, linksOnly = false, redact = false, signal, package: packageName } = options;
  if (packageName !== undefined && !isPackageName(packageName)) {
    throw new TypeError('Pass one exact package name.');
  }
  if (typeof linksOnly !== 'boolean' || typeof redact !== 'boolean') {
    throw new TypeError('linksOnly and redact must be booleans.');
  }
  if (signal !== undefined && !(signal instanceof AbortSignal)) {
    throw new TypeError('signal must be an AbortSignal.');
  }
  if (!Number.isInteger(top) || top < 0 || top > 100 || (top && linksOnly)) {
    throw new RangeError('Use top 1–100 for a full audit or omit it when using linksOnly.');
  }
  try { return await scan(roots, { top, linksOnly, redact, signal, package: packageName }); }
  catch (error) {
    if (!redact) throw error;
    if (signal?.aborted) throw new DOMException('Audit cancelled.', 'AbortError');
    throw new Error('Audit failed. Check paths, access and concurrent changes.');
  }
}

/** Inspect standalone project layouts and the optional explicit store. */
export function doctor(paths, options = {}) {
  const roots = selectedProjects(paths);
  const { redact = false, store } = options;
  if (typeof redact !== 'boolean' || (store !== undefined && typeof store !== 'string')) {
    throw new TypeError('redact must be a boolean and store must be a directory path.');
  }
  return check(roots, { redact, store });
}
