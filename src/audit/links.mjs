export const linkKey = s => s.nlink > 1n && s.ino !== 0n ? s.dev + ':' + s.ino : null;

// st_blocks uses 512-byte units. Zero is valid even for nonempty files.
// An ID shared by two trees must have one consistent allocation before
// subtracting their overlap. Unknown metadata never stands in for zero.
export function fileAllocation({ ino, nlink, blocks }, prior) {
  if (!ino || nlink < 1n || typeof blocks !== 'bigint' || blocks < 0n) return null;
  if (typeof prior?.blocks === 'bigint' && prior.blocks >= 0n && prior.blocks !== blocks) {
    throw new Error('Hard link allocation changed during audit. Pause other writers and rerun.');
  }
  return blocks * 512n;
}

// The same ID can be observed in another project or later in the store.
// Keep only its identity checks, never a second copy of the path or data.
export function linkSnapshot({ size, nlink, mtimeNs, ctimeNs }, file) {
  return { file, size, nlink, mtimeNs, ctimeNs, remaining: nlink - 1n };
}

export function countAlias(entry, stat) {
  if (stat.nlink !== entry.nlink || stat.size !== entry.size || !entry.remaining ||
      stat.mtimeNs !== entry.mtimeNs || stat.ctimeNs !== entry.ctimeNs) {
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
    return row === this.#outside ? linkSnapshot(stat, file) : null;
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
  #scope;
  #common = { files: 0, bytes: 0n, storeShared: 0n, separate: 0n };

  constructor(count, scope = false, allocation = false) {
    this.#scope = scope;
    this.#rows = Array.from({ length: count }, () => ({
      unique: 0n, shared: 0n, storeShared: 0n, separate: 0n, within: 0n, unknown: 0n,
      withinAllocated: scope && allocation ? 0n : undefined,
    }));
  }

  first(project, { size, ino, nlink }, entry, allocated) {
    const row = this.#rows[project];
    row.unique += size;
    if (this.#scope) {
      if (allocated === null) row.withinAllocated = null;
      if (!ino || nlink < 1n) row.unknown += size;
      else if (nlink === 1n) this.#within(row, size, allocated);
    }
    if (entry) {
      entry.lastProject = project;
      entry.projectRow = row;
    }
    return row;
  }

  #within(row, size, allocated) {
    row.within += size;
    if (typeof row.withinAllocated === 'bigint') row.withinAllocated += allocated;
  }

  again(project, entry, allocated) {
    if (this.#scope && allocated === null) this.#rows[project].withinAllocated = null;
    if (entry.lastProject === project) {
      // LinkScope has consumed this alias. Only the final name of an ID
      // confined to one project can promote it to the within count.
      if (this.#scope && !entry.remaining && entry.projectRow !== this.#common) {
        this.#within(entry.projectRow, entry.size, allocated);
      }
      return;
    }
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
    const { unique, shared, storeShared, separate, within, unknown, withinAllocated } = this.#rows[project];
    return {
      uniqueFileBytes: String(unique), sharedBytes: String(shared), onlyHereBytes: String(unique - shared),
      ...(this.#scope && { onlyHereLinks: {
        withinScanBytes: String(within), alsoOutsideBytes: String(unique - shared - within - unknown),
        unknownBytes: String(unknown),
      } }),
      ...(withinAllocated !== undefined && {
        withinProjectAllocatedBytes: withinAllocated === null ? null : String(withinAllocated),
      }),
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
