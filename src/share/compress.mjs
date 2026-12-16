import { closeSync, fsyncSync, openSync, readdirSync, statfsSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { scan } from '../index.mjs';
import { info, localDirectory, physicalPath, readInstalledManifest, readManifest, readSmall,
  regular, sameEntry } from '../project.mjs';
import { isPackageName } from '../package-name.mjs';
import { fileId, gitGuard, reserved, sha } from './projects.mjs';
import { discover, verifyBackupLocation } from './optimize.mjs';
import { checkFile } from './plan.mjs';
import { locked } from './transaction.mjs';
import { recoveryDir } from './recovery.mjs';
import { ntfsBatch } from './ntfs.mjs';

const format = 'n27-ntfs-1';
const limit = 64 * 1024 * 1024;
const ignored = /^(?:temp|tmp|cache|coverage|logs?|patches|__pycache__|pnpm-store)$/i;
const staticFile = /\.(?:[mc]?[jt]sx?|map|css|less|s[ac]ss|html?|svg|md|txt|json|wasm|vue|svelte|xml|ttf|woff2?|yaml|yml|[ch](?:pp)?|m?ts)$/i;
const protectedName = /^(?:package(?:-lock)?\.json|yarn\.lock|pnpm-lock\.yaml|npm-shrinkwrap\.json|tsconfig\.json)$/i;
const safe = name => !/[\x00-\x1f:"*?<>|]|[ .]$/.test(name);
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const free = path => { const s = statfsSync(path, { bigint: true }); return s.bavail * s.bsize; };
const allocation = s => {
  if (typeof s?.blocks !== 'bigint' || s.blocks < 0n) throw new Error('File allocation unavailable.');
  return s.blocks * 512n;
};

// No new shared-write relationship. A standalone lock layout is unnecessary,
// but require a manifest, a lock and the same Git boundaries as optimization.
function compressionProject(root, index, options) {
  const modules = join(root, 'node_modules');
  const project = localDirectory(root), tree = localDirectory(modules);
  if (reserved(root) || tree.dev !== project.dev || !tree.ino || !project.ino ||
      relative(root, physicalPath(root)) || relative(modules, physicalPath(modules)) ||
      info(join(modules, '.git')) || info(join(root, '.n27-migration.lock')) ||
      info(join(modules, '.n27-migration.lock'))) throw new Error('Busy or invalid tree.');
  const { manifest, manifestStat, current } = readManifest(root);
  const inputs = [[manifest, manifestStat, sha(current)]];
  for (const name of ['package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'pnpm-lock.yaml']) {
    const path = join(root, name);
    if (!info(path)) continue;
    const s = regular(path);
    inputs.push([path, s, sha(readSmall(path, BigInt(limit), s))]);
  }
  if (inputs.length < 2) throw new Error('Missing lockfile.');
  gitGuard(root, options);
  return { index, root, modules, device: tree.dev, identity: [fileId(project), fileId(tree), ...inputs.map(r => r[2])],
    guard: () => gitGuard(root, options),
    verify(quick) {
      if (!sameEntry(project, localDirectory(root)) || !sameEntry(tree, localDirectory(modules)) ||
          info(join(root, '.n27-migration.lock')) || info(join(modules, '.git')) ||
          inputs.some(([path, prev, digest]) => {
            const s = regular(path);
            return !sameEntry(prev, s) || prev.ctimeNs !== s.ctimeNs || prev.mtimeNs !== s.mtimeNs ||
              (!quick && sha(readSmall(path, BigInt(limit), s)) !== digest);
          })) throw new Error('Project inputs changed. Keep any recovery data.');
    } };
}

function installedPackage(dir, expected) {
  if (!isPackageName(expected) || !info(join(dir, 'package.json'))?.isFile()) return false;
  try {
    const pkg = JSON.parse(readInstalledManifest(dir));
    return pkg.name === expected && pkg.private !== true && typeof pkg.version === 'string' && pkg.version.length > 0;
  } catch { return false; }
}

// Walk package roots, not a list of paths supplied by the recovery file.
// A link can be a read-only witness for a duplicate, never a write target.
function collect(project, options, stats, prior, seen, out) {
  const queue = [{ dir: project.modules, kind: 'modules' }];
  for (let i = 0; i < queue.length; i++) {
    const { dir, kind, pkg, scope } = queue[i];
    const parent = info(dir);
    if (!parent?.isDirectory() || parent.dev !== project.device || !parent.ino ||
        relative(dir, physicalPath(dir)) || info(join(dir, '.git'))) { stats.skippedFolders++; continue; }
    if (kind === 'package' && !installedPackage(dir, pkg)) { stats.skippedFolders++; continue; }
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const name = e.name, path = join(dir, name);
      if (!safe(name) || e.isSymbolicLink()) continue;
      if (e.isDirectory()) {
        if (kind === 'modules' && name === '.pnpm') queue.push({ dir: path, kind: 'store' });
        else if (kind === 'modules' && name === '.ignored') queue.push({ dir: path, kind: 'modules' });
        else if (name.startsWith('.')) continue;
        else if (kind === 'store') queue.push({ dir: path, kind: 'slot' });
        else if (name === 'node_modules') queue.push({ dir: path, kind: 'modules' });
        else if (kind === 'modules' && name.startsWith('@')) queue.push({ dir: path, kind: 'scope', scope: name });
        else if (kind === 'modules' || kind === 'scope') {
          queue.push({ dir: path, kind: 'package', pkg: scope ? scope + '/' + name : name });
        } else if (pkg && !ignored.test(name)) queue.push({ dir: path, kind: 'data', pkg });
        if (queue.length > 500000) throw new Error('Too many directories. Narrow the selection.');
        continue;
      }
      if (!pkg || !e.isFile() || name.startsWith('.') || protectedName.test(name)) continue;
      const db = pkg === 'geoip-lite' && /^geoip-[a-z0-9-]+\.dat$/i.test(name);
      const native = options.native && /^@(?:next\/swc-|rollup\/rollup-)/.test(pkg) && /\.node$/i.test(name);
      if (!(db || native || staticFile.test(name))) continue;
      const stat = info(path);
      if (!stat?.isFile() || stat.dev !== project.device || !stat.ino || !stat.nlink ||
          stat.size < BigInt(options.minBytes) || stat.size > 128n * 1024n * 1024n) continue;
      const id = fileId(stat);
      if (stat.nlink > 1n) {
        if (seen.has(id) || prior) continue;
        seen.add(id);
        stats.linked++;
      }
      const rel = relative(project.modules, path);
      const key = sha(JSON.stringify([fileId(parent), id, String(stat.size), String(stat.birthtimeNs),
        String(stat.mtimeNs), project.identity.slice(0, 2), rel]));
      if (prior && !prior.has(key)) continue;
      out.push({ project: project.index, name: pkg, path, stat, parent, key, db });
      if (out.length > 500000) throw new Error('Too many files. Select fewer projects or increase --min-bytes.');
    }
    queue[i] = null;
  }
}

function* batches(items) {
  let rows = [], bytes = 0n;
  for (const row of items) {
    rows.push(row);
    bytes += row.stat.size;
    if (rows.length >= 8192 || bytes >= 1024n * 1024n * 1024n) {
      yield rows;
      rows = []; bytes = 0n;
    }
  }
  if (rows.length) yield rows;
}

function inspect(root, device, items, prior, options, progress) {
  const stats = { linked: 0, access: 0, metadata: 0, compressed: 0, noGain: 0, skippedFolders: 0,
    drift: 0, alreadyRestored: 0, matchedCopies: 0 };
  const seen = new Set(), all = [], hashes = new Map();
  for (const p of items) {
    collect(p, options, stats, prior, seen, all);
    progress('enumerated ' + (p.index + 1) + '/' + items.length + ' projects');
  }
  let count = 0;
  for (const rows of batches(all)) {
    const result = ntfsBatch(root, device, rows);
    for (const [i, row] of rows.entries()) {
      const value = result[i];
      if (value === 'access' || value === 'metadata') { stats[value]++; continue; }
      const match = /^([0-9a-f]{64}) (\d+) ([01])$/.exec(value);
      if (!match) throw new Error('Invalid NTFS inspection result.');
      row.hash = match[1];
      row.gain = BigInt(match[2]);
      row.compressed = match[3] === '1';
      if (row.compressed) stats.compressed++;
      if (hashes.has(row.hash)) stats.matchedCopies++;
      hashes.set(row.hash, (hashes.get(row.hash) ?? 0) + 1);
    }
    count += rows.length;
    progress('inspected ' + count + '/' + all.length + ' files');
  }
  const selected = all.filter(row => {
    if (!row.hash || row.stat.nlink !== 1n) return false;
    if (prior) {
      if (prior.get(row.key) !== row.hash) return false;
      if (!row.compressed) stats.alreadyRestored++;
      return row.compressed;
    }
    if (row.compressed || (hashes.get(row.hash) === 1) !== !!options.uniqueOnly || (options.uniqueOnly && row.db)) return false;
    if (row.gain < 4096n) { stats.noGain++; return false; }
    return true;
  });
  if (prior) stats.drift = prior.size - selected.length - stats.alreadyRestored;
  selected.sort((a, b) => compare(a.key, b.key));
  return { selected, stats };
}

const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

// This index authorizes only an attribute reversal on the same physical
// files, never a filesystem path or replacement bytes supplied by a receipt.
function readReceipt(dir, base, options) {
  dir.verify();
  const raw = readSmall(dir.index, BigInt(limit));
  const { payload: data, checksum } = JSON.parse(raw);
  const invalid = () => { throw new Error('Invalid compression index or folder. Keep the recovery directory.'); };
  if (!data || data.format !== format || data.root !== fileId(base) || checksum !== sha(JSON.stringify(data)) ||
      !Number.isSafeInteger(data.minBytes) || data.minBytes < 4097 || data.minBytes > limit ||
      typeof data.native !== 'boolean' || typeof data.uniqueOnly !== 'boolean' ||
      !Array.isArray(data.files) || !data.files.length || data.files.length > 500000) invalid();
  const prior = new Map();
  for (const entry of data.files) {
    if (!Array.isArray(entry) || entry.length !== 2 || !entry.every(digest) || prior.has(entry[0])) invalid();
    prior.set(...entry);
  }
  Object.assign(options, { native: data.native, uniqueOnly: data.uniqueOnly, minBytes: data.minBytes });
  return { prior, hash: sha(raw) };
}

function protectIndex(dir, bytes, hash) {
  dir.verify();
  if (bytes) {
    const fd = openSync(dir.index, 'wx', 0o600);
    try { writeFileSync(fd, bytes); fsyncSync(fd); } finally { closeSync(fd); }
  }
  const prev = regular(dir.index);
  function check(quick = false) {
    dir.verify();
    const current = regular(dir.index);
    if (!sameEntry(prev, current) || prev.size !== current.size || prev.ctimeNs !== current.ctimeNs ||
        prev.mtimeNs !== current.mtimeNs || (!quick && sha(readSmall(dir.index, BigInt(limit), current)) !== hash)) {
      throw new Error('Compression index changed. Keep the recovery directory.');
    }
  }
  check();
  return check;
}

function applyCompression(root, base, selected, chosen, folder, index, indexSha256, progress) {
  return locked(chosen, verify => {
    verify();
    const guard = protectIndex(folder, index, indexSha256);
    let completed = 0, skippedNoGain = 0, skippedWrites = 0, after = 0n;
    for (const rows of batches(selected)) {
      verify(true);
      guard(true);
      if (!sameEntry(base, localDirectory(root))) throw new Error('Selected folder changed.');
      for (const row of rows) checkFile(row);
      const status = ntfsBatch(root, base.dev, rows, index ? 'compress' : 'decompress');
      for (const [i, row] of rows.entries()) {
        const allocated = allocation(checkFile(row, 1n, true));
        const delta = allocation(row.stat) - allocated;
        const result = status[i];
        if (result === 'ok' && (index ? delta > 0n : delta <= 0n)) completed++;
        else if (result === 'noGain' && delta === 0n) skippedNoGain++;
        else if (['metadata', 'access', 'denied'].includes(result) && delta === 0n) skippedWrites++;
        else throw new Error('Unexpected file state. Stop writers and preview recovery with --compress --undo.');
        after += allocated;
      }
      progress('verified ' + (completed + skippedNoGain + skippedWrites) + '/' + selected.length);
    }
    verify();
    guard();
    return { completed, skippedNoGain, skippedWrites, after };
  });
}

export async function prepareCompression(input, progress = () => {}) {
  if (process.platform !== 'win32') throw new Error('Compression requires a local Windows NTFS volume with 4 KiB clusters.');
  const root = resolve(input.root), base = localDirectory(root);
  const options = { ...input, root, optimize: true, compress: true, minBytes: Math.max(4097, input.minBytes ?? 4097) };
  progress('discovery');
  const inventory = await scan(root, { paths: true, exclude: options.exclude });
  const { projects, rejected, details } = discover(root, inventory, options, compressionProject);
  if (projects.length > 64) throw new Error('More than 64 eligible projects. Select a smaller folder or exclude subfolders.');
  const dir = options.undo && recoveryDir(options.undo, projects, false);
  const receipt = dir && readReceipt(dir, base, options);
  const { selected, stats } = inspect(root, base.dev, projects, receipt?.prior, options, progress);
  const used = new Set(selected.map(row => row.project));
  const chosen = projects.filter(p => used.has(p.index));
  chosen.forEach(p => p.verify());
  const partial = Boolean(inventory.partial || stats.access || stats.drift);
  const payload = { format, root: fileId(base), minBytes: options.minBytes, native: !!options.native,
    uniqueOnly: !!options.uniqueOnly, files: selected.map(row => [row.key, row.hash]) };
  const index = dir ? null : Buffer.from(JSON.stringify({ payload, checksum: sha(JSON.stringify(payload)) }));
  if (index?.length > limit) throw new Error('Compression index too large. Select fewer projects.');
  const indexSha256 = receipt?.hash ?? sha(index);
  const id = sha(JSON.stringify([format, root, fileId(base), dir?.path, options.backup && resolve(options.backup),
    options.exclude, options.trustRepo, partial, inventory.skipped, indexSha256, projects.map(p => [p.root, p.identity]),
    selected.map(r => [r.key, r.hash, String(r.stat.ctimeNs), String(r.gain), String(allocation(r.stat))])]));
  const backup = resolve(options.undo ?? options.backup ?? join(root, '.n27-recovery-' + id.slice(0, 16)));
  const byPackage = new Map();
  let before = 0n, bytes = 0n, estimated = 0n;
  for (const row of selected) {
    const allocated = allocation(row.stat);
    const gain = dir ? allocated - ((row.stat.size + 4095n) / 4096n * 4096n) : row.gain;
    before += allocated;
    bytes += row.stat.size;
    estimated += gain;
    byPackage.set(row.name, (byPackage.get(row.name) ?? 0n) + (dir ? -gain : gain));
  }
  const topPackages = [...byPackage].sort((a, b) => Number(b[1] - a[1])).slice(0, 10)
    .map(([name, value]) => ({ ...(options.packageNames && { name }), bytes: String(value) }));
  const recoveryBytes = BigInt(selected.length ? index?.length ?? 0 : 0);
  const summary = {
    operation: dir ? 'decompress' : 'compress', compression: true, uniqueOnly: payload.uniqueOnly,
    preview: true, planId: id, discovered: inventory.projects.length, installed: inventory.installed,
    directories: inventory.directories, partial, skipped: inventory.skipped, rejected,
    ...(options.paths && { details, unavailablePaths: inventory.unavailablePaths, backup }),
    projects: projects.length, involved: chosen.length, files: selected.length, bytes: String(bytes),
    allocatedBytes: String(before), packageCount: byPackage.size, topPackages, stats, minBytes: options.minBytes,
    estimatedAllocationReduction: String(estimated), estimatedRecoveryBytes: String(recoveryBytes),
    estimatedNetBytes: String(estimated - recoveryBytes), completed: 0,
  };
  if (!sameEntry(base, localDirectory(root))) throw new Error('Selected folder changed.');
  let done = false;
  function execute(confirm, acceptPartial) {
    if (done || confirm !== id) throw new Error('Plan changed or confirmation missing. Preview again.');
    if (partial && !acceptPartial) throw new Error('Partial scan. Review omissions before using --accept-partial.');
    if (!selected.length) return summary;
    done = true;
    if (!sameEntry(base, localDirectory(root))) throw new Error('Selected folder changed.');
    chosen.forEach(p => { p.verify(); p.guard(); });
    if (!dir) {
      verifyBackupLocation(backup, inventory, root);
      if (free(dirname(backup)) < recoveryBytes) throw new Error('Insufficient space for recovery data.');
    } else if (free(root) < -estimated + 128n * 1024n * 1024n) throw new Error('Insufficient space for decompression.');
    const initial = free(root);
    const folder = dir || recoveryDir(backup, projects, true);
    const { after, ...changed } = applyCompression(root, base, selected, chosen, folder, index, indexSha256, progress);
    const overhead = dir ? 0n : allocation(regular(folder.index));
    return { ...summary, preview: false, ...changed, partial: partial || changed.skippedWrites > 0,
      recoveryBytes: String(recoveryBytes), indexSha256, allocationBefore: String(before), allocationAfter: String(after),
      recoveryAllocation: String(overhead), allocationReduction: String(before - after),
      netAllocationReduction: String(before - after - overhead), observedFreeChange: String(free(root) - initial) };
  }
  return { summary, execute, backup };
}
