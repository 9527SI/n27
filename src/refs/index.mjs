import { realpath } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { listInstalled } from '../engine/pnpm.mjs';
import { manifestReader } from './manifest.mjs';
import { plainVersion } from '../installed-manifest.mjs';
import { describeRoutes, Routes, step } from './routes.mjs';
import { checkModules } from '../modules.mjs';
import { isPackageName } from '../package-name.mjs';

export const refsUsage = 'n27 refs [--json] [--redact] [--package NAME | --why NAME] [--multiple-versions] [--children] [project ...]';
const sections = ['dependencies', 'devDependencies', 'optionalDependencies', 'unsavedDependencies'];

export function parseRefsArgs(argv) {
  const roots = [];
  let json = false, filter = null, children = false, redact = false, multipleVersions = false, why = false;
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
    else if (arg === '--package' || arg === '--why') {
      if (filter || !isPackageName(argv[i + 1])) throw new Error('Pass one exact package name using --package or --why.');
      why = arg === '--why';
      filter = argv[++i];
    } else if (arg.startsWith('-')) {
      throw new Error('Usage: ' + refsUsage);
    } else roots.push(arg);
  }
  if (children && !roots.length) throw new Error('--children requires an explicit parent directory.');
  return { roots: roots.length ? roots : [process.cwd()], filter, json, children, redact, multipleVersions, why };
}

function pushChildren(stack, parent, kind, route) {
  for (const section of sections) {
    const children = parent?.[section];
    if (!children || typeof children !== 'object' || Array.isArray(children)) continue;
    for (const [key, node] of Object.entries(children)) {
      stack.push({ key, node, kind, section, route });
    }
  }
}

// Link-only installs have no pnpm graph inside node_modules. Retain just
// the manifest keys whose link text and installation state already matched.
function* directLinks(links, filter, trace) {
  for (const { name, section } of links) {
    if (filter && filter !== name) continue;
    yield [{ name, kind: 'direct', trail: trace && step(null, section, name) }];
  }
}

function* groupedEntries(tree, filter, trace) {
  const stack = [];
  pushChildren(stack, tree, 'direct');
  let batch = [];
  while (stack.length) {
    const { key, node, kind, section, route } = stack.pop();
    if (trace && node?.deduped && node.dedupedDependenciesCount > 0) trace.collapsed = true;
    const trail = trace && step(route, section, key);
    pushChildren(stack, node, 'transitive', trail);
    const name = node?.from ?? key;
    const supported = isPackageName(name);
    if (supported && filter && filter !== name && filter !== key) continue;
    batch.push({ name: supported ? name : null, node, kind, trail });
    if (batch.length === 4) {
      yield batch;
      batch = [];
    }
  }
  if (batch.length) yield batch;
}

export async function refs(inputs, filter = null, probe = listInstalled, { redact = false, multipleVersions = false, why = false } = {}) {
  if (why && !isPackageName(filter)) throw new Error('Pass one exact package name to --why.');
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
    const layout = checkModules(root);
    if (!layout) throw new Error('No supported local pnpm installation in ' + root);
    let tree;
    if (!layout.links) {
      const result = await probe(root);
      if (result.length !== 1 || typeof result[0]?.path !== 'string' || relative(root, result[0].path) !== '') {
        throw new Error('Unexpected project scope from pnpm list for ' + root);
      }
      tree = result[0];
    }
    const project = redact ? 'project-' + (projects.length + 1) : root;
    projects.push(project);
    if (layout.links) warnings.add(project + ': direct link declarations only. Targets and their dependencies were not inspected.');
    const read = layout.links ? () => ({ issue: 'local-link' }) : manifestReader(modules);
    const trace = why ? { collapsed: false } : null;
    const entries = layout.links ? directLinks(layout.links, filter, trace) : groupedEntries(tree, filter, trace);
    for (const batch of entries) {
      // Drain all reads on failure. Apply results in input order so aliases,
      // redacted labels and warnings are independent of filesystem timing.
      const results = await Promise.allSettled(batch.map(({ name, node }) => name && read(node?.path)));
      for (const [i, { name, node, kind, trail }] of batch.entries()) {
        if (!name) {
          warnings.add(project + ': unsupported dependency entry was omitted.');
          continue;
        }
        if (results[i].status === 'rejected') throw results[i].reason;
        const actual = results[i].value;
        const listed = plainVersion(node?.version);
        const issue = actual.issue ?? (actual.name !== name ? 'name-mismatch' :
          listed && actual.version !== listed ? 'version-mismatch' : null);
        const version = actual.name === name ? actual.version : listed;
        const id = JSON.stringify([name, version]);
        if (!packages.has(id)) packages.set(id, { name, version, projects: new Map() });
        const use = packages.get(id).projects;
        if (!use.has(project)) use.set(project, {
          path: project, kinds: new Set(), routes: why ? new Routes() : null,
        });
        const current = use.get(project);
        current.kinds.add(kind);
        if (issue) {
          if (!layout.links) warnings.add(project + ': ' + label(name) + ' has an external, invalid, missing, or mismatched package manifest.');
          current.issues ??= new Set();
          current.issues.add(issue);
        }
        current.routes?.add(trail);
      }
    }
    if (trace?.collapsed) warnings.add(project + ': pnpm collapsed shared branches. Some routes may be missing.');
  }
  const ordered = [...packages.values()].sort((a, b) =>
    a.name.localeCompare(b.name) || (a.version ?? '').localeCompare(b.version ?? ''));
  const confirmed = new Map(), versionLabels = new Map();
  if (multipleVersions) {
    for (const pkg of ordered) {
      if (pkg.version && [...pkg.projects.values()].some(p => !p.issues)) {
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
      projects: [...pkg.projects.values()].map(u => ({
        path: u.path, kinds: [...u.kinds].sort(), verified: !u.issues,
        ...(u.issues && { issues: [...u.issues].sort() }), ...u.routes?.report(label),
      })),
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
    for (const u of p.projects) {
      const suffix = u.verified ? '' : ' · unverified' + (u.issues ? ' (' + u.issues.join(', ') + ')' : '');
      rows.push('  ' + u.path + ' [' + u.kinds.join(', ') + suffix + ']');
      if (u.via) rows.push(...describeRoutes(u));
    }
  }
  if (result.packages.some(p => p.projects.some(u => u.via))) {
    rows.push('Routes show examples. Verification covers the target manifest only.');
  }
  if (!result.packages.length) rows.push('No matching dependencies in this scan.');
  for (const w of result.warnings) rows.push('Warning: ' + w);
  rows.push('Read-only. Not a complete store inventory or a safe-delete list.');
  return rows.map(row => row.replace(/[\u0000-\u001f\u007f-\u009f]/g, '\ufffd')).join('\n');
}
