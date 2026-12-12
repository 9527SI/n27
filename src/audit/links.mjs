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
