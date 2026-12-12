import { relative, sep } from 'node:path';
import { isPackageName } from '../package-name.mjs';

// Directory names match the physical package filter. The closest node_modules
// boundary also covers npm nesting and pnpm's versioned virtual store.
export function packageAt(root, directory) {
  const parts = relative(root, directory).split(sep);
  const start = parts.lastIndexOf('node_modules') + 1;
  const length = parts[start]?.startsWith('@') ? 2 : 1;
  const name = parts.slice(start, start + length).join('/');
  if (!isPackageName(name)) return null;
  return { name, atRoot: parts.length === start + length };
}

export class PackageTotals {
  #bytes = 0n;
  #packages = new Map();

  // Only charge an entire content group when all aliases and all copies
  // agree on a single owner. An ambiguous LICENSE contributes to no package.
  collect(groups) {
    for (const { owner, bytes, copies } of groups) {
      if (!owner || !bytes) continue;
      let entry = this.#packages.get(owner);
      if (!entry) {
        entry = { name: owner, bytes: 0n, duplicateGroups: 0, extraFiles: 0 };
        this.#packages.set(owner, entry);
      }
      entry.bytes += bytes;
      entry.duplicateGroups++;
      entry.extraFiles += copies - 1;
      this.#bytes += bytes;
    }
  }

  report(limit, duplicate, redact) {
    const rows = [...this.#packages.values()];
    rows.sort((a, b) => {
      if (a.bytes !== b.bytes) return a.bytes > b.bytes ? -1 : 1;
      return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
    });
    let shown = 0n;
    const topPackages = rows.slice(0, limit).map(({ name, bytes, duplicateGroups, extraFiles }) => {
      shown += bytes;
      return { ...(!redact && { name }), duplicateBytes: String(bytes), duplicateGroups, extraFiles };
    });
    return {
      topPackages,
      otherPackageDuplicateBytes: String(this.#bytes - shown),
      unattributedDuplicateBytes: String(duplicate - this.#bytes),
    };
  }
}
