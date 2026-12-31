import assert from 'node:assert/strict';
import { physicalEntries } from '../src/audit/walk.mjs';

// Both snapshots include their own store. Only the change in overlap
// needs subtracting, even when the new project brings in another version.
export function addedFootprint(first, pair) {
  const change = (before, after) => String(BigInt(after) - BigInt(before));
  const allocation = {};
  for (const key of ['projectsBytes', 'storeBytes', 'sharedBytes', 'combinedBytes']) {
    allocation[key] = change(first.allocation[key], pair.allocation[key]);
  }
  const { projectsBytes, storeBytes, sharedBytes, combinedBytes } = allocation;
  assert.equal(BigInt(combinedBytes), BigInt(projectsBytes) + BigInt(storeBytes) - BigInt(sharedBytes));
  return {
    logicalBytes: change(first.logicalBytes, pair.logicalBytes),
    uniqueFileBytes: change(first.uniqueFileBytes, pair.uniqueFileBytes),
    combinedUniqueFileBytes: change(first.store.combinedUniqueFileBytes, pair.store.combinedUniqueFileBytes),
    allocation,
  };
}

// The benchmark has a small, fixed set of files. Use the same stat snapshots
// as the audit, with one record per ID across all projects and the store.
export function allocationMeter() {
  if (!['win32', 'linux', 'darwin'].includes(process.platform)) {
    throw new Error('Allocation measurements support Windows, Linux and macOS.');
  }
  const accept = physicalEntries();
  const files = new Map();

  function scanEntry(stat, project) {
    if (!accept(stat, project)) return false;
    if (!stat.isFile()) return true;
    const { dev, ino, nlink, size, blocks } = stat;
    if (!ino || nlink < 1n || typeof blocks !== 'bigint' || blocks < 0n) {
      throw new Error('File IDs and allocation counts are required.');
    }
    const key = dev + ':' + ino;
    let file = files.get(key);
    if (!file) {
      file = { size, blocks, nlink, projects: false, store: false, paths: new Map() };
      files.set(key, file);
    } else if (file.blocks !== blocks || file.size !== size || file.nlink !== nlink) {
      throw new Error('File allocation changed during the benchmark.');
    }
    // Project indices start at zero. The store walk has no project index.
    if (project === undefined) file.store = true;
    else {
      file.projects = true;
      file.paths.set(project, (file.paths.get(project) ?? 0n) + 1n);
    }
    return true;
  }

  function report({ uniqueFileBytes, store }) {
    let projects = 0n, storage = 0n, shared = 0n;
    let projectLength = 0n, storeLength = 0n, sharedLength = 0n;
    for (const file of files.values()) {
      // st_blocks is in 512-byte units. st_blksize is an I/O hint.
      const bytes = file.blocks * 512n;
      if (file.projects) { projects += bytes; projectLength += file.size; }
      if (file.store) { storage += bytes; storeLength += file.size; }
      if (file.projects && file.store) { shared += bytes; sharedLength += file.size; }
    }
    assert.equal(String(projectLength), uniqueFileBytes);
    assert.equal(String(storeLength), store.uniqueFileBytes);
    assert.equal(String(sharedLength), store.sharedBytes);
    return {
      projectsBytes: String(projects), storeBytes: String(storage), sharedBytes: String(shared),
      combinedBytes: String(projects + storage - shared),
    };
  }

  // Both counters observe the same stat snapshots. Check each component:
  // an error in the overlap can otherwise cancel out an error in a total.
  function verify(audit, projects) {
    const result = report(audit);
    assert(audit.allocation && audit.store.allocation, 'Missing file allocation data.');
    assert.equal(result.projectsBytes, audit.allocation.bytes);
    assert.equal(result.storeBytes, audit.store.allocation.bytes);
    assert.equal(result.sharedBytes, audit.store.allocation.sharedBytes);
    assert.equal(result.combinedBytes, audit.store.allocation.combinedBytes);
    // Check each project's path count independently against the link count.
    // The audit itself only keeps the last project seen for each linked ID.
    if (projects) {
      for (const [index, project] of projects.entries()) {
        let local = 0n;
        for (const file of files.values()) {
          if (file.paths.get(index) === file.nlink) local += file.blocks * 512n;
        }
        assert.equal(project.sharing.withinProjectAllocatedBytes, String(local));
      }
    }
    return result;
  }
  return { scanEntry, report, verify };
}
