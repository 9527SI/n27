import { statSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { inspectLayout } from '../layout.mjs';
import { isPackageName } from '../package-name.mjs';

function* requiredPackages(pkg) {
  for (const kind of ['dependencies', 'devDependencies']) {
    for (const [name, spec] of Object.entries(pkg[kind] ?? {})) {
      if (!Object.hasOwn(pkg.optionalDependencies ?? {}, name)) yield { kind, name, spec };
    }
  }
}

function directoryPackage(path) {
  return statSync(path, { throwIfNoEntry: false })?.isDirectory() &&
    statSync(join(path, 'package.json'), { throwIfNoEntry: false })?.isFile();
}

// pnpm permits dangling link: targets. Check local packages before asking
// it to write a lockfile or change an installation. No package code runs.
export function checkLocalPackages(root, pkg, additions, { included, production } = {}) {
  function requireLocal(path) {
    if (!path || !directoryPackage(resolve(root, path))) {
      throw new Error('Expected a local package directory with a package.json. Check link targets and local package paths.');
    }
  }
  for (const { kind, spec } of requiredPackages(pkg)) {
    if (included?.[kind] === false || (production && kind === 'devDependencies')) continue;
    if (typeof spec === 'string' && spec.startsWith('link:')) requireLocal(spec.slice(5));
  }
  for (const input of additions) {
    const spec = input.replace(/^(?:@[^/]+\/)?[^@/]+@(?=link:)/, '');
    if (spec.startsWith('link:')) requireLocal(spec.slice(5));
    else if (isAbsolute(spec) || /^\.{1,2}(?:[\\/]|$)/.test(spec)) {
      if (!/\.tgz$/i.test(spec)) requireLocal(spec);
    }
  }
}

// A successful exit code alone cannot establish that the selected direct
// dependencies are present. Check directories without requiring an export.
export function verifyDirectPackages(directory, pkg, store, selection) {
  const required = [...requiredPackages(pkg)];
  if (!required.length) return;
  const { issue, included } = inspectLayout(directory, store, selection);
  if (issue || !included) throw new Error('Cannot verify the new dependency layout. Preserve the project and review n27 doctor.');
  for (const { kind, name } of required) {
    if (!included[kind]) continue;
    if (!isPackageName(name) || !directoryPackage(join(directory, 'node_modules', name))) {
      throw new Error('A required direct dependency is missing after installation.');
    }
  }
}
