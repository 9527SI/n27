import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, linkSync, mkdirSync, readFileSync, readdirSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { installSkill, skillStatus } from '../../src/cli/skill.mjs';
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
