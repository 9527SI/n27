import { readdirSync, readlinkSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { isPackageName } from './package-name.mjs';
import { info, localDirectory, manifestLimit, readManifest, readSmall, regular } from './project.mjs';

const stateName = '.pnpm-workspace-state-v1.json';

// A link-only package can expose a command. Accept generated pnpm wrappers
// and links pointing below one of these packages, never arbitrary .bin data.
// Check text and file types only. Nothing is executed or resolved on disk.
function commandLinks(modules, expected) {
  const bin = join(modules, '.bin');
  localDirectory(bin);
  const allowed = new Set();
  for (const [name, target] of expected) {
    allowed.add(target);
    allowed.add(join(modules, name));
  }
  function insidePackage(path) {
    let parent = dirname(resolve(bin, path));
    while (parent !== dirname(parent)) {
      if (allowed.has(parent)) return true;
      parent = dirname(parent);
    }
    return false;
  }
  const commands = readdirSync(bin);
  return commands.length > 0 && commands.every(name => {
    const path = join(bin, name);
    if (info(path)?.isSymbolicLink()) return insidePackage(readlinkSync(path));
    const text = new TextDecoder('utf-8', { fatal: true }).decode(readSmall(path, 128n * 1024n));
    if (!/^(?:#!\/bin\/sh\r?\nbasedir=|#!\/usr\/bin\/env pwsh\r?\n\$basedir=|@SETLOCAL\r?\n)/.test(text)) return false;
    for (const [, file] of text.matchAll(/"(?:\$basedir|%~dp0)[\\/]([^"\r\n]+)"/g)) {
      if (insidePackage(file)) return true;
    }
    return false;
  });
}

// Some initial installs containing only link: dependencies have no
// .modules.yaml. Recognize only the isolated, fully included shape written
// by the pinned engine. Compare link text without opening external targets.
function localLinks(root, modules, entries) {
  if (!entries.includes('.pnpm') || !entries.includes(stateName)) return false;
  const virtual = join(modules, '.pnpm');
  localDirectory(virtual);
  const files = readdirSync(virtual);
  if (files.length !== 1 || files[0] !== 'lock.yaml') return false;
  const state = readSmall(join(modules, stateName), manifestLimit);
  const { settings, projects } = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(state));
  if (settings?.nodeLinker !== 'isolated' || settings.excludeLinksFromLockfile !== false ||
      settings.dev !== true || settings.production !== true || settings.optional !== true ||
      !projects || typeof projects !== 'object' || Array.isArray(projects) || Object.keys(projects).length) return false;
  const lock = readSmall(join(root, 'pnpm-lock.yaml'), manifestLimit);
  if (!lock.equals(readSmall(join(virtual, 'lock.yaml'), manifestLimit)) ||
      !/^lockfileVersion: '9\.0'\r?\n/.test(lock.toString('utf8', 0, 32))) return false;

  const { pkg } = readManifest(root);
  const expected = new Map(), links = [];
  for (const kind of ['dependencies', 'devDependencies', 'optionalDependencies']) {
    for (const [name, spec] of Object.entries(pkg[kind] ?? {})) {
      if (!isPackageName(name) || typeof spec !== 'string' || !spec.startsWith('link:') ||
          !spec.slice(5).trim() || spec.includes('\0') || expected.has(name)) return false;
      expected.set(name, resolve(root, spec.slice(5)));
      links.push({ name, section: kind });
    }
  }
  if (!expected.size) return false;
  if (entries.includes('.bin') && !commandLinks(modules, expected)) return false;
  function matches(name) {
    const path = join(modules, name);
    const target = expected.get(name);
    if (!target || !info(path)?.isSymbolicLink()) return false;
    const actual = resolve(dirname(path), readlinkSync(path));
    if (relative(target, actual)) return false;
    expected.delete(name);
    return true;
  }
  for (const entry of entries) {
    if (entry === '.pnpm' || entry === stateName || entry === '.bin') continue;
    if (entry.startsWith('@')) {
      const scope = join(modules, entry);
      localDirectory(scope);
      const names = readdirSync(scope);
      if (!names.length || !names.every(name => matches(entry + '/' + name))) return false;
    } else if (!matches(entry)) return false;
  }
  return expected.size ? null : links;
}

// Only a discovery filter. The full check below still has to accept every
// candidate before refs can report a dependency or ask pnpm for a graph.
export function hasPnpmMarker(root) {
  const modules = join(root, 'node_modules');
  const meta = info(join(modules, '.modules.yaml'));
  if (meta) return meta.isFile();
  return info(join(modules, stateName))?.isFile() &&
    info(join(modules, '.pnpm'))?.isDirectory() &&
    info(join(modules, '.pnpm', 'lock.yaml'))?.isFile() &&
    info(join(root, 'pnpm-lock.yaml'))?.isFile();
}

export function checkModules(root) {
  const modules = join(root, 'node_modules');
  if (!info(modules)) return;
  localDirectory(modules);
  const meta = join(modules, '.modules.yaml');
  if (info(join(modules, stateName))) regular(join(modules, stateName));
  if (!info(meta)) {
    const entries = readdirSync(modules);
    if (entries.every(name => name === stateName)) return;
    try {
      const links = localLinks(root, modules, entries);
      if (links) return { links };
    } catch { /* Malformed or changing state is not a recognized installation. */ }
    throw new Error('Existing node_modules is not a recognized pnpm installation. Use a clean copy or review npm migration.');
  }
  const entry = regular(meta);
  const virtual = join(modules, '.pnpm');
  if (info(virtual)) {
    localDirectory(virtual);
    const internalLock = join(virtual, 'lock.yaml');
    if (info(internalLock)) regular(internalLock);
  }
  return { path: meta, entry };
}
