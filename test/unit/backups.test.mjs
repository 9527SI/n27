import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync,
  symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { migrateNpm, migrationPlan } from '../../src/migration/npm.mjs';
import { inspectBackups } from '../../src/migration/backups.mjs';

const cli = fileURLToPath(new URL('../../bin/n27.mjs', import.meta.url));
const kind = process.platform === 'win32' ? 'junction' : 'dir';

function fixture(t) {
  const tmp = realpathSync(tmpdir());
  const temp = mkdtempSync(join(tmp, 'n27-backup-test-'));
  t.after(() => {
    assert.match(relative(tmp, realpathSync(temp)), /^n27-backup-test-[a-z0-9]+$/i);
    rmSync(temp, { recursive: true, force: true, maxRetries: 4 });
  });
  const root = join(temp, 'private-project');
  mkdirSync(root);
  const run = (...args) => spawnSync(process.execPath, [cli, 'backups', '--redact', ...args], {
    cwd: root, encoding: 'utf8', env: { ...process.env, N27_STORE_DIR: 'invalid' },
  });
  const files = () => readdirSync(root, { recursive: true }).sort();
  const migrate = (lockfile = 'package-lock.json', fail = false) => {
    writeFileSync(join(root, 'package.json'), '{"name":"private-project","version":"1.0.0"}');
    writeFileSync(join(root, lockfile), JSON.stringify({ privateData: 'SECRET'.repeat(30000) }));
    const modules = join(root, 'node_modules');
    mkdirSync(modules);
    writeFileSync(join(modules, 'item'), '1234567');
    linkSync(join(modules, 'item'), join(modules, 'link'));
    return migrateNpm(migrationPlan(root), '10.34.10', ([cmd]) => {
      if (cmd === 'import') writeFileSync(join(root, 'pnpm-lock.yaml'), 'lockfileVersion: 9.0');
      else {
        mkdirSync(modules);
        writeFileSync(join(modules, 'new'), 'new file');
        if (fail) return 1;
      }
      return 0;
    });
  };
  return { temp, root, files, run, migrate };
}

test('saved records retain both npm lock names and measure original dependencies without writing', async t => {
  for (const lockfile of ['npm-shrinkwrap.json', 'package-lock.json']) {
    const { migrate, run, files, root } = fixture(t);
    const backup = migrate(lockfile);
    const record = readFileSync(join(backup, 'recovery.json'), 'utf8');
    assert.equal(JSON.parse(record).lockfile, lockfile);
    assert.doesNotMatch(record, /SECRET|private|n27-backup-test/);
    const before = files();
    const run1 = run('--json', '--measure');
    assert.equal(run1.status, 0, run1.stderr);
    assert.doesNotMatch(run1.stdout + run1.stderr, /private|SECRET|n27-backup-test|\.n27-migration-|[0-9a-f]{64}/);
    const report = JSON.parse(run1.stdout);
    assert.deepEqual(report, {
      markerPresent: false, needsAttention: false,
      backups: [{
        name: 'backup-1', integrity: 'verified', lockfile, originalModules: true, partialModules: false,
        size: { files: 2, logicalBytes: '14' },
      }],
      originals: { logicalBytes: '14', uniqueFileBytes: '7', hardlinkReuseBytes: '7' },
    });
    assert.equal((await inspectBackups(root)).originals, undefined);
    assert.match(run('--measure').stdout, /14 B logical, 7 B by unique file ID/);
    assert.deepEqual(files(), before);
  }
});

test('a changed saved manifest or lockfile cannot be reported as verified', t => {
  for (const name of ['package.json', 'npm-lock.original']) {
    const { migrate, run } = fixture(t);
    const backup = migrate();
    const file = join(backup, name);
    const bytes = readFileSync(file);
    bytes[bytes.length - 2] ^= 1;
    writeFileSync(file, bytes);
    const result = run('--json');
    assert.equal(result.status, 1);
    const report = JSON.parse(result.stdout);
    assert.equal(report.needsAttention, true);
    assert.equal(report.backups[0].integrity, 'changed');
    assert.equal(report.backups[0].lockfile, null);
    assert.deepEqual(readFileSync(file), bytes);
  }
});

test('incomplete, linked or malformed backups never yield a misleading size total', t => {
  const { temp, root, run, migrate } = fixture(t);
  const backup = migrate();
  const other = join(temp, 'private-other');
  mkdirSync(other);
  writeFileSync(join(other, 'private-file'), 'SECRET');
  symlinkSync(other, join(root, '.n27-migration-private-entry'), kind);
  const linked = join(root, '.n27-migration-private-dir');
  mkdirSync(linked);
  symlinkSync(other, join(linked, 'node_modules'), kind);
  const hard = join(root, '.n27-migration-private-hard');
  mkdirSync(hard);
  linkSync(join(other, 'private-file'), join(hard, 'package.json'));
  for (const invalid of ['{', 'x'.repeat(4097), JSON.stringify({ version: 1, lockfile: '../private-other' })]) {
    writeFileSync(join(backup, 'recovery.json'), invalid);
    const result = run('--measure', '--json');
    assert.equal(result.status, 1);
    const report = JSON.parse(result.stdout);
    assert.equal(report.backups.length, 4);
    assert(report.backups.every(b => b.integrity === 'unavailable'));
    assert.equal(report.originals, null);
    assert.doesNotMatch(result.stdout + result.stderr, /private|SECRET|n27-backup-test/);
    assert.equal(readFileSync(join(other, 'private-file'), 'utf8'), 'SECRET');
  }
});

test('legacy records remain unverified and interrupted operations retain their markers', t => {
  const { root, run } = fixture(t);
  const legacy = join(root, '.n27-migration-legacy');
  mkdirSync(legacy);
  for (const name of ['package.json', 'npm-lock.original']) writeFileSync(join(legacy, name), '{}');
  const original = run('--json');
  assert.equal(original.status, 0);
  assert.equal(JSON.parse(original.stdout).backups[0].integrity, 'unverified');
  const marker = join(root, '.n27-migration.lock');
  writeFileSync(marker, 'preserve');
  const result = run('--json', '--measure');
  assert.equal(result.status, 1);
  assert.equal(JSON.parse(result.stdout).markerPresent, true);
  assert.equal(readFileSync(marker, 'utf8'), 'preserve');
});

test('failed installs remain separate from retained original dependency sizes', t => {
  const { root, migrate, run } = fixture(t);
  assert.throws(() => migrate('package-lock.json', true), /Original project restored/);
  const report = JSON.parse(run('--json', '--measure').stdout);
  assert.equal(report.backups[0].integrity, 'verified');
  assert.equal(report.backups[0].originalModules, false);
  assert.equal(report.backups[0].partialModules, true);
  assert.equal(report.originals.logicalBytes, '0');
  assert(existsSync(join(root, 'node_modules', 'item')));
});

test('empty selections and invalid backup requests have distinct outcomes', t => {
  const { run } = fixture(t);
  const empty = run('--measure', '--json');
  assert.equal(empty.status, 0);
  assert.deepEqual(JSON.parse(empty.stdout).backups, []);
  for (const args of [['--delete'], ['--', 'one', 'two'], ['private-missing'], ['--', '--private-path']]) {
    const result = run(...args);
    assert.equal(result.status, 1);
    assert.doesNotMatch(result.stdout + result.stderr, /private|n27-backup-test/);
  }
});

function legacyTree(root, id) {
  const dir = join(root, '.n27-migration-' + id);
  mkdirSync(dir);
  for (const name of ['package.json', 'npm-lock.original']) writeFileSync(join(dir, name), '{}');
  const modules = join(dir, 'node_modules');
  mkdirSync(modules);
  return modules;
}

test('compare partitions IDs across active, repeated and legacy originals without counting partial installs', async t => {
  const { temp, root, migrate, files, run } = fixture(t);
  const backup = migrate();
  const active = join(root, 'node_modules');
  const old = join(backup, 'node_modules');
  const older = legacyTree(root, 'private-older');
  const partial = join(backup, 'failed-node_modules');
  mkdirSync(partial);
  writeFileSync(join(partial, 'failed'), 'x'.repeat(4096));
  // 7 B in all three trees, 5 B in both backups, 8 B in the active tree
  // and a separate 8 B copy in the legacy backup, despite equal contents.
  linkSync(join(old, 'item'), join(older, 'common'));
  linkSync(join(old, 'item'), join(active, 'common'));
  linkSync(join(old, 'item'), join(active, 'alias'));
  writeFileSync(join(old, 'saved'), '12345');
  linkSync(join(old, 'saved'), join(older, 'saved'));
  linkSync(join(old, 'saved'), join(temp, 'external'));
  writeFileSync(join(older, 'copy'), 'new file');
  linkSync(join(active, 'new'), join(active, 'local-alias'));
  const before = files();
  const measured = await inspectBackups(root, { measure: true, redact: true });
  const result = run('--compare', '--json');
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.needsAttention, false);
  assert.equal(report.comparisonIssue, undefined);
  assert.deepEqual(report.originals, measured.originals);
  assert.deepEqual(report.backups, measured.backups);
  assert.deepEqual(report.originals, { logicalBytes: '39', uniqueFileBytes: '20', hardlinkReuseBytes: '19' });
  assert.deepEqual(report.comparison, {
    active: { files: 4, logicalBytes: '30', uniqueFileBytes: '15', hardlinkReuseBytes: '15' },
    onlyActiveBytes: '8', sharedBytes: '7', onlyBackupBytes: '13', combinedUniqueFileBytes: '28',
  });
  assert.equal(measured.comparison, undefined);
  const text = run('--measure', '--compare').stdout;
  assert.match(text, /Active only 8 B \+ shared 7 B \+ backups only 13 B = 28 B combined/);
  assert.match(text, /cannot predict free space/);
  assert.doesNotMatch(text + result.stdout + result.stderr, /private-|SECRET|n27-backup-test|\.n27-migration-|[0-9a-f]{64}/);
  assert.deepEqual(files(), before);
});

test('compare distinguishes an absent original from missing, linked or empty active dependencies', async t => {
  const { root, temp, run } = fixture(t);
  const noBackup = run('--compare', '--json');
  assert.equal(noBackup.status, 0);
  assert.equal(JSON.parse(noBackup.stdout).comparisonIssue, 'no-originals');
  const old = legacyTree(root, 'private');
  const expected = async issue => {
    const report = await inspectBackups(root, { compare: true });
    assert.equal(report.needsAttention, true);
    assert.equal(report.comparisonIssue, issue);
    assert.equal(report.comparison, null);
    assert.equal(report.originals, null);
    assert.equal(report.backups[0].size, undefined);
  };
  await expected('active-missing');
  const active = join(root, 'node_modules');
  mkdirSync(active);
  const empty = await inspectBackups(root, { compare: true });
  assert.equal(empty.comparison.combinedUniqueFileBytes, '0');
  assert.equal(empty.needsAttention, false);
  writeFileSync(join(old, 'old'), 'abc');
  const external = join(temp, 'private-link-target');
  renameSync(active, external);
  writeFileSync(join(external, 'private-file'), 'SECRET');
  symlinkSync(external, active, kind);
  await expected('active-unavailable');
  const blocked = run('--compare');
  assert.equal(blocked.status, 1);
  assert.match(blocked.stdout, /active-unavailable/);
  assert.doesNotMatch(blocked.stdout + blocked.stderr, /private-|SECRET|n27-backup-test/);
  assert.equal(readFileSync(join(external, 'private-file'), 'utf8'), 'SECRET');
});

test('compare withholds measurements when the record is malformed, edited or the selection changes', async t => {
  for (const issue of ['operation-marker', 'backup-changed', 'backup-unavailable', 'selection-changed']) {
    const { root, migrate } = fixture(t);
    const backup = migrate();
    if (issue === 'backup-changed') writeFileSync(join(backup, 'npm-lock.original'), '{}');
    if (issue === 'backup-unavailable') {
      const record = join(backup, 'recovery.json');
      const json = JSON.stringify({ ...JSON.parse(readFileSync(record, 'utf8')), note: 'Z' });
      const bytes = Buffer.from(json);
      bytes[bytes.lastIndexOf(90)] = 0xff;
      writeFileSync(record, bytes);
    }
    const pending = inspectBackups(root, { compare: true, measure: true, redact: true });
    // The initial selection has been read, but digest() is awaiting its first open.
    if (issue === 'operation-marker') writeFileSync(join(root, '.n27-migration.lock'), 'preserve');
    if (issue === 'selection-changed') legacyTree(root, 'added');
    const result = await pending;
    assert.equal(result.needsAttention, true);
    assert.equal(result.comparisonIssue, issue);
    assert.equal(result.comparison, null);
    assert.equal(result.originals, null);
    assert.equal(result.backups[0].size, undefined);
    if (issue === 'operation-marker') {
      assert.equal(readFileSync(join(root, '.n27-migration.lock'), 'utf8'), 'preserve');
      assert.equal((await inspectBackups(root, { compare: true })).comparisonIssue, 'operation-marker');
    }
  }
});
