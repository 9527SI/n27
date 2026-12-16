import { createHash } from 'node:crypto';
import { statfsSync } from 'node:fs';
import { dirname, join, parse, relative, resolve } from 'node:path';
import { scan } from '../index.mjs';
import { contains } from '../audit/store.mjs';
import { info, localDirectory, physicalPath, sameEntry } from '../project.mjs';
import { fileId, reserved, sha } from './projects.mjs';
import { discover, verifyBackupLocation } from './optimize.mjs';
import { recoveryDir } from './recovery.mjs';
import { account, inspectFiles, storeSecurity } from './personal-platform.mjs';
import { collectPersonal, personalProject } from './personal-tree.mjs';
import { encodeIndex, readIndex } from './personal-index.mjs';
import { applyPersonal, allocation, verifyObjects } from './personal-transaction.mjs';
import { closedRows, countSources, selectFamilies } from './personal-families.mjs';

const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const sum = (rows, fn) => rows.reduce((n, r) => n + fn(r), 0n);
const free = path => { const s = statfsSync(path, { bigint: true }); return s.bavail * s.bsize; };

function storeLocation(options, inventory) {
  const { root, device, store } = options;
  const parent = dirname(store);
  if (store === parent || parse(store).root !== parse(root).root || reserved(store) ||
      /[:. ]$/.test(store) || store.slice(2).includes(':') || contains(store, root) ||
      inventory.projects.some(row => contains(resolve(root, row.path), store)) ||
      relative(parent, physicalPath(parent)) || localDirectory(parent).dev !== device) {
    throw new Error('Choose an independent personal store on the same drive outside projects.');
  }
  for (let path = parent; ; path = dirname(path)) {
    if (info(join(path, 'package.json')) || info(join(path, '.git'))) throw new Error('Keep the personal store outside repositories.');
    if (dirname(path) === path) break;
  }
  options.parent = localDirectory(parent);
  const s = info(store);
  if (!s && !options.undo) return;
  if (!s?.isDirectory() || s.dev !== device || !s.ino || relative(store, physicalPath(store)) ||
      info(join(store, '.n27-migration.lock'))) throw new Error('Missing, redirected or busy personal store.');
  options.storeIdentity = storeSecurity(options);
  if (!options.storeIdentity.startsWith(s.ino + ' ') || !sameEntry(s, localDirectory(store))) throw new Error('Store changed.');
}

// Hash only independent files or complete in-scope hard-link families.
// A unique length still matters when
// the personal store already holds a matching object from another project.
function candidates(options, all, stats, progress) {
  const byHash = new Map();
  if (options.consolidate) all = closedRows(all, stats);
  let items = all;
  if (!options.storeIdentity) {
    const sizes = new Map();
    for (const r of all) sizes.set(r.stat.size, (sizes.get(r.stat.size) ?? 0) + 1);
    items = all.filter(r => sizes.get(r.stat.size) > 1);
  }
  for (let i = 0; i < items.length; i += 16384) {
    const batch = items.slice(i, i + 16384);
    const results = inspectFiles(options, batch);
    for (const [j, row] of batch.entries()) {
      const value = results[j];
      if (['access', 'metadata', 'special', 'compressed'].includes(value)) { stats[value]++; continue; }
      const m = /^([0-9a-f]{64}) ([0-9a-f]{64}) (\d+)$/.exec(value);
      if (!m) throw new Error('Invalid personal file verification.');
      row.hash = m[1];
      row.security = m[2];
      if (!byHash.has(row.hash)) byHash.set(row.hash, []);
      byHash.get(row.hash).push(row);
    }
    progress('verified access and content ' + (i + batch.length) + '/' + items.length);
  }
  if (options.consolidate) {
    for (const [hash, rows] of byHash) {
      const eligible = closedRows(rows, stats);
      if (eligible.length) byHash.set(hash, eligible);
      else byHash.delete(hash);
    }
  }
  return byHash;
}

function restoring(all, receipt, stats) {
  const byHash = new Map();
  stats.drift = receipt.prior.size - all.length;
  for (const row of all) {
    const record = receipt.prior.get(row.key);
    if (String(row.stat.ino) !== record.ino || row.stat.nlink < 2n) {
      if (record.source === String(row.stat.ino) && record.links === Number(row.stat.nlink)) stats.unchangedSources++;
      else if (row.stat.nlink === 1n) stats.independent++;
      else stats.drift++;
      continue;
    }
    row.hash = record.address;
    row.modified = record.modified;
    if (!byHash.has(row.hash)) byHash.set(row.hash, []);
    byHash.get(row.hash).push(row);
  }
  return byHash;
}

function select(options, projects, receipt, progress) {
  const stats = { access: 0, metadata: 0, compressed: 0, special: 0, linked: 0, resident: 0, skippedFolders: 0,
    linkLimit: 0, reusedObjects: 0, independent: 0, drift: 0, noGain: 0 };
  const all = [];
  if (options.consolidate) Object.assign(stats, { outsideSelection: 0, unchangedSources: 0 });
  for (const p of projects) {
    collectPersonal(p, options, stats, receipt?.prior, all);
    progress('enumerated ' + (p.index + 1) + '/' + projects.length + ' projects');
  }
  const byHash = receipt ? restoring(all, receipt, stats) : candidates(options, all, stats, progress);
  const groups = [];
  for (const [hash, candidates] of byHash) {
    let rows = candidates;
    const path = join(options.store, 'sha256-' + hash);
    let stat;
    if (options.storeIdentity) {
      try { stat = info(path); } catch (e) {
        if (!['EACCES', 'EPERM', 'EBUSY'].includes(e.code)) throw e;
        stats.access += rows.length; continue;
      }
    }
    if (stat && (!stat.isFile() || !stat.ino || stat.dev !== options.device || stat.size !== rows[0].stat.size)) {
      stats.drift += rows.length; continue;
    }
    const fresh = receipt ? receipt.prior.get(rows[0].key).fresh : !stat;
    if (receipt && (!stat || rows.some(r => !sameEntry(r.stat, stat)))) { stats.drift += rows.length; continue; }
    const anchor = stat && { path, stat };
    if (!receipt && !stat && rows.length < 2) continue;
    rows.sort((a, b) => compare(a.key, b.key));
    const limit = receipt ? 900 : Math.min(900, 1000 - Number(stat?.nlink ?? 1n));
    if (!receipt && options.consolidate) rows = selectFamilies(rows, limit, stats);
    else if (rows.length > limit) {
      stats.linkLimit += rows.length - Math.max(0, limit);
      rows.length = Math.max(0, limit);
    }
    if (!rows.length) continue;
    const sources = receipt ? [] : countSources(rows);
    if (!receipt && !stat && sources.length < 2) { stats.noGain += rows.length; continue; }
    const before = receipt ? allocation(stat) : sum(sources, r => allocation(r.stat));
    const unit = (rows[0].stat.size + 4095n) / 4096n * 4096n;
    const remove = receipt && fresh && stat.nlink === BigInt(rows.length + 1);
    const change = receipt ? (remove ? before : 0n) - unit * BigInt(rows.length) : before - (fresh ? unit : 0n);
    if (!receipt && change <= BigInt(rows.length * (options.consolidate ? 128 : 96) + 128)) { stats.noGain += rows.length; continue; }
    groups.push({ hash, rows, path, fresh, anchor, change, remove: !!remove });
  }
  groups.sort((a, b) => compare(a.hash, b.hash));
  const existing = groups.filter(g => g.anchor);
  for (let i = 0; i < existing.length; i += 8192) {
    verifyObjects(options, existing.slice(i, i + 8192), stats);
    progress('checked store objects ' + Math.min(existing.length, i + 8192) + '/' + existing.length);
  }
  if (!receipt) stats.reusedObjects = existing.filter(g => !g.skip).length;
  return { groups: groups.filter(g => !g.skip), stats };
}

function planId(o, projects, groups, inventory, receipt, stats) {
  const h = createHash('sha256');
  const add = row => h.update(JSON.stringify(row) + '\n');
  add([o.consolidate ? 'personal-2' : 'personal-1', o.root, o.binding, o.storeIdentity, fileId(o.parent), o.minBytes, !!o.native, o.trustRepo,
    o.exclude, o.undo && resolve(o.undo), o.backup && resolve(o.backup), inventory.skipped, inventory.unavailablePaths,
    projects.map(p => [p.root, p.identity]), receipt?.hash, stats]);
  const identity = s => [fileId(s), String(s.size), String(s.nlink), String(s.mtimeNs), String(s.ctimeNs), String(s.birthtimeNs)];
  for (const g of groups) {
    add([g.hash, g.anchor && identity(g.anchor.stat), g.fresh, g.remove]);
    for (const r of g.rows) add([r.key, identity(r.stat), r.security]);
  }
  return h.digest('hex');
}

export async function preparePersonal(input, progress = () => {}) {
  const root = resolve(input.root), base = localDirectory(root);
  const device = base.dev, user = account(root, device);
  const store = resolve(input.personalStore ?? join(parse(root).root, '.n27-store-' + user));
  const binding = sha(JSON.stringify([root, fileId(base), user, store]));
  const o = { ...input, root, device, user, store, binding, optimize: true, personal: true };
  progress('discovery');
  const inventory = await scan(root, { paths: true, exclude: o.exclude });
  storeLocation(o, inventory);
  const { projects, details, rejected } = discover(root, inventory, o, personalProject);
  if (projects.length > 64) throw new Error('More than 64 eligible projects. Narrow the selection.');
  const dir = o.undo && recoveryDir(o.undo, projects, false);
  const receipt = dir && readIndex(dir, o);
  const { groups, stats } = select(o, projects, receipt, progress);
  const used = new Set(), packages = new Map();
  let files = 0, bytes = 0n, before = 0n, created = 0, added = 0n;
  let sourceFiles = 0, linkedSources = 0, linkedPaths = 0;
  for (const g of groups) {
    const name = g.rows[0].name;
    packages.set(name, (packages.get(name) ?? 0n) + (receipt ? -g.change : g.change));
    if (g.anchor) before += allocation(g.anchor.stat);
    else { created++; added += (g.rows[0].stat.size + 4095n) / 4096n * 4096n; }
    if (!receipt) for (const row of countSources(g.rows)) {
      before += allocation(row.stat);
      sourceFiles++;
      if (row.stat.nlink > 1n) { linkedSources++; linkedPaths += Number(row.stat.nlink); }
    }
    for (const row of g.rows) {
      used.add(row.project);
      files++;
      bytes += row.stat.size;
    }
  }
  const chosen = projects.filter(p => used.has(p.index));
  chosen.forEach(p => p.verify());
  const id = planId(o, projects, groups, inventory, receipt, stats);
  const backup = resolve(o.undo ?? o.backup ?? join(root, '.n27-recovery-' + id.slice(0, 16)));
  if (contains(store, backup) || contains(backup, store)) throw new Error('Keep recovery data separate from the personal store.');
  const overhead = receipt || !files ? 0n : BigInt(encodeIndex(o, groups).length);
  const gain = sum(groups, g => g.change);
  const partial = Boolean(inventory.partial || stats.access || stats.drift || rejected.access);
  const summary = {
    operation: receipt ? 'undo' : 'personal', personal: true, preview: true, planId: id, partial,
    installed: inventory.installed, discovered: inventory.projects.length, directories: inventory.directories,
    skipped: inventory.skipped, rejected, projects: projects.length, involved: chosen.length, groups: groups.length,
    files, bytes: String(bytes), minBytes: o.minBytes, stats, packageCount: packages.size, completed: 0,
    ...(o.consolidate && { consolidate: true, ...(!receipt && { sourceFiles, linkedSources, linkedPaths }) }),
    newObjects: created, estimatedStoreAllocation: String(added), allocatedBytes: String(before),
    estimatedAllocationReduction: String(gain), estimatedRecoveryBytes: String(overhead), estimatedNetBytes: String(gain - overhead),
    topPackages: [...packages].sort((a, b) => Number(b[1] - a[1])).slice(0, 10)
      .map(([name, value]) => ({ ...(o.packageNames && { name }), bytes: String(value) })),
    ...(o.paths && { details, unavailablePaths: inventory.unavailablePaths, backup, personalStore: store }),
  };
  const checkRoot = () => {
    if (!sameEntry(base, localDirectory(root)) || !sameEntry(o.parent, localDirectory(dirname(store)))) {
      throw new Error('Personal scope changed.');
    }
  };
  checkRoot();
  let done = false;
  function execute(confirm, acceptPartial) {
    if (done || confirm !== id) throw new Error('Plan changed or confirmation missing. Preview again.');
    if (partial && !acceptPartial) throw new Error('Partial scan. Review omissions before using --accept-partial.');
    if (!files) return summary;
    done = true;
    checkRoot();
    chosen.forEach(p => { p.verify(); p.guard(); });
    if (!dir) {
      verifyBackupLocation(backup, inventory, root);
      if (free(dirname(backup)) < overhead) throw new Error('Insufficient space for the personal index.');
    }
    const initial = free(root);
    if (initial < (dir ? bytes : added) + overhead + 16n * 1024n * 1024n) throw new Error('Insufficient working space.');
    const folder = dir || recoveryDir(backup, projects, true);
    const result = applyPersonal(o, chosen, groups, folder, receipt, checkRoot, progress);
    return { ...summary, preview: false, ...result, partial: partial || result.skippedWrites > 0,
      observedFreeChange: String(free(root) - initial) };
  }
  return { summary, execute, backup, store };
}
