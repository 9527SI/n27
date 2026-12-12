import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { installSkill } from '../../src/cli/skill.mjs';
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
    assert.throws(() => installSkill(apply, home), error =>
      !error.message.includes(home) && /physical home|existing skill/.test(error.message));
    assert.deepEqual(readdirSync(outside), []);
  }
});
