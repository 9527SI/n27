import { readlinkSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { packageIdentity, shortPrefix } from './installed-manifest.mjs';
import { isPackageName } from './package-name.mjs';
import { info, physicalPath, readInstalledManifest, sameEntry } from './project.mjs';
import { requiredPackages } from './required.mjs';

const windows = process.platform === 'win32';
const limit = 12;

// Resolve the spelling of a shortcut to the known root. Never stat a link
// target outside this tree. Check aliases from one trusted parent at a time.
function virtualPath(modules, target) {
  const path = relative(modules, target);
  if (!isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep)) return path.split(sep);
  if (!windows) return;
  const parts = modules.split(sep);
  const alias = shortPrefix(parts, target);
  if (!alias) return;
  for (let i = 1; i < parts.length; i++) {
    if (parts[i].toLowerCase() === alias.prefix[i].toLowerCase()) continue;
    const parent = parts.slice(0, i).join(sep) + sep;
    const short = info(join(parent, alias.prefix[i]));
    if (!short?.isDirectory() || short.isSymbolicLink() || !short.ino ||
        !sameEntry(short, info(join(parent, parts[i])))) return;
  }
  return alias.tail;
}

function expectedPackage(name, spec) {
  if (spec.startsWith('file:')) return {};
  if (spec.startsWith('npm:')) {
    const alias = spec.slice(4);
    const separator = alias.indexOf('@', 1);
    if (separator < 0) return { name: alias };
    name = alias.slice(0, separator);
    spec = alias.slice(separator + 1);
  }
  // Compare unambiguous pins only. Never guess which version satisfies
  // a range, a tag or a project-specific resolver.
  const pin = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(spec) ? spec : undefined;
  return { name, pin };
}

function check(root, modules, name, spec) {
  if (!isPackageName(name) || typeof spec !== 'string' || !spec.trim() || spec.includes('\0')) return 'declaration';
  if (name.startsWith('@')) {
    const scope = info(join(modules, name.split('/')[0]));
    if (!scope) return 'missing';
    if (scope.isSymbolicLink() || !scope.isDirectory()) return 'layout';
  }
  const link = join(modules, name);
  const entry = info(link);
  if (!entry) return 'missing';
  if (!entry.isSymbolicLink()) return 'layout';
  const raw = readlinkSync(link);
  const target = resolve(dirname(link), raw);
  if (spec.startsWith('link:')) {
    if (!spec.slice(5).trim() || relative(resolve(root, spec.slice(5)), target)) return 'target';
    return 'external';
  }
  // A relative link may leave its @scope. Reject later ".." segments
  // because resolution after an intermediate symlink could differ.
  const components = windows ? raw.split(/[\\/]/) : raw.split('/');
  if (components.slice(name.startsWith('@') && !isAbsolute(raw) ? 1 : 0).includes('..')) return 'target';
  const parts = virtualPath(modules, target);
  if (!parts || ![4, 5].includes(parts.length) || parts[0] !== '.pnpm' || parts[2] !== 'node_modules' ||
      !isPackageName(parts.slice(3).join('/')) || parts.some(part => !part || part === '.' || part === '..' ||
        (windows && /[:<>|"?*]|[. ]$/.test(part)))) return 'target';
  // A lexical prefix alone cannot rule out a redirected package or scope.
  let directory = modules;
  for (const part of parts) {
    directory = join(directory, part);
    const current = info(directory);
    if (!current) return 'missing';
    if (!current.isDirectory() || current.isSymbolicLink()) return 'layout';
  }
  const id = packageIdentity(readInstalledManifest(directory), spec.startsWith('file:'));
  if (id.issue) return 'manifest';
  const expected = expectedPackage(name, spec);
  if (id.name !== parts.slice(3).join('/') || (expected.name !== undefined && expected.name !== id.name)) return 'identity';
  if (expected.pin && expected.pin !== id.version) return 'version';
  return sameEntry(entry, info(link)) ? 'verified' : 'layout';
}

export function inspectDirect(root, pkg, included, redact) {
  const modules = join(physicalPath(root), 'node_modules');
  const seen = new Set();
  const result = { required: 0, verified: 0, external: 0, failed: 0, problems: [], omitted: 0 };
  for (const { kind, name, spec } of requiredPackages(pkg)) {
    if (!included[kind] || seen.has(name)) continue;
    seen.add(name);
    result.required++;
    let reason;
    try { reason = check(root, modules, name, spec); }
    catch (error) { reason = error.code === 'ENOENT' ? 'missing' : 'unreadable'; }
    if (reason === 'verified' || reason === 'external') {
      result[reason]++;
    } else {
      result.failed++;
      if (result.problems.length < limit) {
        result.problems.push({ ...(!redact && isPackageName(name) && { name }), reason });
      } else result.omitted++;
    }
  }
  return result;
}
