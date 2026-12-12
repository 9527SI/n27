import assert from 'node:assert/strict';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import { exportAssets } from '../../scripts/export-assets.mjs';
import { releaseFiles } from '../../scripts/release-files.mjs';
import { createScratch } from '../../src/scratch.mjs';

const version = '0.1.0-alpha.16';
const [moduleName, types] = releaseFiles(version);
const directory = process.platform === 'win32' ? 'junction' : 'dir';

function fixture(t) {
  const { path: root, cleanup } = createScratch('n27-export-test-');
  t.after(cleanup);
  const files = [moduleName, types].map(name => {
    const source = join(root, name);
    fs.writeFileSync(source, 'verified ' + name);
    return [name, source];
  });
  return { root, out: join(root, 'dist'), files };
}

test('exports the module and declarations once without disturbing earlier files', t => {
  const { root, out, files } = fixture(t);
  exportAssets(root, version, files);
  for (const [name] of files) {
    assert.equal(fs.readFileSync(join(out, name), 'utf8'), 'verified ' + name);
  }
  assert.throws(() => exportAssets(root, version, files), /already exists/);
  assert.deepEqual(fs.readdirSync(out).sort(), [moduleName, types].sort());
});

test('a conflict on the second asset leaves the first absent', t => {
  const { root, out, files } = fixture(t);
  fs.mkdirSync(out);
  fs.writeFileSync(join(out, types), 'keep');
  assert.throws(() => exportAssets(root, version, files), /already exists/);
  assert.deepEqual(fs.readdirSync(out), [types]);
  assert.equal(fs.readFileSync(join(out, types), 'utf8'), 'keep');
});

test('export refuses linked output directories and unexpected or shared inputs', t => {
  const { root, out, files } = fixture(t);
  const outside = join(root, 'elsewhere');
  fs.mkdirSync(outside);
  fs.symlinkSync(outside, out, directory);
  assert.throws(() => exportAssets(root, version, files), /physical directory/);
  assert.deepEqual(fs.readdirSync(outside), []);
  const bad = [['../file', files[0][1]]];
  assert.throws(() => exportAssets(root, version, bad), /filename/);
  assert.throws(() => exportAssets(root, version, files.concat(files)), /filename/);
  fs.linkSync(files[1][1], join(root, 'alias'));
  assert.throws(() => exportAssets(root, version, files), /unlinked/);
  assert.deepEqual(fs.readdirSync(outside), []);
});

test('a changed output directory between files stops the rest of the export', t => {
  const { root, out, files } = fixture(t);
  const original = join(root, 'original');
  const { writeFileSync } = fs;
  t.mock.method(fs, 'writeFileSync', (path, ...args) => {
    writeFileSync(path, ...args);
    if (path === join(out, moduleName)) {
      fs.renameSync(out, original);
      fs.mkdirSync(out);
    }
  });
  syncBuiltinESMExports();
  try {
    assert.throws(() => exportAssets(root, version, files), /directory changed/);
    assert.deepEqual(fs.readdirSync(out), []);
    assert.deepEqual(fs.readdirSync(original), [moduleName]);
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
});
