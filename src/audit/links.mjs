export const linkKey = s => s.nlink > 1n && s.ino !== 0n ? s.dev + ':' + s.ino : null;

export function countAlias(entry, stat) {
  if (stat.nlink !== entry.nlink || stat.size !== entry.size || !entry.remaining) {
    throw new Error('Hard links changed during audit. Pause other writers and rerun.');
  }
  return --entry.remaining;
}

// A hard link has no direction. Compare the filesystem link count with the
// number of selected paths for each ID, without looking for other names.
export class LinkScope {
  #within = { files: 0, bytes: 0n };
  #outside = { files: 0, bytes: 0n };
  #unknown = { files: 0, bytes: 0n };

  // Keep alias state in the existing file-ID index. Singletons and records
  // without a reliable identity never need a second map entry.
  first(stat, file) {
    const { ino, nlink, size } = stat;
    const row = ino === 0n || nlink < 1n ? this.#unknown :
      nlink === 1n ? this.#within : this.#outside;
    row.files++;
    row.bytes += size;
    return row === this.#outside ? { file, size, nlink, remaining: nlink - 1n } : null;
  }

  again(entry, stat) {
    if (countAlias(entry, stat) === 0n) {
      this.#outside.files--;
      this.#outside.bytes -= entry.size;
      this.#within.files++;
      this.#within.bytes += entry.size;
    }
    return entry.file;
  }

  report() {
    const row = ({ files, bytes }) => ({ files, bytes: String(bytes) });
    return { withinScan: row(this.#within), alsoOutside: row(this.#outside), unknown: row(this.#unknown) };
  }
}

// Projects are walked sequentially, even when directories inside a project
// run concurrently. Remember just the last project for each linked file ID.
// Only the second distinct project needs to update the first one's totals.
export class ProjectSharing {
  #rows;
  #common = { files: 0, bytes: 0n, storeShared: 0n, separate: 0n };

  constructor(count) {
    this.#rows = Array.from({ length: count }, () => ({ unique: 0n, shared: 0n, storeShared: 0n, separate: 0n }));
  }

  first(project, size, entry) {
    const row = this.#rows[project];
    row.unique += size;
    if (entry) {
      entry.lastProject = project;
      entry.projectRow = row;
    }
    return row;
  }

  again(project, entry) {
    if (entry.lastProject === project) return;
    const { size } = entry;
    if (entry.projectRow !== this.#common) {
      entry.projectRow.shared += size;
      this.#common.bytes += size;
      this.#common.files++;
      // Store results partition project IDs into disjoint groups. The
      // second project moves this ID to the common group permanently.
      entry.projectRow = this.#common;
      if (entry.file?.attribution) entry.file.attribution.project = this.#common;
    }
    this.#rows[project].unique += size;
    this.#rows[project].shared += size;
    entry.lastProject = project;
  }

  row(project, store) {
    const { unique, shared, storeShared, separate } = this.#rows[project];
    return {
      uniqueFileBytes: String(unique), sharedBytes: String(shared), onlyHereBytes: String(unique - shared),
      ...(store && { onlyHereStoreSharedBytes: String(storeShared) }),
      ...(store?.separateCopies && { onlyHereStoreCopyBytes: String(separate) }),
    };
  }

  total(store) {
    const { files, bytes, storeShared, separate } = this.#common;
    return {
      files, bytes: String(bytes),
      ...(store && { storeSharedBytes: String(storeShared) }),
      ...(store?.separateCopies && { storeCopyBytes: String(separate) }),
    };
  }
}
