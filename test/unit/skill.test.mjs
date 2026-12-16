import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs, { existsSync, linkSync, mkdirSync, readFileSync, readdirSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { installSkill, skillStatus, updateSkill } from '../../src/cli/skill.mjs';
import { createScratch } from '../../src/scratch.mjs';

const kind = process.platform === 'win32' ? 'junction' : 'dir';
const apply = ['install', '--apply'];
function fixture(t) {
  const { path: base, cleanup } = createScratch('n27-skill-test-');
  t.after(cleanup);
  const home = join(base, 'private home');
  const outside = join(base, 'outside');
  mkdirSync(home);
  mkdirSync(outside);
  return { home, outside, target: join(home, '.agents', 'skills', 'n27') };
}

test('the skill installer requires explicit apply and accepts only its two home destinations', t => {
  const { home } = fixture(t);
  assert.match(installSkill(['install'], home), /Preview only.*\.agents/);
  assert.match(installSkill(['install', '--agent', 'claude'], home), /Preview only.*\.claude/);
  for (const args of [[], ['uninstall'], [...apply, '--agent', '../x'], [...apply, '--dir', home],
    [...apply, '--apply'], [...apply, '--force'], [...apply, '--agent', 'codex', '--agent', 'claude']]) {
    assert.throws(() => installSkill(args, home), /Usage/);
  }
  assert.deepEqual(readdirSync(home), []);
  for (const [agent, parent] of [['codex', '.agents'], ['claude', '.claude']]) {
    const args = [...apply, '--agent', agent];
    const installed = installSkill(args, home);
    assert.match(installed, /Installed/);
    assert.doesNotMatch(installed, /private home|n27-skill-test/);
    const target = join(home, parent, 'skills', 'n27');
    assert.deepEqual(readdirSync(target).sort(), ['SKILL.md', 'agents', 'scripts']);
    assert.match(installSkill(args, home), /already installed/);
  }
});

test('setup preserves edited, incomplete and unrelated skill files', t => {
  const { home, target } = fixture(t);
  const other = join(home, '.agents', 'skills', 'other');
  mkdirSync(other, { recursive: true });
  writeFileSync(join(other, 'SKILL.md'), 'keep');
  installSkill(apply, home);
  const manifest = join(target, 'SKILL.md');
  const original = readFileSync(manifest, 'utf8');
  writeFileSync(manifest, 'x' + original.slice(1));
  const before = readdirSync(target, { recursive: true });
  for (const args of [['install'], apply]) {
    assert.throws(() => installSkill(args, home), /existing skill.*Nothing was overwritten/);
    assert.equal(readFileSync(manifest, 'utf8'), 'x' + original.slice(1));
    assert.deepEqual(readdirSync(target, { recursive: true }), before);
  }
  assert.equal(readFileSync(join(other, 'SKILL.md'), 'utf8'), 'keep');
  const incomplete = join(home, '.claude', 'skills', 'n27');
  mkdirSync(incomplete, { recursive: true });
  assert.throws(() => installSkill([...apply, '--agent', 'claude'], home), /existing skill/);
  assert.deepEqual(readdirSync(incomplete), []);
});

test('setup rejects redirected skill directories without writing through them', t => {
  for (const parts of [['.agents'], ['.agents', 'skills'], ['.agents', 'skills', 'n27'],
    ['.agents', 'skills', 'n27', 'scripts']]) {
    const { home, outside } = fixture(t);
    mkdirSync(join(home, ...parts.slice(0, -1)), { recursive: true });
    symlinkSync(outside, join(home, ...parts), kind);
    assert.deepEqual(skillStatus(['status'], home), { agent: 'codex', status: 'blocked' });
    assert.throws(() => installSkill(apply, home), error =>
      !error.message.includes(home) && /physical home|existing skill/.test(error.message));
    assert.deepEqual(readdirSync(outside), []);
  }
});

test('skill status checks both agents without creating directories or changing any files', t => {
  const { home, target } = fixture(t);
  const status = (...args) => skillStatus(['status', ...args], home);
  assert.deepEqual(status(), { agent: 'codex', status: 'missing' });
  assert.deepEqual(status('--agent', 'claude', '--json'), { agent: 'claude', status: 'missing' });
  for (const args of [['--apply'], ['--json', '--json'], ['--agent', 'other'], ['--agent', 'claude', '--agent', 'codex'], ['--dir', target]]) {
    assert.throws(() => status(...args), /Usage/);
  }
  assert.throws(() => installSkill(['install', '--json'], home), /Usage/);
  assert.deepEqual(readdirSync(home), []);
  installSkill(apply, home);
  const snapshot = () => readdirSync(target, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => {
      const path = join(entry.parentPath, entry.name);
      return [entry.name, statSync(path, { bigint: true }).ctimeNs, readFileSync(path)];
    });
  const before = snapshot();
  assert.deepEqual(status('--json'), { agent: 'codex', status: 'ready' });
  assert.equal(status('--agent', 'claude').status, 'missing');
  installSkill([...apply, '--agent', 'claude'], home);
  assert.deepEqual(status('--agent', 'claude'), { agent: 'claude', status: 'ready' });
  assert.deepEqual(snapshot(), before);
});

test('skill status identifies components without executing or printing a changed launcher', t => {
  const { home, target } = fixture(t);
  const cli = fileURLToPath(new URL('../../bin/n27.mjs', import.meta.url));
  const run = (code, ...args) => {
    const result = spawnSync(process.execPath, [cli, 'skill', 'status', ...args], {
      cwd: home, env: { ...process.env, HOME: home, USERPROFILE: home }, windowsHide: true,
      encoding: 'utf8', timeout: 10000,
    });
    if (result.error) throw result.error;
    assert.equal(result.status, code, result.stderr);
    assert.doesNotMatch(result.stdout + result.stderr, /secret|n27-skill-test|file:|private home|[\\/]/);
    return result.stdout;
  };
  assert.match(run(2), /missing.*\n.*skill install/);
  assert.match(run(1, '--apply'), /^$/);
  installSkill(apply, home);
  assert.match(run(0), /ready/);
  const launcher = join(target, 'scripts', 'n27.mjs');
  const contents = 'import { writeFileSync } from "node:fs"; writeFileSync("secret-marker", "unexpected");';
  writeFileSync(launcher, contents);
  const status = () => JSON.parse(run(2, '--json'));
  assert.deepEqual(status(), { agent: 'codex', status: 'different', issues: ['launcher'] });
  assert.match(run(2), /different \(launcher\)/);
  writeFileSync(join(target, 'agents', 'openai.yaml'), 'secret');
  writeFileSync(join(target, 'SKILL.md'), 'secret');
  writeFileSync(join(target, 'scripts', 'secret'), 'extra');
  assert.deepEqual(status().issues, ['launcher', 'metadata', 'instructions', 'layout']);
  assert(!existsSync(join(home, 'secret-marker')));
  assert.equal(readFileSync(launcher, 'utf8'), contents);
  assert.throws(() => installSkill(apply, home), /Nothing was overwritten/);
});

test('skill status distinguishes incomplete layouts from redirected files and directories', t => {
  const { home, target, outside } = fixture(t);
  const status = () => skillStatus(['status'], home);
  mkdirSync(target, { recursive: true });
  assert.deepEqual(status(), { agent: 'codex', status: 'different', issues: ['layout'] });
  mkdirSync(join(target, 'scripts'));
  mkdirSync(join(target, 'agents'));
  assert.deepEqual(status().issues, ['launcher', 'metadata', 'instructions', 'layout']);
  writeFileSync(join(outside, 'original'), 'unchanged');
  linkSync(join(outside, 'original'), join(target, 'SKILL.md'));
  assert.deepEqual(status(), { agent: 'codex', status: 'blocked' });
  assert.equal(readFileSync(join(outside, 'original'), 'utf8'), 'unchanged');
});

const legacy = readFileSync(new URL('../fixtures/skill-alpha13.md', import.meta.url), 'utf8').replaceAll('\r\n', '\n');

test('only an explicit update moves a recognized original out of skill discovery', t => {
  const prior = readFileSync(new URL('../fixtures/skill-alpha16.md', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const earlier = readFileSync(new URL('../fixtures/skill-alpha17.md', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const last = readFileSync(new URL('../fixtures/skill-alpha18.md', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const alpha19 = readFileSync(new URL('../fixtures/skill-alpha19.md', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  for (const [agent, scope, text] of [
    ['codex', '.agents', legacy], ['claude', '.claude', legacy.replaceAll('\n', '\r\n')],
    ['claude', '.claude', prior], ['codex', '.agents', prior.replaceAll('\n', '\r\n')],
    ['codex', '.agents', earlier], ['claude', '.claude', earlier.replaceAll('\n', '\r\n')],
    ['codex', '.agents', last], ['claude', '.claude', last.replaceAll('\n', '\r\n')],
    ['codex', '.agents', alpha19], ['claude', '.claude', alpha19.replaceAll('\n', '\r\n')],
  ]) {
    const { home } = fixture(t);
    const args = ['--agent', agent];
    const parent = join(home, scope);
    const target = join(parent, 'skills', 'n27');
    const file = join(target, 'SKILL.md');
    const status = () => skillStatus(['status', ...args], home);
    const update = (...extra) => updateSkill(['update', ...args, ...extra], home);
    installSkill([...apply, ...args], home);
    const expected = readFileSync(file);
    const scripts = () => ['agents/openai.yaml', 'scripts/n27.mjs'].map(name => {
      const path = join(target, name);
      return [readFileSync(path), statSync(path, { bigint: true }).ctimeNs];
    });
    const before = scripts();
    // Same byte length and version heading do not establish identity.
    const changed = text.replace('N27', 'N28');
    assert.notEqual(changed, text);
    writeFileSync(file, changed);
    assert.equal(status().updateAvailable, undefined);
    assert.throws(() => update('--apply'), /preserve local edits/);
    assert.equal(readFileSync(file, 'utf8'), changed);
    writeFileSync(file, text);
    const { ino, ctimeNs } = statSync(file, { bigint: true });
    assert.deepEqual(status(), { agent, status: 'different', issues: ['instructions'], updateAvailable: true });
    assert.throws(() => installSkill([...apply, ...args], home), /Nothing was overwritten/);
    assert.match(update(), /Preview only.*--apply/);
    assert.deepEqual(readdirSync(parent), ['skills']);
    assert.equal(statSync(file, { bigint: true }).ctimeNs, ctimeNs);
    const result = update('--apply');
    assert.doesNotMatch(result, /private home|n27-skill-test|file:/);
    const [backup, other] = readdirSync(parent).sort();
    assert.match(backup, /^n27-previous-/);
    assert.equal(other, 'skills');
    assert(result.includes('~/' + scope + '/' + backup + '/instructions.md'));
    assert.deepEqual(readdirSync(join(parent, backup)), ['instructions.md']);
    const saved = join(parent, backup, 'instructions.md');
    assert.equal(readFileSync(saved, 'utf8'), text);
    assert.equal(statSync(saved, { bigint: true }).ino, ino);
    assert.deepEqual(readFileSync(file), expected);
    assert.deepEqual(status(), { agent, status: 'ready' });
    assert.match(update('--apply'), /already current/);
    assert.deepEqual(readdirSync(parent).sort(), [backup, 'skills']);
    assert.deepEqual(scripts(), before);
  }
});

test('skill updates preserve edits, linked files and unrecognized layouts', t => {
  const update = ['update', '--apply'];
  for (const change of ['missing', 'incomplete', 'edited', 'edited18', 'launcher', 'metadata', 'extra', 'linked', 'redirected']) {
    const { home, target, outside } = fixture(t);
    const file = join(target, 'SKILL.md');
    if (change === 'incomplete') mkdirSync(target, { recursive: true });
    else if (change === 'redirected') symlinkSync(outside, join(home, '.agents'), kind);
    else if (change !== 'missing') {
      installSkill(apply, home);
      writeFileSync(file, change === 'edited' ? 'X' + legacy.slice(1) : legacy);
      if (change === 'edited18') {
        const text = readFileSync(new URL('../fixtures/skill-alpha18.md', import.meta.url), 'utf8');
        writeFileSync(file, 'X' + text.slice(1));
      }
      if (change === 'linked') linkSync(file, join(outside, 'private'));
      if (change === 'launcher') writeFileSync(join(target, 'scripts', 'n27.mjs'), 'private');
      if (change === 'metadata') writeFileSync(join(target, 'agents', 'openai.yaml'), 'private');
      if (change === 'extra') writeFileSync(join(target, 'scripts', 'private'), 'keep');
    }
    const snapshot = () => readdirSync(home, { recursive: true, withFileTypes: true }).map(entry => [
      entry.parentPath, entry.name, entry.isFile() && readFileSync(join(entry.parentPath, entry.name)),
    ]);
    const before = snapshot();
    assert.equal(skillStatus(['status'], home).updateAvailable, undefined, change);
    for (const args of [['update'], update]) {
      assert.throws(() => updateSkill(args, home), error =>
        !/private|n27-skill-test|file:/.test(error.message) && /No matching original/.test(error.message));
    }
    assert.deepEqual(snapshot(), before, change);
    assert.deepEqual(readdirSync(outside), change === 'linked' ? ['private'] : []);
  }
  const { home } = fixture(t);
  for (const args of [[], apply, [...update, '--apply'], [...update, '--json'], [...update, '--force'], [...update, '--agent', '../x']]) {
    assert.throws(() => updateSkill(args, home), /Usage/);
  }
  assert.deepEqual(readdirSync(home), []);
});

test('skill update keeps the original and never overwrites a competing writer', t => {
  const { home, target } = fixture(t);
  installSkill(apply, home);
  const file = join(target, 'SKILL.md');
  writeFileSync(file, legacy);
  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (from, to) => {
    rename(from, to);
    writeFileSync(from, 'concurrent', { flag: 'wx' });
  });
  syncBuiltinESMExports();
  try {
    assert.throws(() => updateSkill(['update', '--apply'], home), error =>
      !error.message.includes(home) && /incomplete.*n27-previous-.*instructions\.md/.test(error.message));
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
  const parent = join(home, '.agents');
  const backup = readdirSync(parent).find(name => name.startsWith('n27-previous-'));
  assert.equal(readFileSync(join(parent, backup, 'instructions.md'), 'utf8'), legacy);
  assert.equal(readFileSync(file, 'utf8'), 'concurrent');
});
