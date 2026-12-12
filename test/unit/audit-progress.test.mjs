import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { link, mkdir, rename, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { audit } from '@9527si/n27';
import { AuditProgress } from '../../src/audit/progress.mjs';
import { createScratch } from '../../src/scratch.mjs';

const cli = fileURLToPath(new URL('../../bin/n27.mjs', import.meta.url));

async function setup(t) {
  const { path: root, cleanup } = createScratch('n27-notify-');
  t.after(cleanup);
  const project = join(root, 'private-app');
  const dir = join(project, 'node_modules', '@internal', 'private-pkg');
  const store = join(root, 'private-store', 'v10');
  await mkdir(dir, { recursive: true });
  await mkdir(join(store, 'index'), { recursive: true });
  const hash = createHash('sha512').update('abc').digest('hex');
  const shard = join(store, 'files', hash.slice(0, 2));
  await mkdir(shard, { recursive: true });
  await writeFile(join(shard, hash.slice(2)), 'abc');
  await writeFile(join(store, 'index', 'metadata'), 'metadata');
  await writeFile(join(dir, 'private-a'), 'abc');
  await link(join(dir, 'private-a'), join(dir, 'private-alias'));
  await writeFile(join(dir, 'private-b'), 'abc');
  return { dir, project, store };
}

test('progress counts file paths and bytes actually read without changing the report', async t => {
  const { project, store } = await setup(t);
  for (const [options, bytes, storeFiles] of [
    [{ linksOnly: true }, '0', 0],
    [{ linksOnly: true, includeStore: store }, '0', 2],
    [{ includeStore: store }, '6', 2],
    [{ compareStore: true, includeStore: store }, '9', 2],
    [{}, '6', 0],
  ]) {
    const events = [];
    const report = await audit([project, project], {
      ...options, async onProgress(event) {
        assert(Object.isFrozen(event));
        await setImmediate();
        events.push(event);
      },
    });
    assert.deepEqual(report, await audit([project], options));
    assert.deepEqual(events[0], { phase: 'projects', projectFiles: 0, storeFiles: 0, contentBytesRead: '0' });
    assert.deepEqual(events.at(-1), { phase: 'complete', projectFiles: 3, storeFiles, contentBytesRead: bytes });
    assert.doesNotMatch(JSON.stringify(events), /private|internal|n27-notify|[a-f0-9]{40}/);
    for (let i = 1; i < events.length; i++) {
      const previous = events[i - 1], current = events[i];
      assert(current.projectFiles >= previous.projectFiles);
      assert(current.storeFiles >= previous.storeFiles);
      assert(BigInt(current.contentBytesRead) >= BigInt(previous.contentBytesRead));
    }
  }
});

test('large file samples and verified content reads are accounted separately', async t => {
  const { dir, project } = await setup(t);
  const data = Buffer.alloc(1024 * 1024, 7);
  const other = Buffer.from(data);
  other[0]++;
  const tail = Buffer.from(data);
  tail[tail.length - 1]++;
  const middle = Buffer.from(data);
  middle[data.length / 2]++;
  const between = Buffer.from(data);
  between[data.length / 4]++;
  for (const [name, bytes] of [
    ['one', data], ['two', data], ['third', other], ['fourth', tail], ['fifth', middle], ['sixth', between],
  ]) {
    await writeFile(join(dir, name), bytes);
  }
  let last;
  const result = await audit([project], { onProgress(event) { last = event; } });
  // The samples distinguish three files. A change between windows
  // requires a full hash alongside the two genuine copies.
  assert.equal(last.contentBytesRead, String(6 + 6 * 20480 + 3 * data.length));
  assert.equal(result.sameVolumeDuplicateBytes, String(3 + data.length));
});

test('slow callbacks do not overlap, totals keep accumulating and stages bypass throttling', async () => {
  let now = 0;
  const release = Promise.withResolvers();
  const events = [];
  const progress = new AuditProgress(async event => {
    events.push(event);
    if (events.length === 2) await release.promise;
  }, undefined, { now: () => now });
  await progress.stage('projects');
  now = 999;
  assert.equal(progress.files(3), undefined);
  now++;
  const waiting = progress.files(2);
  now += 2000;
  assert.equal(progress.files(4), undefined);
  assert.equal(events.length, 2);
  release.resolve();
  await waiting;
  await progress.stage('store');
  assert.equal(progress.files(1), undefined);
  assert.equal(progress.read(500), undefined);
  now += 1001;
  await progress.read(700);
  await progress.stage('complete');
  assert.deepEqual(events.map(e => e.phase), ['projects', 'projects', 'store', 'store', 'complete']);
  assert.equal(events[1].projectFiles, 5);
  assert.deepEqual(events.at(-1), { phase: 'complete', projectFiles: 9, storeFiles: 1, contentBytesRead: '1200' });
});

test('cancellation and listener failures stop scans and keep redacted errors private', async t => {
  const { project } = await setup(t);
  await assert.rejects(audit([project], { onProgress: true, redact: true }), /onProgress/);
  const failure = new Error('private reason');
  for (const redact of [false, true]) {
    const controller = new AbortController();
    const events = [];
    await assert.rejects(audit([project], {
      signal: controller.signal, redact, onProgress({ phase }) {
        events.push(phase);
        if (phase === 'comparing') controller.abort(failure);
      },
    }), error => redact ? error.name === 'AbortError' && !error.message.includes('private') : error === failure);
    assert(!events.includes('complete'));
    await assert.rejects(audit([project], {
      redact, async onProgress() { await setImmediate(); throw failure; },
    }), error => redact ? !error.message.includes('private') : error === failure);
  }
  assert.equal((await audit([project])).sameVolumeDuplicateBytes, '3');
});

test('a replaced project or redirected store root cannot produce a report after progress delivery', async t => {
  for (const phase of ['projects', 'store', 'verifying']) {
    const { project, store } = await setup(t);
    const events = [];
    const original = phase === 'store' ? store : join(project, 'node_modules');
    const moved = original + '-preserved';
    await assert.rejects(audit([project], {
      redact: true, includeStore: store, compareStore: true, async onProgress(event) {
        events.push(event.phase);
        if (event.phase !== phase) return;
        await rename(original, moved);
        if (phase === 'store') {
          await symlink(moved, original, process.platform === 'win32' ? 'junction' : 'dir');
        } else {
          await mkdir(original);
        }
      },
    }), error => error.message.includes('Audit failed') && !error.message.includes('private'));
    assert.equal(events.at(-1), phase);
  }
});

test('CLI progress goes to stderr and preserves JSON, HTML and over-budget status', async t => {
  const { project } = await setup(t);
  const run = (...args) => spawnSync(process.execPath, [cli, 'audit', ...args, project], {
    encoding: 'utf8', timeout: 20000, windowsHide: true,
  });
  for (const format of ['--json', '--html']) {
    const args = [format, '--redact', '--max-duplicate-bytes', '0'];
    const quiet = run(...args);
    const loud = run(...args, '--progress');
    assert.equal(loud.status, 2, loud.stderr);
    assert.equal(loud.stdout, quiet.stdout);
    assert.match(loud.stderr, /\[complete\].*project files 3.*bytes read for hashing 6/);
    assert.match(loud.stderr, /budget exceeded/);
    assert.doesNotMatch(loud.stderr, /private|n27-notify|internal/);
    assert.doesNotMatch(quiet.stderr, /bytes read/);
  }
  assert.equal(run('--progress', '--progress').status, 1);
});
