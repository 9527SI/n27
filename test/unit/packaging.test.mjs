import test from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync,
  rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { join, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { copyTree } from '../../packaging/copy-tree.mjs';

test('bundle copy preserves Unicode paths, rejects junctions and never overwrites files', t => {
  const temp = realpathSync(tmpdir());
  const base = mkdtempSync(join(temp, 'n27-copy-'));
  t.after(() => {
    assert.match(relative(temp, realpathSync(base)), /^n27-copy-[a-z0-9]+$/i);
    rmSync(base, { recursive: true, force: true, maxRetries: 3 });
  });
  const source = join(base, '源码');
  const target = join(base, 'Portable 示例');
  mkdirSync(source);
  const input = join(source, '入口.mjs');
  const output = join(target, '入口.mjs');
  writeFileSync(input, 'original');
  copyTree(source, target);
  assert.equal(readFileSync(output, 'utf8'), 'original');
  assert.deepEqual(readdirSync(base).sort(), ['Portable 示例', '源码']);
  writeFileSync(input, 'changed');
  assert.throws(() => copyTree(input, output), { code: 'EEXIST' });
  assert.equal(readFileSync(output, 'utf8'), 'original');
  const alias = join(base, 'link');
  symlinkSync(source, alias, process.platform === 'win32' ? 'junction' : 'dir');
  assert.throws(() => copyTree(alias, join(base, 'other')), /linked or unsupported/);
  assert(!existsSync(join(base, 'other')));
});
