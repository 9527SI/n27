import test from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync,
  rmSync, symlinkSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { join, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { copyTree, sameTree } from '../../packaging/copy-tree.mjs';
import { parseCommand, renderCommand } from '../../packaging/windows-command.mjs';

test('Windows setup accepts only its own complete unedited entry point', () => {
  const id = '0.1.0-alpha.4-A3x0b4';
  const command = renderCommand(id);
  assert.equal(parseCommand(command), id);
  assert.throws(() => parseCommand(command + '// changed'), /edited/);
  assert.throws(() => parseCommand(command.replace('import', '//')), /edited/);
  assert.throws(() => renderCommand('../escape'), /Invalid/);
  assert.throws(() => renderCommand("name' + code"), /Invalid/);
});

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

test('bundle reuse compares every byte and requires a complete independent tree', t => {
  const temp = realpathSync(tmpdir());
  const base = mkdtempSync(join(temp, 'n27-compare-'));
  t.after(() => {
    assert.match(relative(temp, realpathSync(base)), /^n27-compare-[a-z0-9]+$/i);
    rmSync(base, { recursive: true, force: true, maxRetries: 3 });
  });
  const source = join(base, 'source'), target = join(base, 'target');
  const file = join(source, 'engine.js'), copy = join(target, 'engine.js');
  const data = Buffer.alloc(256 * 1024 + 1, 0x27);
  mkdirSync(source);
  mkdirSync(join(source, 'empty'));
  writeFileSync(file, data);
  assert.equal(sameTree(source, target), false);
  copyTree(source, target);
  assert(sameTree(source, target));
  data[data.length - 1] = 0;
  writeFileSync(copy, data);
  assert.equal(sameTree(source, target), false);
  unlinkSync(copy);
  linkSync(file, copy);
  assert.equal(sameTree(source, target), false);
  unlinkSync(copy);
  copyTree(file, copy);
  writeFileSync(join(target, 'extra'), 'extra');
  assert.equal(sameTree(source, target), false);
  const alias = join(base, 'alias');
  symlinkSync(source, alias, process.platform === 'win32' ? 'junction' : 'dir');
  assert.equal(sameTree(source, alias), false);
});
