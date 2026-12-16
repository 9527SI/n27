import { dirname } from 'node:path';
import { localDirectory, physicalPath, readDependency, sameEntry, info } from '../project.mjs';
import { candidates, fileId, sha } from './projects.mjs';
import { access, foreignOwner, metadata } from './metadata.mjs';

function add(map, key, row) {
  if (!map.has(key)) map.set(key, []);
  map.get(key).push(row);
}

function eligible(rows, options) {
  return rows.length > 1 && (options.deep || rows.some(row => row.project !== rows[0].project));
}

// Scripts keep their original package-relative path. Opt in separately
// to matching identical non-executable assets at different paths.
function matchPath(row, options) {
  const suffix = options.deep && /\.(map|woff2?|ttf|svg|png|md|txt)$/i.exec(row.file);
  return suffix ? ['asset', suffix[1].toLowerCase()] : row.file;
}

// Check before reading and again immediately before replacing a name.
export function checkFile(row, links = row.stat.nlink, changedLinks = false) {
  const { path, stat, parent } = row;
  const now = info(path);
  if (!now?.isFile() || !sameEntry(now, stat) || now.nlink !== links || stat.mode !== now.mode ||
      stat.size !== now.size || stat.mtimeNs !== now.mtimeNs || stat.birthtimeNs !== now.birthtimeNs ||
      (!changedLinks && stat.ctimeNs !== now.ctimeNs) ||
      !sameEntry(parent, localDirectory(dirname(path))) || physicalPath(path) !== path) {
    throw new Error('A selected file changed. Stop other writers and check the recovery directory.');
  }
  return now;
}

export function content(row, links, changedLinks) {
  const stat = checkFile(row, links, changedLinks);
  return readDependency(row.path, (row.native ? 128n : 64n) * 1024n * 1024n, stat);
}

function* commonPackages(projects, options, stats, saved) {
  const shared = new Map();
  for (const project of projects) {
    for (const [key, pkg] of project.packages) {
      if (!options.package || options.package === pkg.name) {
        add(shared, options.crossVersion ? pkg.name : pkg.id, { project, key, pkg });
      }
    }
  }
  for (const places of shared.values()) {
    if (!options.deep && !eligible(places, options)) continue;
    stats.commonPackages++;
    const matches = new Map();
    for (const { project, key, pkg } of places) {
      for (const row of candidates(project, key, pkg, options.minBytes, options.undo, stats, options)) {
        const { stat } = row;
        const identity = options.undo ? fileId(stat) : '';
        if (saved && !saved.has(identity)) continue;
        add(matches, JSON.stringify([matchPath(row, options), String(stat.size), String(stat.mode), String(stat.uid), String(stat.gid),
          identity, row.native ? pkg.id : '']), row);
      }
    }
    for (const rows of matches.values()) {
      if (!eligible(rows, options)) continue;
      // Refuse to split an unexpected link to a path outside this selection.
      if (options.undo && BigInt(rows.length) !== rows[0].stat.nlink) { stats.drift += rows.length; continue; }
      const byHash = new Map();
      for (const row of rows) {
        const hash = sha(content(row));
        row.hash = hash;
        row.token = sha(JSON.stringify([row.project, row.relative]));
        add(byHash, hash, row);
      }
      for (const same of byHash.values()) {
        if (eligible(same, options)) yield same;
        else stats.differentContent += same.length;
      }
    }
  }
}

function recover(rows, saved, stats) {
  const record = saved.get(fileId(rows[0].stat));
  if (!record) return;
  const first = rows.find(row => row.token === record.primary);
  const targets = rows.filter(row => row !== first);
  if (!first || record.hash !== first.hash || record.metadata !== first.metadata ||
      record.modified !== String(first.stat.mtimeNs) || record.created !== String(first.stat.birthtimeNs) ||
      !targets.every(row => Object.hasOwn(record.times, row.token))) {
    stats.drift += targets.length;
    return;
  }
  for (const row of targets) row.originalTime = record.times[row.token];
  return [first, ...targets];
}

export function plan(projects, options, saved) {
  const stats = { commonPackages: 0, unsuitablePackages: 0, outsideSize: 0, linked: 0,
    differentContent: 0, permissions: 0, drift: 0, foreignOwner: 0, crossVersion: 0, native: 0 };
  const groups = [];
  let batch = [], count = 0, compared = 0;
  function finish() {
    const tokens = metadata(batch.flatMap(rows => rows.map(row => row.path)), options.allowForeignOwner);
    let i = 0;
    for (const rows of batch) {
      const parts = new Map();
      for (const row of rows) {
        const value = tokens[i++];
        if (value !== null) {
          row.metadata = sha(value);
          row.access = sha(access(value));
          row.foreignOwner = foreignOwner(value);
          add(parts, row.metadata, row);
        } else stats.permissions++;
      }
      for (const same of parts.values()) {
        if (!eligible(same, options) || (saved && same.length !== rows.length)) { stats.permissions += same.length; continue; }
        if (same.length > 900) { stats.linkLimit = (stats.linkLimit ?? 0) + same.length; continue; }
        const group = saved ? recover(same, saved, stats) : same;
        if (group) groups.push(group);
      }
    }
    compared += count;
    options.onCompare?.(compared);
    batch = []; count = 0;
  }
  for (const rows of commonPackages(projects, options, stats, saved)) {
    batch.push(rows); count += rows.length;
    if (count >= 4096) finish();
  }
  if (count) finish();
  const byPackage = new Map();
  let files = 0, bytes = 0n, allocated = 0n;
  if (options.deep) Object.assign(stats, { withinProject: 0, nested: 0, relocatedAssets: 0 });
  const involved = new Set();
  for (const [first, ...others] of groups) {
    if (options.deep) {
      const owners = new Set([first.project]);
      for (const row of others) {
        if (owners.has(row.project)) stats.withinProject++;
        if (first.key.includes('/node_modules/') || row.key.includes('/node_modules/')) stats.nested++;
        if (row.file !== first.file) stats.relocatedAssets++;
        owners.add(row.project);
      }
    }
    if (first.foreignOwner) stats.foreignOwner += others.length;
    if (first.native) stats.native += others.length;
    stats.crossVersion += others.filter(row => row.version !== first.version).length;
    const length = first.stat.size * BigInt(others.length);
    byPackage.set(first.name, (byPackage.get(first.name) ?? 0n) + length);
    involved.add(first.project);
    for (const row of others) {
      involved.add(row.project);
      if (typeof row.stat.blocks !== 'bigint' || row.stat.blocks < 0n) allocated = null;
      else if (allocated !== null) allocated += row.stat.blocks * 512n;
    }
    files += others.length; bytes += length;
  }
  const packages = [...byPackage].sort((a, b) => Number(b[1] - a[1])).slice(0, 10)
    .map(([name, size]) => ({ ...(options.packageNames && { name }), bytes: String(size) }));
  return { groups, report: {
    projects: projects.length, involved: involved.size, groups: groups.length, files, bytes: String(bytes),
    allocatedBytes: allocated === null || saved ? null : String(allocated),
    packageCount: byPackage.size, topPackages: packages, stats,
  } };
}
