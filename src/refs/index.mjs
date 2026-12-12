import { lstat, realpath } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { listInstalled } from '../engine/pnpm.mjs';
import { manifestReader, plainVersion } from './manifest.mjs';
import { checkModules } from '../project.mjs';
import { isPackageName } from '../package-name.mjs';

export const refsUsage = 'n27 refs [--json] [--redact] [--package NAME] [--multiple-versions] [--children] [project ...]';
const sections = ['dependencies', 'devDependencies', 'optionalDependencies', 'unsavedDependencies'];

export function parseRefsArgs(argv) {
  const roots = [];
  let json = false, filter = null, children = false, redact = false, multipleVersions = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--json') json = true;
    else if (arg === '--redact') redact = true;
    else if (arg === '--children') children = true;
    else if (arg === '--multiple-versions') multipleVersions = true;
    else if (arg === '--') {
      roots.push(...argv.slice(i + 1));
      break;
    }
    else if (arg === '--package') {
      if (filter || !isPackageName(argv[i + 1])) throw new Error('Pass one exact package name to --package.');
      filter = argv[++i];
    } else if (arg.startsWith('-')) {
      throw new Error('Usage: ' + refsUsage);
    } else roots.push(arg);
  }
  if (children && !roots.length) throw new Error('--children requires an explicit parent directory.');
  return { roots: roots.length ? roots : [process.cwd()], filter, json, children, redact, multipleVersions };
}

function deps(node) {
  return sections.flatMap(section => Object.entries(node?.[section] ?? {}));
}

function* groupedEntries(tree, filter) {
  const stack = deps(tree).map(([key, node]) => ({ key, node, kind: 'direct' }));
  let batch = [];
  while (stack.length) {
    const { key, node, kind } = stack.pop();
    for (const [name, child] of deps(node)) stack.push({ key: name, node: child, kind: 'transitive' });
    const name = node?.from ?? key;
    const supported = isPackageName(name);
    if (supported && filter && filter !== name && filter !== key) continue;
    batch.push({ name: supported ? name : null, node, kind });
    if (batch.length === 4) {
      yield batch;
      batch = [];
    }
  }
  if (batch.length) yield batch;
}

export async function refs(inputs, filter = null, probe = listInstalled, { redact = false, multipleVersions = false } = {}) {
  const projects = [], packages = new Map(), warnings = new Set(), seen = new Set();
  const names = new Map();
  function label(name) {
    if (!redact) return name;
    if (!names.has(name)) names.set(name, 'package-' + (names.size + 1));
    return names.get(name);
  }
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
    checkModules(root);
    const result = await probe(root);
    if (result.length !== 1 || typeof result[0]?.path !== 'string' || relative(root, result[0].path) !== '') {
      throw new Error('Unexpected project scope from pnpm list for ' + root);
    }
    const project = redact ? 'project-' + (projects.length + 1) : root;
    projects.push(project);
    const read = manifestReader(modules);
    for (const batch of groupedEntries(result[0], filter)) {
      // Drain all reads on failure. Apply results in input order so aliases,
      // redacted labels and warnings are independent of filesystem timing.
      const results = await Promise.allSettled(batch.map(({ name, node }) => name && read(node?.path)));
      for (const [i, { name, node, kind }] of batch.entries()) {
        if (!name) {
          warnings.add(project + ': unsupported dependency entry was omitted.');
          continue;
        }
        if (results[i].status === 'rejected') throw results[i].reason;
        const actual = results[i].value;
        const listed = plainVersion(node?.version);
        const verified = actual?.name === name && (!listed || actual.version === listed);
        if (!verified) warnings.add(project + ': ' + label(name) + ' has an external, invalid, missing, or mismatched package manifest.');
        const version = actual?.name === name ? actual.version : listed;
        const id = JSON.stringify([name, version]);
        if (!packages.has(id)) packages.set(id, { name, version, projects: new Map() });
        const use = packages.get(id).projects;
        if (!use.has(project)) use.set(project, { path: project, kinds: new Set(), verified: true });
        use.get(project).kinds.add(kind);
        use.get(project).verified &&= verified;
      }
    }
  }
  const ordered = [...packages.values()].sort((a, b) =>
    a.name.localeCompare(b.name) || (a.version ?? '').localeCompare(b.version ?? ''));
  const confirmed = new Map(), versionLabels = new Map();
  if (multipleVersions) {
    for (const pkg of ordered) {
      if (pkg.version && [...pkg.projects.values()].some(p => p.verified)) {
        confirmed.set(pkg.name, (confirmed.get(pkg.name) ?? 0) + 1);
      }
    }
  }
  const selected = [];
  for (const pkg of ordered) {
    if (multipleVersions && !(confirmed.get(pkg.name) >= 2)) continue;
    let version = pkg.version;
    if (redact && version) {
      const count = (versionLabels.get(pkg.name) ?? 0) + 1;
      versionLabels.set(pkg.name, count);
      version = 'version-' + count;
    }
    selected.push({
      name: label(pkg.name), version,
      projects: [...pkg.projects.values()].map(u => ({ path: u.path, kinds: [...u.kinds].sort(), verified: u.verified })),
    });
  }
  return {
    scope: 'selected-installed-projects',
    cleanupSafe: false,
    projects,
    packages: selected,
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
  return rows.map(row => row.replace(/[\u0000-\u001f\u007f-\u009f]/g, '\ufffd')).join('\n');
}
