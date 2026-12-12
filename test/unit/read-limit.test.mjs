import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { linkSync, mkdirSync, writeFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { audit, scan } from '@9527si/n27';
import { parseAuditArgs } from '../../src/cli/audit.mjs';
import { parseScanArgs } from '../../src/cli/scan.mjs';
import { createScratch } from '../../src/scratch.mjs';

const cli = fileURLToPath(new URL('../../bin/n27.mjs', import.meta.url));

function setup(t) {
  const { path: root, cleanup } = createScratch('n27-read-limit-');
  t.after(cleanup);
  const project = join(root, 'private-app');
  const pkg = join(project, 'node_modules', 'private-lib');
  mkdirSync(pkg, { recursive: true });
  writeFileSync(join(project, 'package.json'), '{}');
  const store = join(root, 'private-store', 'v10');
  mkdirSync(join(store, 'index'), { recursive: true });
  const hash = createHash('sha512').update('abc').digest('hex');
  const shard = join(store, 'files', hash.slice(0, 2));
  mkdirSync(shard, { recursive: true });
  const blob = join(shard, hash.slice(2));
  writeFileSync(blob, 'abc');
  return { project, pkg, store, blob };
}

// Count the actual reads independently of progress callbacks, including
// concurrent reads that finish while a sibling is being cancelled.
function countReads(t) {
  const original = fs.open;
  let bytes = 0;
  fs.open = async (...args) => {
    const file = await original(...args);
    const read = file.read.bind(file);
    file.read = async (...parameters) => {
      const result = await read(...parameters);
      bytes += result.bytesRead;
      return result;
    };
    return file;
  };
  syncBuiltinESMExports();
  t.after(() => { fs.open = original; syncBuiltinESMExports(); });
  return () => bytes;
}

function exceeded(error) {
  assert(error instanceof RangeError);
  assert.equal(error.code, 'N27_READ_LIMIT');
  assert.match(error.message, /--max-read-bytes/);
  assert.doesNotMatch(error.message, /private-|n27-read-limit/);
  return true;
}

test('four digest workers share one ceiling and stop before exceeding it', async t => {
  const { project, pkg } = setup(t);
  const reads = countReads(t);
  writeFileSync(join(pkg, 'unique'), 'four');
  assert.equal((await audit([project], { maxReadBytes: 0 })).sameVolumeDuplicateBytes, '0');
  for (let i = 0; i < 16; i++) writeFileSync(join(pkg, String(i)), 'abc');
  await assert.rejects(audit([project], { maxReadBytes: 0n }), exceeded);
  assert.equal(reads(), 0);
  const events = [];
  await assert.rejects(audit([project], {
    maxReadBytes: 47, redact: true, onProgress: event => { events.push(event); },
  }), exceeded);
  assert(reads() <= 47);
  assert(!events.some(event => event.phase === 'complete'));
  const before = reads();
  const result = await audit([project], { maxReadBytes: 48n });
  assert.equal(reads() - before, 48);
  assert.equal(result.sameVolumeDuplicateBytes, '45');
  assert.deepEqual(result, await audit([project]));
});

test('both store modes charge project and store reads together and reuse verified links', async t => {
  const { project, pkg, store, blob } = setup(t);
  writeFileSync(join(pkg, 'one'), 'abc');
  const reads = countReads(t);
  for (const settings of [{ lookupStore: store }, { includeStore: store, compareStore: true }]) {
    const before = reads();
    await assert.rejects(audit([project], { ...settings, maxReadBytes: 5 }), exceeded);
    assert.equal(reads() - before, 3);
    const result = await audit([project], { ...settings, maxReadBytes: 6 });
    assert.equal(result.copyBreakdown.totalBytes, '3');
  }
  linkSync(blob, join(pkg, 'two'));
  linkSync(blob, join(pkg, 'alias'));
  const options = { mode: 'duplicates', lookupStore: store };
  await assert.rejects(scan(project, { ...options, maxReadBytes: 5n }), exceeded);
  let last;
  const result = await scan(project, {
    ...options, maxReadBytes: 6, onProgress: event => { last = event; },
  });
  assert.equal(last.contentBytesRead, '6');
  assert.equal(result.totals.copyBreakdown.overlapBytes, '3');
});

test('sampling and full reads spend the same budget without accepting a sample as proof', async t => {
  const { project, pkg } = setup(t);
  const data = Buffer.alloc(1024 * 1024, 7);
  for (const name of ['left', 'right']) writeFileSync(join(pkg, name), data);
  const reads = countReads(t);
  const samples = 2 * 20480;
  const required = samples + 2 * data.length;
  for (const maxReadBytes of [samples - 1, samples, required - 1]) {
    const before = reads();
    await assert.rejects(scan(project, { mode: 'duplicates', maxReadBytes }), exceeded);
    assert(reads() - before <= maxReadBytes);
  }
  const before = reads();
  const result = await scan(project, { mode: 'duplicates', maxReadBytes: required, summary: true });
  assert.equal(reads() - before, required);
  assert.equal(result.totals.sameVolumeDuplicateBytes, String(data.length));
});

test('invalid limits fail before traversal and progress handlers cannot inject diagnostics', async t => {
  const { project } = setup(t);
  for (const value of [false, null, -1, -1n, 0.5, '', '3', NaN, Infinity, 2 ** 53, 10n ** 30n]) {
    await assert.rejects(audit(['missing-project'], { maxReadBytes: value, redact: true }), /maxReadBytes/);
    await assert.rejects(scan('missing', { mode: 'duplicates', maxReadBytes: value }), /maxReadBytes/);
  }
  await assert.rejects(audit([project], { maxReadBytes: 0, linksOnly: true }), /linksOnly/);
  await assert.rejects(scan(project, { maxReadBytes: 1 }), /duplicates/);
  for (const arg of ['-1', '01', '0.5', '1e6', '9'.repeat(31), undefined]) {
    assert.throws(() => parseAuditArgs(['--max-read-bytes', arg]));
    assert.throws(() => parseScanArgs([project, '--duplicates', '--max-read-bytes', arg]));
  }
  const twice = ['--max-read-bytes', '0', '--max-read-bytes', '1'];
  assert.throws(() => parseAuditArgs(twice), /once/);
  assert.throws(() => parseScanArgs([project, '--duplicates', ...twice]), /once/);
  const onProgress = () => { throw Object.assign(new RangeError('private-name'), { code: 'N27_READ_LIMIT' }); };
  await assert.rejects(audit([project], { onProgress, redact: true }), /^Error: Audit failed/);
  await assert.rejects(scan(project, { mode: 'duplicates', onProgress }), /^Error: Scan failed/);
});

test('exhausting the read allowance leaves stdout empty in JSON and HTML modes', t => {
  const { project, pkg } = setup(t);
  writeFileSync(join(pkg, 'one'), 'abc');
  writeFileSync(join(pkg, 'two'), 'abc');
  for (const args of [['scan', '--duplicates', '--html'], ['audit', '--redact', '--json']]) {
    const run = limit => spawnSync(process.execPath, [cli, ...args, '--max-read-bytes', limit, project],
      { encoding: 'utf8', windowsHide: true, timeout: 15000 });
    const failed = run('5');
    assert.equal(failed.status, 1);
    assert.equal(failed.stdout, '');
    assert.match(failed.stderr, /--max-read-bytes/);
    assert.doesNotMatch(failed.stderr, /private-|n27-read-limit/);
    const success = run('6');
    assert.equal(success.status, 0, success.stderr);
    if (args[0] === 'scan') assert.match(success.stdout, /^<!doctype html>/i);
    else assert.equal(JSON.parse(success.stdout).sameVolumeDuplicateBytes, '3');
  }
});
