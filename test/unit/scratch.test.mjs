import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, renameSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { createScratch } from '../../src/scratch.mjs';

const type = process.platform === 'win32' ? 'junction' : 'dir';

test('temporary cleanup only accepts generated names and has no caller-selected target', () => {
  for (const prefix of [undefined, null, '.', '..', 'n27-x/../y-', 'n27-x\\y-', 'n27-:', ['x']]) {
    assert.throws(() => createScratch(prefix), TypeError);
  }
  const scratch = createScratch('n27-scratch-test-');
  assert(Object.isFrozen(scratch));
  scratch.verify();
  scratch.cleanup();
  assert(!existsSync(scratch.path));
  scratch.cleanup();
  assert.throws(scratch.verify, /identity changed/);
});

test('temporary cleanup refuses both directory replacement and a junction to another project', () => {
  const first = createScratch('n27-scratch-original-');
  const other = createScratch('n27-scratch-other-');
  try {
    const marker = join(other.path, 'sentinel');
    const moved = join(other.path, 'parked');
    const alt = join(other.path, 'replacement');
    writeFileSync(marker, 'preserve', { flag: 'wx' });
    renameSync(first.path, moved);
    try {
      mkdirSync(first.path);
      writeFileSync(join(first.path, 'new'), 'keep', { flag: 'wx' });
      assert.throws(first.cleanup, /identity changed/);
      assert.equal(readFileSync(join(first.path, 'new'), 'utf8'), 'keep');
      renameSync(first.path, alt);
      symlinkSync(other.path, first.path, type);
      assert.throws(first.cleanup, /identity changed/);
      assert.equal(readFileSync(marker, 'utf8'), 'preserve');
      unlinkSync(first.path);
    } finally {
      if (!existsSync(first.path)) renameSync(moved, first.path);
    }
    symlinkSync(other.path, join(first.path, 'link'), type);
    first.cleanup();
    assert.equal(readFileSync(marker, 'utf8'), 'preserve');
  } finally {
    first.cleanup();
    other.cleanup();
  }
});
