import { join } from 'node:path';
import { audit } from '../audit/index.mjs';
import { info, localDirectory, sameEntry } from '../project.mjs';
import { versionedStore } from '../store.mjs';
import { bytes, linkSummary } from './audit.mjs';

// The caller supplies the store already selected for this install. Do not
// resolve it again from settings or trust paths in the installed metadata.
export async function reuseSummary(root, store) {
  const modules = join(root, 'node_modules');
  if (!info(modules)) return 'N27 reuse · No installed node_modules tree to measure.';
  const tree = localDirectory(modules);
  if (tree.dev !== localDirectory(versionedStore(store)).dev) {
    return 'N27 reuse · The store is on another volume. Hard links cannot cross volumes.';
  }
  const { uniqueFileBytes, storeLookup } = await audit([root], { lookupStore: store, redact: true });
  const { sharedBytes, separateCopies } = storeLookup;
  const other = BigInt(uniqueFileBytes) - BigInt(sharedBytes) - BigInt(separateCopies.bytes);
  if (other < 0n) throw new Error('Inconsistent store totals.');
  return [
    'N27 reuse · ' + bytes(uniqueFileBytes) + ' by file ID',
    '  Linked to the store: ' + bytes(sharedBytes),
    '  Separate files matching the store: ' + bytes(separateCopies.bytes),
    '  No verified store match: ' + bytes(other),
    'File lengths include installed metadata. Separate files may share physical blocks.',
  ].join('\n');
}

// This optional, read-only measurement runs after verification and outside
// the write transaction. A failed measurement must never undo an install.
export async function reportReuse(root, store) {
  try {
    console.log(await reuseSummary(root, store));
  } catch {
    console.error('N27 reuse unavailable. Installation succeeded. Check access and run n27 audit --links-only --link-scope --redact.');
  }
}

// Compare the two installed trees in one metadata pass. Sharing with the
// store alone does not count as sharing with the build.
export async function runtimeSize(root, target) {
  const build = info(join(root, 'node_modules'));
  const roots = build ? [root, target] : [target];
  const dirs = roots.map(path => localDirectory(join(path, 'node_modules')));
  const seen = new Set();
  const result = await audit(roots, {
    linksOnly: true, projectSharing: true, linkScope: true, redact: true,
    scanEntry(stat, index) {
      if (stat.dev !== dirs[index].dev) throw new Error('Unexpected nested volume.');
      if (stat.ino && stat.isDirectory()) {
        const id = stat.dev + ':' + stat.ino;
        if (seen.has(id)) throw new Error('Repeated dependency directory.');
        seen.add(id);
      }
      return true;
    },
  });
  if (result.projects.length !== roots.length ||
      roots.some((path, i) => !sameEntry(dirs[i], localDirectory(join(path, 'node_modules')))) ||
      (!build && info(join(root, 'node_modules')))) throw new Error('Dependency directories changed.');
  const runtime = result.projects.at(-1).sharing;
  const lines = ['N27 runtime · node_modules by file ID', '  Runtime: ' + bytes(runtime.uniqueFileBytes)];
  if (build) {
    const source = result.projects[0].sharing;
    lines.push('  Build: ' + bytes(source.uniqueFileBytes),
      '  Shared by build and runtime: ' + bytes(runtime.sharedBytes),
      '  Build only: ' + bytes(source.onlyHereBytes),
      '  Runtime only: ' + bytes(runtime.onlyHereBytes),
      '    ' + linkSummary(runtime.onlyHereLinks),
      '  Combined: ' + bytes(result.uniqueFileBytes));
  } else {
    lines.push('  No build node_modules to compare.', '  ' + linkSummary(runtime.onlyHereLinks));
  }
  lines.push('File lengths exclude the store and application code. Other links and copy-on-write can affect disk use.');
  return lines.join('\n');
}
