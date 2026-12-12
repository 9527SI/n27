import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { linkSync, mkdirSync, writeFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createScratch } from '../../src/scratch.mjs';
import { audit, scan } from '../../src/index.mjs';
import { auditHtml } from '../../src/audit/html.mjs';
import { text } from '../../src/audit/html-text.mjs';

const cli = fileURLToPath(new URL('../../bin/n27.mjs', import.meta.url));
const empty = { projectDuplicatesOnlyBytes: '0', storeMatchesOnlyBytes: '0', overlapBytes: '0', totalBytes: '0' };

function setup(t) {
  const { path, cleanup } = createScratch('n27-copy-accounting-');
  t.after(cleanup);
  const root = join(path, 'private-projects');
  const store = join(path, 'private-store', 'v10');
  for (const name of ['files', 'index']) mkdirSync(join(store, name), { recursive: true });
  const projects = ['a', 'b'].map(name => join(root, name));
  const [a, b] = projects.map(dir => {
    const pkg = join(dir, 'node_modules', 'private-lib');
    mkdirSync(pkg, { recursive: true });
    writeFileSync(join(dir, 'package.json'), '{}');
    return pkg;
  });
  function blob(data, value = data, suffix = '') {
    const hash = createHash('sha512').update(data).digest('hex');
    const dir = join(store, 'files', hash.slice(0, 2));
    mkdirSync(dir, { recursive: true });
    const file = join(dir, hash.slice(2) + suffix);
    writeFileSync(file, value, { flag: 'wx' });
    return file;
  }
  const run = (...args) => {
    const r = spawnSync(process.execPath, [cli, ...args], {
      cwd: path, encoding: 'utf8', windowsHide: true, timeout: 12000, env: { ...process.env, N27_LANG: 'en' },
    });
    assert.equal(r.status, 0, r.stderr);
    assert.doesNotMatch(r.stdout + r.stderr, /private-|n27-copy-accounting|[a-f0-9]{48}/);
    return r.stdout;
  };
  const lookup = { lookupStore: store, redact: true };
  const full = { includeStore: store, compareStore: true, redact: true };
  return { root, store, projects, a, b, blob, run, lookup, full };
}

test('project and store copies form three disjoint amounts even with aliases and executable variants', async t => {
  const { root, store, projects, a, b, blob, run, lookup, full } = setup(t);
  for (const project of [a, b]) {
    writeFileSync(join(project, 'both'), 'abcdefgh');
    writeFileSync(join(project, 'projects'), 'abcd');
  }
  linkSync(join(a, 'both'), join(b, 'hardlink'));
  blob('abcdefgh');
  blob('abcdefgh', 'abcdefgh', '-exec');
  blob('abcd', 'bad!'); // Correct address, wrong bytes. No store match.
  linkSync(blob('xyz'), join(a, 'already-shared'));
  writeFileSync(join(b, 'other'), 'xyz');
  blob('xy');
  writeFileSync(join(b, 'store'), 'xy');
  const expected = { projectDuplicatesOnlyBytes: '4', storeMatchesOnlyBytes: '10', overlapBytes: '11', totalBytes: '25' };
  for (const settings of [lookup, full]) {
    for (const paths of [projects, [...projects].reverse()]) {
      const result = await audit(paths, { ...settings, largestPackages: 1, projectSharing: true, topPackages: 1 });
      assert.equal(result.uniqueFileBytes, '32');
      assert.equal(result.sameVolumeDuplicateBytes, '15');
      assert.equal((result.store ?? result.storeLookup).separateCopies.bytes, '21');
      assert.deepEqual(result.copyBreakdown, expected);
      for (const [language, labels] of Object.entries(text)) {
        const html = auditHtml(result, { language });
        for (const key of ['countedOnce', 'projectsAlone', 'storeAlone', 'overlap']) assert(html.includes(labels[key]));
        assert.doesNotMatch(html, /private-|undefined|<script/);
      }
    }
  }
  const summary = await scan(root, { mode: 'duplicates', lookupStore: store, summary: true });
  assert.deepEqual(summary.totals.copyBreakdown, expected);
  const args = ['scan', root, '--duplicates', '--lookup-store', store, '--top-store-copies', '1'];
  assert.deepEqual(JSON.parse(run(...args, '--json')).totals.copyBreakdown, expected);
  assert.match(run(...args, '--html'), /Extra copies counted once/);
  assert.match(run(...args), /Extra copies counted once · 25 B/);
  assert.match(run('audit', '--redact', '--include-store', store, '--compare-store', ...projects), /Overlap · 11 B/);
});

test('a verified store copy adds one baseline only when no selected file already links to the store', async t => {
  const { projects, a, b, blob, store, lookup, full } = setup(t);
  const data = '12345678';
  const key = blob(data);
  writeFileSync(join(a, 'single'), data);
  const one = { ...empty, storeMatchesOnlyBytes: '8', totalBytes: '8' };
  assert.deepEqual((await audit(projects, lookup)).copyBreakdown, one);
  writeFileSync(join(b, 'same'), data);
  assert.deepEqual((await audit(projects, full)).copyBreakdown, { ...one, overlapBytes: '8', totalBytes: '16' });
  linkSync(key, join(a, 'already-shared'));
  for (const mode of [lookup, full]) {
    const result = await audit(projects, mode);
    assert.deepEqual(result.copyBreakdown, { ...empty, overlapBytes: '16', totalBytes: '16' });
  }
  for (const mode of [{}, { includeStore: store }, { includeStore: store, linksOnly: true }]) {
    assert(!('copyBreakdown' in await audit(projects, mode)));
  }
  assert.deepEqual((await audit(projects, { ...lookup, package: 'absent' })).copyBreakdown, empty);
});

test('the combined copy count stays unknown when a nonempty project file lacks an ID', async t => {
  const { projects, a, b, blob, lookup, full } = setup(t);
  const path = join(a, 'unknown');
  writeFileSync(path, 'x');
  for (const folder of [a, b]) writeFileSync(join(folder, 'known'), 'data');
  blob('data');
  const { lstat } = fs;
  t.mock.method(fs, 'lstat', async (name, options) => {
    const stat = await lstat(name, options);
    if (name === path) stat.ino = 0n;
    return stat;
  });
  syncBuiltinESMExports();
  try {
    for (const mode of [lookup, full]) {
      const result = await audit(projects, mode);
      assert.equal(result.copyBreakdown, null);
      assert.equal(result.sameVolumeDuplicateBytes, '4');
      assert(auditHtml(result, { language: 'en' }).includes(text.en.unknownOverlap));
    }
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
});
