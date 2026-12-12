import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import { Candidates } from '../../src/audit/candidates.mjs';
import { concurrency, runQueue } from '../../src/audit/queue.mjs';

test('only equal size snapshots on the same device enter the hash queue', () => {
  const index = new Candidates();
  const size = 9007199254740992n;
  const a = { dev: size, size }, b = { dev: size + 1n, size };
  const c = { dev: size, size: size + 1n };
  const d = { ...a }, e = { ...a }, f = { ...c };
  for (const file of [a, b, c, d, e, f]) index.add(file);
  // An alias may still change the representative until traversal completes.
  a.path = 'earlier-alias';
  const groups = index.takeGroups();
  assert.deepEqual(groups, [[a, d, e], [c, f]]);
  assert.equal(groups[0][0], a);
  assert.deepEqual(index.takeGroups(), []);
  index.add({ ...b });
  assert.deepEqual(index.takeGroups(), []);
});

test('newly discovered directories fill idle slots while the parent is still open', async () => {
  const releaseParent = Promise.withResolvers();
  let active = 0, peak = 0;
  const visited = [];
  await runQueue(['parent'], async (item, _, enqueue) => {
    peak = Math.max(peak, ++active);
    if (item === 'parent') {
      for (let i = 0; i < 50; i++) enqueue(i);
      await releaseParent.promise;
      assert.equal(visited.length, 50);
    } else {
      await setImmediate();
      visited.push(item);
      if (visited.length === 50) releaseParent.resolve();
    }
    active--;
  });
  assert.equal(peak, 4);
  assert.deepEqual(visited.sort((a, b) => a - b), Array.from({ length: 50 }, (_, i) => i));
  assert.equal(active, 0);
});

test('first failure cancels peers, skips queued work and waits for all cleanup', async () => {
  const failure = new Error('snapshot changed');
  const started = [], closed = [];
  const inputs = Array.from({ length: concurrency * 2 }, (_, i) => i);
  const result = runQueue(inputs, async (item, stop, enqueue) => {
    started.push(item);
    try {
      if (item === 2) throw failure;
      await new Promise(resolve => stop.addEventListener('abort', resolve, { once: true }));
      enqueue('late');
      stop.throwIfAborted();
    } finally {
      // Simulate asynchronous directory or file handle cleanup.
      if (item !== 2) await setImmediate();
      closed.push(item);
    }
  });
  await assert.rejects(result, error => error === failure);
  assert.deepEqual(started, [0, 1, 2, 3]);
  assert.deepEqual(closed.sort(), started);
});

test('the caller can cancel a busy queue and no internal failure aborts its signal', async () => {
  const parent = new AbortController();
  const reason = new Error('stop scanning');
  const tasks = [0, 1, 2, 3, 4, 5];
  let visits = 0, closed = 0;
  await runQueue([], () => assert.fail('empty queue'), parent.signal);
  await assert.rejects(runQueue(tasks, () => { throw reason; }, parent.signal), e => e === reason);
  assert.equal(parent.signal.aborted, false);
  const result = runQueue(tasks, async (item, stop) => {
    visits++;
    await setImmediate();
    if (item === 0) parent.abort(reason);
    try { stop.throwIfAborted(); }
    finally { closed++; }
  }, parent.signal);
  await assert.rejects(result, e => e === reason);
  assert.equal(visits, concurrency);
  assert.equal(closed, visits);
  await assert.rejects(runQueue(tasks, () => assert.fail('aborted'), parent.signal), e => e === reason);
});
