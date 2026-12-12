import { lstat, readFile, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { listInstalled } from '../engine/pnpm.mjs';

const packageName = /^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/i;
const safeVersion = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,149}$/;
const sections = ['dependencies', 'devDependencies', 'optionalDependencies', 'unsavedDependencies'];
const within = (parent, child) => {
  const r = relative(parent, child);
  return r === '' || (!isAbsolute(r) && r !== '..' && !r.startsWith('..' + sep));
};

export function parseRefsArgs(argv) {
  const roots = [];
  let json = false, filter = null;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--json') json = true;
    else if (arg === '--package') {
      if (filter || !packageName.test(argv[i + 1] ?? '')) throw new Error('Pass one exact package name to --package.');
      filter = argv[++i];
    } else if (arg.startsWith('-')) {
      throw new Error('Usage: n27 refs [--json] [--package NAME] [project ...]');
    } else roots.push(arg);
  }
  return { roots: roots.length ? roots : [process.cwd()], filter, json };
}

function deps(node) {
  return sections.flatMap(section => Object.entries(node?.[section] ?? {}));
}

export async function refs(inputs, filter = null, probe = listInstalled) {
  const projects = [], packages = new Map(), warnings = new Set(), seen = new Set();
  for (const input of inputs) {
    const root = await realpath(resolve(input));
    if (seen.has(root)) continue;
    seen.add(root);
    const modules = join(root, 'node_modules');
    const modInfo = await lstat(modules).catch(e => {
      if (e.code !== 'ENOENT') throw e;
      return null;
    });
    const meta = modInfo?.isDirectory() && !modInfo.isSymbolicLink()
      ? await lstat(join(modules, '.modules.yaml')).catch(e => {
        if (e.code !== 'ENOENT') throw e;
        return null;
      }) : null;
    if (!meta?.isFile() || meta.isSymbolicLink()) {
      throw new Error('No supported local pnpm installation in ' + root + '; not scanning an uninstalled project.');
    }
    const result = await probe(root);
    if (result.length !== 1 || typeof result[0]?.path !== 'string' || relative(root, result[0].path) !== '') {
      throw new Error('Unexpected project scope from pnpm list for ' + root);
    }
    projects.push(root);
    const stack = deps(result[0]).map(([key, node]) => ({ key, node, kind:'direct' }));
    const manifestCache = new Map();
    while (stack.length) {
      const { key, node, kind } = stack.pop();
      for (const [name, child] of deps(node)) stack.push({ key:name, node:child, kind:'transitive' });
      const name = node?.from ?? key;
      if (typeof name !== 'string' || !packageName.test(name)) {
        warnings.add(root + ': unsupported dependency entry was omitted.');
        continue;
      }
      if (filter && filter !== name && filter !== key) continue;
      const p = node?.path;
      let actual = null;
      if (typeof p === 'string' && isAbsolute(p) && within(modules, p)) {
        if (!manifestCache.has(p)) {
          let info = null;
          try {
            const resolved = await realpath(p);
            if (within(modules, resolved)) {
              const manifest = join(resolved, 'package.json');
              const manifestInfo = await lstat(manifest);
              if (manifestInfo.isFile() && !manifestInfo.isSymbolicLink()) {
                const installed = JSON.parse(await readFile(manifest, 'utf8'));
                if (installed.name === name && typeof installed.version === 'string' && safeVersion.test(installed.version)) {
                  info = installed.version;
                }
              }
            }
          } catch(e) {
            if (!['ENOENT','EACCES','EPERM','ENOTDIR'].includes(e.code) && !(e instanceof SyntaxError)) throw e;
          }
          manifestCache.set(p, info);
        }
        actual = manifestCache.get(p);
      }
      if (!actual) warnings.add(root + ': ' + name + ' has an external, missing, or unverified package manifest.');
      const version = actual ?? (typeof node?.version === 'string' && safeVersion.test(node.version) ? node.version : null);
      const id = JSON.stringify([name, version]);
      if (!packages.has(id)) packages.set(id, { name, version, projects:new Map() });
      const use = packages.get(id).projects;
      if (!use.has(root)) use.set(root, { path:root, kinds:new Set(), verified:true });
      use.get(root).kinds.add(kind);
      use.get(root).verified &&= Boolean(actual);
    }
  }
  return {
    scope: 'selected-installed-projects',
    cleanupSafe: false,
    projects,
    packages: [...packages.values()].sort((a,b) => a.name.localeCompare(b.name) || (a.version ?? '').localeCompare(b.version ?? '')).map(p=>({
      name:p.name, version:p.version,
      projects: [...p.projects.values()].map(u=>({path:u.path,kinds:[...u.kinds].sort(),verified:u.verified})),
    })),
    warnings: [...warnings],
  };
}

export function printRefs(result) {
  const rows = ['Selected installed projects: ' + result.projects.length];
  for (const p of result.packages) {
    rows.push(p.name + '@' + (p.version ?? '?'));
    for (const u of p.projects) rows.push('  ' + u.path + ' [' + u.kinds.join(', ') + (u.verified ? '' : '; unverified') + ']');
  }
  if (!result.packages.length) rows.push('No matching dependencies in this scan.');
  for (const w of result.warnings) rows.push('Warning: ' + w);
  rows.push('Read-only. Not a complete store inventory or a safe-delete list.');
  return rows.join('\n');
}
