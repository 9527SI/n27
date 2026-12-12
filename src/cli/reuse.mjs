import { join } from 'node:path';
import { audit } from '../audit/index.mjs';
import { info, localDirectory } from '../project.mjs';
import { versionedStore } from '../store.mjs';
import { bytes } from './audit.mjs';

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
