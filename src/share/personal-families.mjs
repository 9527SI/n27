import { sameEntry } from '../project.mjs';

// A file ID on the chosen volume is the unit of space and replacement. Keep
// all its names together, including when a package or project is excluded.
export function families(rows) {
  const groups = new Map();
  for (const row of rows) {
    const id = row.stat.ino;
    const batch = groups.get(id);
    if (batch) batch.push(row);
    else groups.set(id, [row]);
  }
  return [...groups.values()];
}

export function completeFamily(rows) {
  const first = rows[0].stat;
  return BigInt(rows.length) === first.nlink && new Set(rows.map(r => r.key)).size === rows.length &&
    rows.every(({ stat: s }) => sameEntry(first, s) && s.size === first.size && s.nlink === first.nlink &&
      s.mtimeNs === first.mtimeNs && s.ctimeNs === first.ctimeNs && s.birthtimeNs === first.birthtimeNs);
}

// Check both before hashing and again after filtering on access/security.
// Matching content is never enough to adopt a subset of a shared source.
export function closedRows(rows, stats) {
  const result = [];
  for (const group of families(rows)) {
    if (group.length > 900 || group[0].stat.nlink > 900n) stats.linkLimit += group.length;
    else if (!completeFamily(group)) stats.outsideSelection += group.length;
    else result.push(...group);
  }
  return result;
}

export function selectFamilies(rows, limit, stats) {
  const chosen = [];
  const groups = families(rows);
  // Name capacity is limited. Prefer more distinct physical copies.
  groups.sort((a, b) => a.length - b.length);
  for (const group of groups) {
    if (chosen.length + group.length > limit) stats.linkLimit += group.length;
    else chosen.push(...group);
  }
  return chosen;
}

export function countSources(rows) {
  const seen = new Set();
  return rows.filter(row => {
    if (seen.has(row.stat.ino)) return false;
    seen.add(row.stat.ino);
    return true;
  });
}
