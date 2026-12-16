import { closeSync, fsyncSync, linkSync, openSync, renameSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { withProjectLock } from '../operation-lock.mjs';
import { info, localDirectory, physicalPath, readDependency, sameEntry } from '../project.mjs';
import { sha } from './projects.mjs';
import { inspectFiles, storeSecurity } from './personal-platform.mjs';
import { writeIndex } from './personal-index.mjs';

const denied = e => ['EACCES', 'EPERM', 'EBUSY', 'EMLINK'].includes(e.code);
const changed = () => { throw new Error('Selected data or store changed. Keep the personal store and index.'); };
export function allocation(s) {
  if (typeof s?.blocks !== 'bigint' || s.blocks < 0n) changed();
  return s.blocks * 512n;
}

export function verifyObjects(o, groups, stats) {
  const result = inspectFiles(o, groups.map(g => g.anchor), true);
  for (const [i, group] of groups.entries()) {
    const v = result[i];
    if (v.startsWith(group.hash + ' ')) continue;
    if (!stats) changed();
    group.skip = true;
    stats[v === 'access' ? 'access' : 'drift'] += group.rows.length;
  }
}

function current(row, linked = false) {
  const s = info(row.path);
  if (!s?.isFile() || !sameEntry(s, row.stat) || s.size !== row.stat.size ||
      s.mtimeNs !== row.stat.mtimeNs || s.birthtimeNs !== row.stat.birthtimeNs ||
      (!linked && (s.nlink !== 1n || s.ctimeNs !== row.stat.ctimeNs)) ||
      physicalPath(row.path) !== row.path || (row.parent && !sameEntry(info(dirname(row.path)), row.parent))) changed();
  return s;
}

function content(row, hash, linked = false) {
  const bytes = readDependency(row.path, 256n * 1024n * 1024n, current(row, linked));
  if (sha(bytes) !== hash) changed();
  return bytes;
}

function writeNew(path, data, flush) {
  const fd = openSync(path, 'wx', 0o600);
  try {
    writeFileSync(fd, data);
    if (flush) fsyncSync(fd);
  } finally { closeSync(fd); }
  const stat = info(path);
  if (!stat?.isFile() || stat.nlink !== 1n || stat.size !== BigInt(data.length) || physicalPath(path) !== path) changed();
  return stat;
}

function removeOwn(path, stat, parent) {
  if (!sameEntry(parent, info(dirname(path))) || !sameEntry(stat, info(path)) || physicalPath(path) !== path) changed();
  unlinkSync(path);
}

// A temporary name is always a sibling of its destination. Renaming it over
// the original keeps the dependency available even when staging fails.
function replace(row, group, undo, bytes) {
  const tmp = join(dirname(row.path), '.n27-' + randomUUID() + '.tmp');
  let staged;
  try {
    if (undo) {
      if (!sameEntry(current(row, true), group.anchor.stat)) changed();
      staged = writeNew(tmp, bytes, false);
      utimesSync(tmp, staged.atime, Number(row.modified) / 1e9);
      const copy = { path: tmp, stat: info(tmp), parent: row.parent };
      if (!sameEntry(staged, copy.stat)) changed();
      content(copy, group.hash);
    } else {
      content(row, group.hash);
      linkSync(group.path, tmp);
      staged = group.anchor.stat;
      if (!sameEntry(info(tmp), staged)) changed();
    }
    const s = current(row, undo);
    if (undo && !sameEntry(s, group.anchor.stat)) changed();
    if (!sameEntry(staged, info(tmp)) || !sameEntry(info(group.path), group.anchor.stat)) changed();
    renameSync(tmp, row.path);
    const expected = staged;
    staged = undefined;
    const result = info(row.path);
    if (!sameEntry(expected, result) || result.size !== row.stat.size || (undo && result.nlink !== 1n)) changed();
    return result;
  } finally {
    if (staged) removeOwn(tmp, staged, row.parent);
  }
}

function lockProjects(projects, run, i = 0, held = [], deniedProjects = new Set()) {
  if (i === projects.length) return run(deniedProjects, (quick = false) => {
    for (const [p, guard] of held) { guard(); p.verify(quick); }
  });
  const p = projects[i];
  let entered = false;
  try {
    return withProjectLock(p.modules, (_, guard) => {
      entered = true;
      return lockProjects(projects, run, i + 1, [...held, [p, guard]], deniedProjects);
    });
  } catch (e) {
    if (entered || !denied(e)) throw e;
    deniedProjects.add(p.index);
    return lockProjects(projects, run, i + 1, held, deniedProjects);
  }
}

function prepareObjects(o, groups, check, progress) {
  const batch = [];
  let count = 0;
  function verify() {
    if (batch.length) verifyObjects(o, batch);
    batch.length = 0;
    progress('verified store objects ' + count + '/' + groups.length);
  }
  for (const g of groups) {
    if (count % 512 === 0) check(true);
    if (g.fresh) {
      let data;
      for (const row of g.rows) {
        try { data = content(row, g.hash); break; }
        catch (err) { if (!denied(err)) throw err; }
      }
      if (!data) { g.skip = true; continue; }
      let stat;
      try { stat = writeNew(g.path, data, true); }
      catch (err) { if (!denied(err)) throw err; g.skip = true; continue; }
      g.anchor = { path: g.path, stat };
    } else if (current(g.anchor, true).nlink !== g.anchor.stat.nlink) changed();
    batch.push(g);
    count++;
    if (batch.length >= 8192) verify();
  }
  if (batch.length) verify();
}

function measure(groups, after) {
  let total = 0n, stored = 0n;
  for (const g of groups) {
    if (g.anchor && !g.removed && (after || !g.fresh || g.undo)) {
      const s = after ? current(g.anchor, true) : g.anchor.stat;
      const bytes = allocation(s);
      stored += bytes;
      total += bytes;
    }
    for (const row of g.rows) {
      const s = after ? row.result ?? row.stat : row.stat;
      if (!sameEntry(g.anchor?.stat, s)) total += allocation(s);
    }
  }
  return { total, stored };
}

export function applyPersonal(o, projects, selected, dir, receipt, checkRoot, progress) {
  const undo = !!receipt;
  let completed = 0, skippedWrites = 0, removed = 0;
  const identity = storeSecurity(o, !o.storeIdentity);
  if (o.storeIdentity && o.storeIdentity !== identity) changed();
  const storeStat = localDirectory(o.store);
  if (!identity.startsWith(storeStat.ino + ' ') || storeStat.dev !== o.device) changed();
  return withProjectLock(o.store, (_, guard) => lockProjects(projects, (unavailable, verify) => {
    function check(quick = false) {
      guard();
      checkRoot();
      if (!sameEntry(storeStat, localDirectory(o.store))) changed();
      verify(quick);
      dir.verify();
      receipt?.verify(!quick);
      if (!quick && storeSecurity(o) !== identity) changed();
    }
    check();
    projects.filter(p => !unavailable.has(p.index)).forEach(p => p.guard());
    const groups = [];
    for (const g of selected) {
      const rows = g.rows.filter(r => !unavailable.has(r.project));
      if (rows.length < (!undo && g.fresh ? 2 : 1)) { skippedWrites += g.rows.length; continue; }
      skippedWrites += g.rows.length - rows.length;
      groups.push({ ...g, rows, undo });
    }
    if (!undo) {
      prepareObjects(o, groups, check, progress);
      check();
      // All immutable contents and the complete index are verified before
      // replacing the first project path, including on a partial operation.
      receipt = writeIndex(dir, o, groups.filter(g => !g.skip));
    }
    check();
    const before = measure(groups, false);
    let processed = 0;
    try {
      for (const g of groups) {
        if (processed % 512 === 0) check(true);
        if (processed % 4096 === 0) progress('shared or detached ' + completed + ' paths');
        processed++;
        if (g.skip) { skippedWrites += g.rows.length; continue; }
        const anchor = g.anchor.stat;
        let links = anchor.nlink;
        const bytes = content(g.anchor, g.hash, true);
        if (info(g.path).nlink !== links) changed();
        let success = 0;
        for (const row of g.rows) {
          try {
            row.result = replace(row, g, undo, bytes);
          } catch (err) {
            if (!denied(err) || !sameEntry(info(row.path), row.stat)) throw err;
            skippedWrites++;
            continue;
          }
          success++;
          completed++;
          links += undo ? -1n : 1n;
        }
        if (current(g.anchor, true).nlink !== links) changed();
        if (links === 1n && (undo ? g.remove && success > 0 : g.fresh && !success)) {
          removeOwn(g.path, anchor, storeStat);
          g.removed = true;
          removed++;
        }
      }
      check();
    } catch (e) {
      throw new Error('Personal sharing stopped after ' + completed +
        ' verified paths. Keep the store and index. Stop writers and preview --personal --undo.', { cause: e });
    }
    const after = measure(groups, true);
    const overhead = undo ? 0n : allocation(receipt.stat);
    progress('verified ' + completed + ' paths');
    return { completed, skippedWrites, removedObjects: removed, indexSha256: receipt.hash,
      recoveryBytes: String(undo ? 0n : receipt.stat.size), recoveryAllocation: String(overhead),
      storeAllocationBefore: String(before.stored), storeAllocationAfter: String(after.stored),
      allocationBefore: String(before.total), allocationAfter: String(after.total),
      allocationReduction: String(before.total - after.total),
      netAllocationReduction: String(before.total - after.total - overhead) };
  }));
}
