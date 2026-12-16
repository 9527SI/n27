import { constants, copyFileSync, linkSync, renameSync, unlinkSync, utimesSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { withProjectLock } from '../operation-lock.mjs';
import { info, localDirectory, sameEntry } from '../project.mjs';
import { checkFile, content } from './plan.mjs';
import { access, foreignOwner, metadata } from './metadata.mjs';
import { sha } from './projects.mjs';
import { load, save } from './recovery.mjs';

export function locked(projects, run, guards = []) {
  if (guards.length === projects.length) return run((quick = false) => {
    guards.forEach(verify => verify());
    projects.forEach(project => project.verify(quick));
  });
  const project = projects[guards.length];
  return withProjectLock(project.modules, (_, verify) => locked(projects, run, [...guards, verify]));
}

function validate(row, links, changed) {
  if (sha(content(row, links, changed)) !== row.hash) throw new Error('Selected content changed.');
}

function temporary(row) {
  return join(dirname(row.path), '.n27-' + randomUUID() + '.tmp');
}

function cleanup({ tmp, created, row }) {
  if (!tmp || !created || !sameEntry(row.parent, localDirectory(dirname(tmp)))) return;
  if (sameEntry(created, info(tmp))) unlinkSync(tmp);
}

function stage(first, row, count, undo) {
  validate(first, count, true);
  validate(row, undo ? count : 1n, undo);
  const tmp = temporary(row);
  if (undo) copyFileSync(row.path, tmp, constants.COPYFILE_EXCL);
  else linkSync(first.path, tmp);
  const created = info(tmp);
  const item = { first, row, created, tmp };
  try {
    if (!created?.isFile() || (undo ? created.nlink !== 1n || created.mode !== row.stat.mode ||
        created.uid !== row.stat.uid || created.gid !== row.stat.gid : !sameEntry(first.stat, created))) {
      throw new Error('Temporary file identity or permissions did not match.');
    }
    if (undo) utimesSync(tmp, created.atime, Number(row.originalTime) / 1e9);
    return item;
  } catch (error) { cleanup(item); throw error; }
}

// Create and verify the independent recovery data first. A stopped batch can be
// undone from the same receipt, including a partially completed link group.
export function apply(projects, groups, options, dir, recovery) {
  return locked(projects, verify => {
    verify();
    const undo = Boolean(recovery);
    let backup, completed = 0;
    if (!undo) {
      backup = save(dir, projects, groups, options);
      recovery = load(dir, projects, backup.hash);
    }
    const counts = new Map();
    let batch = [];
    function commit() {
      verify(true);
      recovery.verify();
      const acls = metadata(batch.flatMap(({ row, tmp }) => [row.path, tmp]), options.allowForeignOwner);
      if (batch.some(({ row }, i) => {
        const old = acls[i * 2], next = acls[i * 2 + 1];
        if (!old || !next || sha(old) !== row.metadata) return true;
        if (undo && row.foreignOwner && options.allowForeignOwner) {
          return foreignOwner(next) || sha(access(next)) !== row.access;
        }
        return old !== next;
      })) {
        throw new Error('Staged files or their destinations have different permissions.');
      }
      for (const item of batch) {
        const { first, row, created, tmp } = item;
        const count = counts.get(first);
        const temp = { ...row, path: tmp, stat: info(tmp) };
        if (!sameEntry(created, temp.stat) || temp.stat.size !== row.stat.size) throw new Error('Staged file changed.');
        validate(temp, undo ? 1n : count, true);
        validate(row, undo ? count : 1n, undo);
        checkFile(first, count, true);
        // Both names are siblings. Never unlink an original before rename.
        renameSync(tmp, row.path);
        item.tmp = null;
        if (undo) counts.set(first, count - 1n);
        const current = info(row.path);
        if (!sameEntry(created, current)) throw new Error('Replaced file could not be verified.');
        validate({ ...row, stat: current }, undo ? 1n : count, true);
        completed++;
      }
      options.onBatch?.(completed);
      batch = [];
    }
    try {
      verify();
      if (options.optimize) projects.forEach(project => project.guard());
      for (const [first, ...others] of groups) {
        let count = first.stat.nlink;
        checkFile(first);
        counts.set(first, count);
        for (const row of others) {
          batch.push(stage(first, row, count, undo));
          if (!undo) counts.set(first, ++count);
          if (batch.length >= 1024) { commit(); count = counts.get(first); }
        }
      }
      if (batch.length) commit();
      verify();
      recovery.verify();
    } catch (error) {
      const reason = ['EACCES', 'EPERM', 'EBUSY', 'EXDEV', 'ENOSPC'].includes(error.code) ? ' (' + error.code + ')' : '';
      throw new Error('Stopped after ' + completed + ' verified changes' + reason +
        '. Keep the recovery directory. Check access and file changes, then preview --undo with the same projects.', { cause: error });
    } finally {
      for (const item of batch) cleanup(item);
    }
    return { completed, ...(backup && { recoveryBytes: backup.bytes, indexSha256: backup.hash }) };
  });
}
