import { lstatSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { hasPnpmMarker } from '../modules.mjs';

const entry = path => lstatSync(path, { throwIfNoEntry: false });

// Deliberately shallow. Do not walk source trees, hidden directories or links.
export function childProjects(parents, { installed = false, pnpm = false } = {}) {
  if (!parents.length) throw new Error('--children requires an explicit parent directory.');
  const projects = new Set();
  for (const parent of parents) {
    const path = resolve(parent);
    if (!entry(path)?.isDirectory()) throw new Error('Expected a physical parent directory: ' + path);
    for (const name of readdirSync(path).sort()) {
      if (name.startsWith('.') || name.toLowerCase() === 'node_modules') continue;
      const root = join(path, name);
      if (!entry(root)?.isDirectory() || !entry(join(root, 'package.json'))?.isFile()) continue;
      if ((installed || pnpm) && !entry(join(root, 'node_modules'))?.isDirectory()) continue;
      if (pnpm && !hasPnpmMarker(root)) continue;
      projects.add(root);
    }
  }
  if (!projects.size) {
    const kind = pnpm ? 'installed pnpm projects' : installed ? 'installed projects' : 'projects';
    throw new Error('No eligible ' + kind + ' found directly under the selected directories.');
  }
  return [...projects];
}
