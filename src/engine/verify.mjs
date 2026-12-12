import { statSync } from 'node:fs';
import { homedir } from 'node:os';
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

// Split only a real package prefix. Paths can contain @ characters and
// registry aliases, Git URLs and version ranges are not local paths.
function additionSpec(input) {
  const at = input.indexOf('@', 1);
  return at > 0 && isPackageName(input.slice(0, at)) ? input.slice(at + 1) : input;
}

function checkSource(root, spec, allowInstalledArchive) {
  if (typeof spec !== 'string') return;
  const link = spec.startsWith('link:');
  const file = spec.startsWith('file:');
  let path = spec.replaceAll('\\', '/');
  if (link || file) {
    path = path.slice(5).replace(/^\/+([a-z]:|[.~])/i, '$1');
  } else if (!isAbsolute(path) && !/^(?:\.{1,2}|~)\//.test(path) && !['.', '..'].includes(path)) {
    return;
  }
  const target = path.startsWith('~/') ? resolve(homedir(), path.slice(2)) : resolve(root, path);
  if (!link && /\.(?:tgz|tar|tar\.gz)$/i.test(path)) {
    // A frozen reinstall may reuse an existing package without its tarball.
    if (!allowInstalledArchive && !statSync(target, { throwIfNoEntry: false })?.isFile()) {
      throw new Error('Expected a local package archive. Check the source file before installing.');
    }
  } else if (!path || !directoryPackage(target)) {
    throw new Error('Expected a local package directory with a package.json. Check link targets and local package paths.');
  }
}

// pnpm can write a dangling link and finish successfully. Check all
// selected sources before it changes any of the dependencies.
export function checkLocalPackages(root, pkg, additions, { included, production } = {}) {
  for (const { kind, spec } of requiredPackages(pkg)) {
    if (included?.[kind] === false || (production && kind === 'devDependencies')) continue;
    checkSource(root, spec, Boolean(included));
  }
  for (const input of additions) checkSource(root, additionSpec(input), false);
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
