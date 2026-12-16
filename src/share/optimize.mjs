import { createHash } from 'node:crypto';
import { statfsSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { scan } from '../index.mjs';
import { contains } from '../audit/store.mjs';
import { info, localDirectory, physicalPath, sameEntry } from '../project.mjs';
import { fileId, project, reserved, sha } from './projects.mjs';
import { plan } from './plan.mjs';
import { estimate, load, readSelection, recoveryDir, selection } from './recovery.mjs';
import { apply } from './transaction.mjs';

const generated = /^(?:tmp|temp|release|releases|artifacts|fixtures|__fixtures__|outputs|win-unpacked|resources\.app|testdata)$/i;
function reason(error) {
  if (/Git|tracked dependency/.test(error.message)) return 'git';
  if (/workspace/i.test(error.message)) return 'workspace';
  if (/Busy/.test(error.message)) return 'busy';
  if (/^EACCES$|^EPERM$/.test(error.code)) return 'access';
  return 'layoutOrLock';
}

export function discover(root, inventory, options, makeProject = project) {
  const projects = [], rejected = {}, details = [];
  const modules = new Set();
  options.trusted = new Set((options.trustRepo ?? []).map(path => {
    const full = resolve(root, path);
    if (/[*?]/.test(path) || !contains(root, full) || reserved(full) ||
        options.exclude?.some(name => contains(resolve(root, name), full)) || relative(full, physicalPath(full)) ||
        !info(join(full, '.git'))) throw new Error('Select a physical trusted Git root inside the scan.');
    return full;
  }));
  for (const item of inventory.projects) {
    if (item.state !== 'installed') continue;
    const path = resolve(root, item.path);
    let skip;
    if (item.path.split(sep).some(p => generated.test(p))) skip = 'generated';
    else if (item.lockfile === 'none' || (!options.compress && !options.personal && (item.lockfile === 'bun' || item.lockfile === 'pnpm'))) skip = 'layoutOrLock';
    else {
      try {
        const p = makeProject(path, projects.length, options);
        if (!options.compress && !options.personal && !p.packages.size) skip = 'noRegistryPackages';
        else if (modules.has(p.identity[1]) || p.device !== localDirectory(root).dev) skip = 'overlap';
        else {
          modules.add(p.identity[1]);
          projects.push(p);
        }
      } catch (error) { skip = reason(error); }
    }
    if (skip) rejected[skip] = (rejected[skip] ?? 0) + 1;
    if (options.paths) details.push({ path: item.path, ...(skip && { skip }) });
  }
  return { projects, rejected, details };
}

// An approval applies to concrete file identities and bytes, never a future
// result of an open-ended folder scan. No paths are exposed by this digest.
function fingerprint(projects, groups, options, inventory, recovery) {
  const h = createHash('sha256');
  const add = row => h.update(JSON.stringify(row) + '\n');
  add(['n27-optimize-1', options.root, options.undo ? resolve(options.undo) : null, recovery,
    options.backup ? resolve(options.backup) : null, options.exclude, options.trustRepo, options.minBytes,
    !!options.native, !!options.allowForeignOwner, !!options.crossVersion, !!options.deep,
    inventory.partial, inventory.skipped.unavailable, ...projects.map(p => [p.root, p.identity])]);
  for (const group of groups) {
    add(group.map(r => [r.token, fileId(r.stat), String(r.stat.ctimeNs), String(r.stat.mtimeNs),
      String(r.stat.nlink), r.hash, r.metadata]));
  }
  return h.digest('hex');
}

function used(projects, groups) {
  const involved = new Set(groups.flatMap(rows => rows.map(row => row.project)));
  const selected = projects.filter(p => involved.has(p.index));
  const order = new Map(selected.map((p, i) => [p.index, i]));
  for (const group of groups) {
    for (const row of group) {
      row.project = order.get(row.project);
      row.token = sha(JSON.stringify([row.project, row.relative]));
    }
  }
  return selected;
}

function free(path) {
  const fs = statfsSync(path, { bigint: true });
  return fs.bavail * fs.bsize;
}

function allocation(paths) {
  let total = 0n;
  const seen = new Set();
  for (const path of paths) {
    const s = info(path);
    if (!s?.isFile() || !s.ino || typeof s.blocks !== 'bigint' || s.blocks < 0n) return null;
    if (!seen.has(fileId(s))) total += s.blocks * 512n;
    seen.add(fileId(s));
  }
  return total;
}

export function verifyBackupLocation(path, inventory, root) {
  const parent = dirname(path);
  localDirectory(parent);
  if (info(path) || reserved(path) || inventory.projects.some(row => contains(resolve(root, row.path), path))) {
    throw new Error('Choose a new --backup directory outside project trees.');
  }
  for (let current = parent; ; current = dirname(current)) {
    if (info(join(current, '.git')) || info(join(current, 'package.json'))) {
      throw new Error('Keep recovery data outside repositories and projects. Supply --backup explicitly.');
    }
    if (dirname(current) === current) break;
  }
}

export async function prepare(input, progress = () => {}) {
  const options = { ...input, optimize: true };
  const root = options.root = resolve(input.root);
  const base = localDirectory(root);
  progress('discovery');
  const inventory = await scan(root, { paths: true, exclude: options.exclude });
  const receipt = options.undo && readSelection(recoveryDir(options.undo, [], false), options);
  const { projects, rejected, details } = discover(root, inventory, options);
  if (!options.undo && projects.length > 64) throw new Error('More than 64 eligible projects. Select a smaller folder or exclude subfolders.');
  let chosen = projects, recovery, dir, expected;
  if (options.undo) {
    dir = recoveryDir(options.undo, projects, false);
    chosen = selection(projects, receipt.identities);
    expected = receipt.expected;
    chosen.forEach((p, i) => { p.index = i; });
    recovery = load(dir, chosen, expected);
  }
  progress('compare');
  options.onCompare = count => progress('compared ' + count + ' paths');
  const { groups, report } = plan(chosen, options, recovery?.records);
  if (!options.undo) chosen = used(chosen, groups);
  chosen.forEach(p => p.verify());
  const id = fingerprint(chosen, groups, options, inventory, expected);
  const backup = resolve(options.undo ?? options.backup ?? join(root, '.n27-recovery-' + id.slice(0, 16)));
  progress('estimate');
  const recoveryBytes = options.undo ? null : estimate(chosen, groups, options);
  const source = report.allocatedBytes;
  const net = source === null ? null : String(BigInt(source) - BigInt(recoveryBytes));
  const summary = {
    operation: options.undo ? 'undo' : 'optimize', preview: true, planId: id,
    discovered: inventory.projects.length, installed: inventory.installed, directories: inventory.directories,
    partial: inventory.partial, skipped: inventory.skipped, rejected,
    ...(options.paths && { details, unavailablePaths: inventory.unavailablePaths, backup }),
    ...report, ...(options.deep && { deep: true }), minBytes: options.minBytes, estimatedRecoveryBytes: recoveryBytes, estimatedNetBytes: net,
    completed: 0,
  };
  if (!sameEntry(base, localDirectory(root))) throw new Error('Selected folder changed.');
  let done = false;
  function execute(confirm, partial) {
    if (done || confirm !== id) throw new Error('Plan changed or confirmation missing. Preview again.');
    if (inventory.partial && !partial) throw new Error('Partial scan. Review omissions before using --accept-partial.');
    if (!groups.length) return summary;
    done = true;
    if (!sameEntry(base, localDirectory(root))) throw new Error('Selected folder changed.');
    chosen.forEach(p => { p.verify(); p.guard(); });
    const paths = groups.flatMap(group => group.map(row => row.path));
    const before = allocation(paths);
    if (!dir) {
      verifyBackupLocation(backup, inventory, root);
      if (free(dirname(backup)) < BigInt(recoveryBytes)) throw new Error('Insufficient space for recovery data.');
    } else if (free(root) < BigInt(report.bytes)) {
      throw new Error('Insufficient space for independent files.');
    }
    const initial = free(root);
    progress('apply');
    options.onBatch = completed => progress('verified ' + completed + '/' + report.files);
    const folder = dir ?? recoveryDir(backup, projects, true);
    const changed = apply(chosen, groups, options, folder, recovery);
    const after = allocation(paths);
    const overhead = recovery ? 0n : allocation([folder.data, folder.index]);
    const delta = before === null || after === null ? null : before - after;
    return { ...summary, preview: false, ...changed,
      allocationBefore: before?.toString() ?? null, allocationAfter: after?.toString() ?? null,
      recoveryAllocation: overhead?.toString() ?? null, allocationReduction: delta?.toString() ?? null,
      netAllocationReduction: delta === null || overhead === null ? null : String(delta - overhead),
      observedFreeChange: String(free(root) - initial) };
  }
  return { summary, execute, backup };
}
