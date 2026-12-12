import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

// Release archives include the guide itself. Only the standalone inspector
// can be pinned in the tag before the archive hashes exist.
export function checkDownloads(guide, release, { preparingTag = false } = {}) {
  const base = 'https://github.com/9527SI/n27/releases/';
  const tables = guide.split(/^### \[/m).slice(1);
  assert(tables.length > 0, 'Missing checksum table');
  const known = new Set();
  let published;
  for (const [index, table] of tables.entries()) {
    const version = table.split(']')[0];
    assert.match(version, /^\d+\.\d+\.\d+-alpha\.\d+$/);
    assert(!known.has(version), 'Duplicate checksum table');
    known.add(version);
    assert(table.startsWith(version + '](' + base + 'tag/v' + version + ')'));
    const rows = [...table.matchAll(/^\| \[[^\]]+\]\(([^)]+)\) \| `([a-f0-9]{64})` \|\r?$/gm)];
    const names = ['n27-' + version + '.tgz', 'n27-windows-' + version + '.zip', 'SHA256SUMS'];
    if (version !== '0.1.0-alpha.4') names.unshift('n27-inspect-' + version + '.mjs');
    const incomplete = index === 0 && rows.length === 1 && preparingTag;
    if (incomplete) names.length = 1;
    const prefix = base + 'download/v' + version + '/';
    assert.deepEqual(rows.map(row => row[1]), names.map(name => prefix + name), 'Release files for ' + version);
    if (!index) {
      assert.equal(version, release.version, 'The site must use the first checksum table');
      assert.equal(rows[0][2], release.inspect, 'The site and guide disagree about Inspect');
    }
    if (incomplete) continue;
    const content = rows.slice(0, -1).map((row, i) => row[2] + '  ' + names[i] + '\n').join('');
    const checksum = createHash('sha256').update(content).digest('hex');
    assert.equal(checksum, rows.at(-1)[2], 'Checksum file for ' + version);
    published ??= { version, checksum };
  }
  assert(published, 'No complete published release');
  return published;
}
