import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';

// Use a fresh home and verify the child sees exactly that home before
// invoking any setup code. Never touch the caller's skill directories.
export function checkSkill(scratch, cli, version) {
  const home = mkdtempSync(join(scratch, 'skills 示例 # '));
  const env = { ...process.env, HOME: home, USERPROFILE: home };
  const run = (...args) => {
    const result = spawnSync(process.execPath, args, {
      env, cwd: scratch, windowsHide: true, encoding: 'utf8', timeout: 20000,
    });
    if (result.error) throw result.error;
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  assert.equal(run('-p', 'require("node:os").homedir()'), home);
  const alpha = /^0\.1\.0-alpha\.(\d+)$/.exec(version);
  const supportsStatus = !alpha || Number(alpha[1]) >= 15;
  const install = [cli, 'skill', 'install'];
  assert.match(run(...install), /Preview only/);
  assert.deepEqual(readdirSync(home), []);
  const dest = join(home, '.agents', 'skills', 'n27');
  const apply = [...install, '--apply'];
  assert.match(run(...apply), /Installed/);
  assert.match(run(...apply), /already installed/);
  if (supportsStatus) {
    // No writes or subprocesses allowed during inspection.
    const permission = process.allowedNodeEnvironmentFlags.has('--permission') ? '--permission' : '--experimental-permission';
    const status = JSON.parse(run(permission, '--allow-fs-read=*', cli, 'skill', 'status', '--json'));
    assert.deepEqual(status, { agent: 'codex', status: 'ready' });
  }
  if (!alpha || Number(alpha[1]) >= 16) {
    const instructions = readFileSync(join(dest, 'SKILL.md'), 'utf8');
    for (const flag of ['--summary', '--top-packages', '--report-reuse', '--report-size']) {
      assert(instructions.includes(flag), 'Missing agent guidance for ' + flag);
    }
    if (!alpha || Number(alpha[1]) >= 17) {
      for (const flag of ['--lookup-store', '--top-store-copies', '--html']) {
        assert(instructions.includes(flag), 'Missing agent guidance for ' + flag);
      }
    }
    if (!alpha || Number(alpha[1]) >= 18) {
      assert(instructions.includes('--exclude archive --exclude team/drafts'));
    }
    assert.match(run(cli, 'skill', 'update'), /already current/);
    assert.deepEqual(readdirSync(join(home, '.agents')), ['skills']);
  }
  assert.equal(existsSync(join(home, '.claude')), false);
  assert.match(readFileSync(join(dest, 'SKILL.md'), 'utf8'), /^---\r?\nname: n27\r?\n/);
  assert.match(readFileSync(join(dest, 'agents', 'openai.yaml'), 'utf8'), /\$n27/);
  const launcher = join(dest, 'scripts', 'n27.mjs');
  assert.equal(run(launcher, '--version'), version);
  const empty = JSON.parse(run(launcher, 'scan', home, '--json'));
  assert.equal(empty.directories, 1);
  assert.equal(empty.projects.length, 0);
  if (!alpha || Number(alpha[1]) >= 17) {
    const html = run(launcher, 'scan', home, '--measure', '--summary', '--html');
    assert.match(html, /^<!doctype html>[^]+<\/html>$/);
    assert.doesNotMatch(html, /skills 示例|n27\.mjs|<script|file:|project-\d|undefined/);
  }
  if (!alpha || Number(alpha[1]) >= 18) {
    assert.match(run(launcher, 'help', 'scan'), /--exclude FOLDER/);
    const privateFolder = basename(mkdtempSync(join(home, 'private-')));
    const output = run(launcher, 'scan', home, '--exclude', privateFolder, '--summary', '--json');
    assert.equal(JSON.parse(output).directories, 1);
    assert(!output.includes(privateFolder));
  }
  assert.equal(readdirSync(dest, { recursive: true }).length, 5);
  console.log('Skill preview, isolated installation, repeat setup and read-only launch passed.');
}
