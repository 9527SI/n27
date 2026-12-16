import { closeSync, fsyncSync, mkdirSync, openSync, readSync, writeSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { contains } from '../audit/store.mjs';
import { info, localDirectory, physicalPath, readSmall, regular, sameEntry } from '../project.mjs';
import { fileId, reserved, sha } from './projects.mjs';
import { content } from './plan.mjs';

const limit = 128 * 1024 * 1024;
const identities = projects => projects.map(p => p.identity);

// Only two fixed filenames are ever opened from recovery data. In particular,
// a saved record cannot choose which project, path or volume to modify.
export function recoveryDir(input, projects, create) {
  const path = resolve(input);
  const parent = dirname(path);
  const before = localDirectory(parent);
  if (path === parent || reserved(path) || relative(parent, physicalPath(parent)) ||
      projects.some(p => contains(p.root, path) || contains(path, p.root)) ||
      (process.platform === 'win32' && (!/^[a-z]:\\/i.test(path) || /[:. ]$/.test(path) || path.slice(2).includes(':')))) {
    throw new Error('Use a dedicated recovery directory outside all projects.');
  }
  if (create) {
    if (info(path)) throw new Error('Recovery directory must be new.');
    mkdirSync(path, { mode: 0o700 });
  }
  const dir = localDirectory(path);
  function verify() {
    if (!dir.ino || !sameEntry(before, localDirectory(parent)) || !sameEntry(dir, localDirectory(path)) ||
        relative(path, physicalPath(path))) throw new Error('Recovery directory changed.');
  }
  verify();
  return { path, verify, index: join(path, 'index.json'), data: join(path, 'contents.deflate') };
}

function writeAll(fd, data) {
  let offset = 0;
  while (offset < data.length) {
    const n = writeSync(fd, data, offset, data.length - offset);
    if (!n) throw new Error('Short recovery write.');
    offset += n;
  }
}

// Running the same compression and index construction in memory gives an
// estimate that includes recovery costs without creating a preview file.
function archive(projects, groups, options, fd) {
  const index = { format: 1, projects: identities(projects), minBytes: options.minBytes, package: options.package, groups: [] };
  if (options.optimize) index.optimize = {
    crossVersion: !!options.crossVersion, native: !!options.native, allowForeignOwner: !!options.allowForeignOwner,
    ...(options.deep && { deep: true }), roots: projects.map(p => relative(options.root, p.root)),
  };
  let offset = 0;
  const data = new Map();
  for (const [first, ...targets] of groups) {
    if (!data.has(first.hash)) {
      const bytes = content(first);
      if (sha(bytes) !== first.hash) throw new Error('Content changed before backup.');
      const packed = deflateRawSync(bytes);
      if (fd !== undefined) writeAll(fd, packed);
      data.set(first.hash, { offset, length: packed.length });
      offset += packed.length;
    }
    index.groups.push({
      id: fileId(first.stat), hash: first.hash, metadata: first.metadata, primary: first.token,
      modified: String(first.stat.mtimeNs), created: String(first.stat.birthtimeNs),
      // Informational only, for manual recovery after a later in-place edit.
      paths: [first, ...targets].map(row => [row.project, row.relative]),
      times: Object.fromEntries(targets.map(row => [row.token, String(row.stat.mtimeNs)])),
      ...data.get(first.hash),
    });
  }
  const bytes = Buffer.from(JSON.stringify(index));
  if (bytes.length > limit) throw new Error('Recovery index too large. Select fewer projects or one package.');
  return { bytes, size: String(offset + bytes.length) };
}

export function estimate(projects, groups, options) {
  return groups.length ? archive(projects, groups, options).size : '0';
}

export function save(dir, projects, groups, options) {
  dir.verify();
  const fd = openSync(dir.data, 'wx', 0o600);
  let result;
  try {
    result = archive(projects, groups, options, fd);
    fsyncSync(fd);
  } finally { closeSync(fd); }
  const { bytes, size } = result;
  dir.verify();
  const output = openSync(dir.index, 'wx', 0o600);
  try { writeAll(output, bytes); fsyncSync(output); } finally { closeSync(output); }
  return { hash: sha(bytes), bytes: size };
}

// Match project identities against fresh discovery. Never open a path from
// the receipt, including the informational project names or dependency paths.
export function readSelection(dir, options) {
  dir.verify();
  const bytes = readSmall(dir.index, BigInt(limit));
  const json = JSON.parse(bytes);
  const mode = json.optimize;
  if (json.format !== 1 || !mode || !Array.isArray(json.projects) || json.projects.length < (mode.deep === true ? 1 : 2) ||
      json.projects.length > 64 || !Number.isSafeInteger(json.minBytes) || json.minBytes < 1 ||
      json.minBytes > 64 * 1024 * 1024 || json.package !== undefined) throw new Error('Invalid optimize recovery index.');
  if (mode.allowForeignOwner && !options.allowForeignOwner) throw new Error('Repeat --allow-foreign-owner to undo this selection.');
  options.deep = mode.deep === true;
  options.crossVersion = mode.crossVersion === true;
  options.native = mode.native === true;
  options.minBytes = json.minBytes;
  return { identities: json.projects, expected: sha(bytes) };
}

export function selection(candidates, identities) {
  const map = new Map(candidates.map(p => [JSON.stringify(p.identity), p]));
  const chosen = identities.map(id => map.get(JSON.stringify(id)));
  if (chosen.some(p => !p) || new Set(chosen).size !== chosen.length) {
    throw new Error('Missing or changed projects. Check exclusions, permissions, repository trust and lockfiles.');
  }
  return chosen;
}

export function load(dir, projects, expected) {
  dir.verify();
  const index = regular(dir.index), data = regular(dir.data);
  const bytes = readSmall(dir.index, BigInt(limit), index);
  if (expected && sha(bytes) !== expected) throw new Error('Recovery index verification failed.');
  const json = JSON.parse(bytes);
  if (json.format !== 1 || !Array.isArray(json.groups) || JSON.stringify(json.projects) !== JSON.stringify(identities(projects))) {
    throw new Error('Recovery requires the same ordered projects, dependency directories and unchanged lockfiles.');
  }
  const records = new Map();
  const fd = openSync(dir.data, 'r');
  try {
    for (const record of json.groups) {
      const { id, offset, length, hash, times } = record;
      if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length < 1 ||
          length > limit * 2 || BigInt(offset) + BigInt(length) > data.size || records.has(id) ||
          !times || typeof times !== 'object' || !Object.values(times).every(t => typeof t === 'string' && /^\d{1,19}$/.test(t))) {
        throw new Error('Invalid recovery record.');
      }
      const part = Buffer.allocUnsafe(length);
      let pos = 0;
      while (pos < length) {
        const n = readSync(fd, part, pos, length - pos, offset + pos);
        if (!n) throw new Error('Incomplete recovery data.');
        pos += n;
      }
      if (sha(inflateRawSync(part, { maxOutputLength: limit })) !== hash) throw new Error('Damaged recovery data.');
      records.set(id, record);
    }
  } finally { closeSync(fd); }
  function verify() {
    dir.verify();
    for (const [path, prior] of [[dir.index, index], [dir.data, data]]) {
      const now = regular(path);
      if (!sameEntry(prior, now) || prior.ctimeNs !== now.ctimeNs || prior.size !== now.size) {
        throw new Error('Recovery files changed.');
      }
    }
  }
  verify();
  return { records, verify, minBytes: json.minBytes, package: json.package };
}
