import { closeSync, fsyncSync, openSync, writeFileSync } from 'node:fs';
import { readSmall, regular, sameEntry } from '../project.mjs';
import { sha } from './projects.mjs';

const format = 'n27-personal-1';
const limit = 128n * 1024n * 1024n;
const digest = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
const decimal = value => typeof value === 'string' && /^\d{1,20}$/.test(value);
const invalid = () => { throw new Error('Invalid personal recovery index, store or account.'); };

// A path is recovered by matching its token in a fresh, scoped inventory.
// The store object is the protected, uncompressed source for detaching a link.
export function encodeIndex(options, groups) {
  const data = {
    format, binding: options.binding, minBytes: options.minBytes, native: !!options.native,
    records: groups.map(g => [g.hash, g.fresh, g.anchor ? String(g.anchor.stat.ino) : '0'.repeat(20),
      g.rows.map(r => [r.key, String(r.stat.mtimeNs)])]),
  };
  const bytes = Buffer.from(JSON.stringify({ data, checksum: sha(JSON.stringify(data)) }));
  if (BigInt(bytes.length) > limit) throw new Error('Personal index too large. Select fewer projects.');
  return bytes;
}

export function writeIndex(dir, options, groups) {
  dir.verify();
  const bytes = encodeIndex(options, groups);
  const fd = openSync(dir.index, 'wx', 0o600);
  try { writeFileSync(fd, bytes); fsyncSync(fd); } finally { closeSync(fd); }
  return readIndex(dir, options, sha(bytes));
}

export function readIndex(dir, options, expected) {
  dir.verify();
  const stat = regular(dir.index);
  const raw = readSmall(dir.index, limit, stat);
  const hash = sha(raw);
  if (expected && hash !== expected) invalid();
  const { data, checksum } = JSON.parse(raw);
  if (!data || data.format !== format || data.binding !== options.binding ||
      !Number.isSafeInteger(data.minBytes) || data.minBytes < 1 || data.minBytes > 67108864 ||
      typeof data.native !== 'boolean' || !Array.isArray(data.records) || data.records.length > 650000 ||
      checksum !== sha(JSON.stringify(data))) invalid();
  const prior = new Map(), objects = new Set();
  for (const record of data.records) {
    if (!Array.isArray(record) || record.length !== 4) invalid();
    const [address, fresh, ino, files] = record;
    if (!digest(address) || objects.has(address) || typeof fresh !== 'boolean' || !decimal(ino) ||
        !Array.isArray(files) || files.length < 1 || files.length > 900) invalid();
    objects.add(address);
    for (const entry of files) {
      if (!Array.isArray(entry) || entry.length !== 2 || !digest(entry[0]) || prior.has(entry[0]) ||
          !decimal(entry[1])) invalid();
      prior.set(entry[0], { address, fresh, ino, modified: entry[1] });
    }
  }
  options.minBytes = data.minBytes;
  options.native = data.native;
  function verify(full = false) {
    dir.verify();
    const now = regular(dir.index);
    if (!sameEntry(stat, now) || stat.size !== now.size || stat.ctimeNs !== now.ctimeNs ||
        stat.mtimeNs !== now.mtimeNs || (full && sha(readSmall(dir.index, limit, now)) !== hash)) {
      throw new Error('Personal recovery index changed.');
    }
  }
  return { prior, hash, stat, verify };
}
