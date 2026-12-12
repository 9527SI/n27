import { join } from 'node:path';
import { audit } from '../audit/index.mjs';
import { physicalEntries } from '../audit/walk.mjs';
import { info, localDirectory, sameEntry } from '../project.mjs';
import { versionedStore } from '../store.mjs';
import { bytes, linkSummary } from './audit.mjs';

// The caller supplies the store already selected for this install. Do not
// resolve it again from settings or trust paths in the installed metadata.
export async function reuseSummary(root, store) {
  const modules = join(root, 'node_modules');
  if (!info(modules)) return 'N27 reuse · No installed node_modules tree to measure.';
  const tree = localDirectory(modules);
  const version = versionedStore(store);
  if (tree.dev !== localDirectory(version).dev || tree.dev !== localDirectory(join(version, 'files')).dev) {
    return 'N27 reuse · The store is on another volume. Hard links cannot cross volumes.';
  }
  const { uniqueFileBytes, storeLookup } = await audit([root], {
    lookupStore: store, redact: true, scanEntry: physicalEntries([tree]),
  });
  if (!sameEntry(tree, localDirectory(modules))) throw new Error('Dependency directory changed.');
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
export async function measureRuntime(root, target) {
  const build = info(join(root, 'node_modules'));
  const roots = build ? [root, target] : [target];
  const dirs = roots.map(path => localDirectory(join(path, 'node_modules')));
  const result = await audit(roots, {
    linksOnly: true, projectSharing: true, linkScope: true, redact: true,
    scanEntry: physicalEntries(dirs),
  });
  if (result.projects.length !== roots.length ||
      roots.some((path, i) => !sameEntry(dirs[i], localDirectory(join(path, 'node_modules')))) ||
      (!build && info(join(root, 'node_modules')))) throw new Error('Dependency directories changed.');
  // Only return anonymous byte counts. The source and target paths are
  // deliberately excluded even when the caller asks for JSON.
  const project = ({ sharing: row }) => ({
    uniqueFileBytes: row.uniqueFileBytes,
    sharedBytes: row.sharedBytes,
    onlyHereBytes: row.onlyHereBytes,
    onlyHereLinks: row.onlyHereLinks,
  });
  return {
    runtime: project(result.projects.at(-1)), build: build ? project(result.projects[0]) : null,
    combinedUniqueFileBytes: result.uniqueFileBytes,
  };
}

export function formatRuntimeSize({ runtime, build, combinedUniqueFileBytes }) {
  const lines = ['N27 runtime · node_modules by file ID', '  Runtime: ' + bytes(runtime.uniqueFileBytes)];
  if (build) {
    lines.push('  Build: ' + bytes(build.uniqueFileBytes),
      '  Shared by build and runtime: ' + bytes(runtime.sharedBytes),
      '  Build only: ' + bytes(build.onlyHereBytes),
      '  Runtime only: ' + bytes(runtime.onlyHereBytes),
      '    ' + linkSummary(runtime.onlyHereLinks),
      '  Combined: ' + bytes(combinedUniqueFileBytes));
  } else {
    lines.push('  No build node_modules to compare.', '  ' + linkSummary(runtime.onlyHereLinks));
  }
  lines.push('File lengths exclude the store and application code. Other links and copy-on-write can affect disk use.');
  return lines.join('\n');
}
