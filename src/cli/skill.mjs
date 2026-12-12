import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { info, localDirectory, physicalPath, sameContents, sameEntry } from '../project.mjs';

export const skillUsage = 'n27 skill install [--agent codex|claude] [--apply]';

function parse(args) {
  let agent, apply = false;
  if (args[0] !== 'install') throw new Error('Usage: ' + skillUsage);
  for (let i = 1; i < args.length; i++) {
    if (args[i] === '--agent' && !agent && ['codex', 'claude'].includes(args[i + 1])) agent = args[++i];
    else if (args[i] === '--apply' && !apply) apply = true;
    else throw new Error('Usage: ' + skillUsage);
  }
  return { agent: agent ?? 'codex', apply };
}

function payload() {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const template = join(root, 'skills', 'n27');
  const bin = join(root, 'bin', 'n27.mjs');
  if (!info(bin)?.isFile()) throw new Error('Missing launcher.');
  // This private, machine-specific path is generated only on the user's
  // computer. Do not resolve an executable from the inspected project.
  const url = pathToFileURL(physicalPath(bin)).href;
  const script = 'import ' + JSON.stringify(url) + ';\n';
  return new Map([
    ['scripts/n27.mjs', Buffer.from(script)],
    ['agents/openai.yaml', readFileSync(join(template, 'agents', 'openai.yaml'))],
    // Publish the discovery file last, after both dependencies are in place.
    ['SKILL.md', readFileSync(join(template, 'SKILL.md'))],
  ]);
}

function verifyFiles(path, files) {
  for (const [name, bytes] of files) {
    if (!sameContents(join(path, name), bytes)) throw new Error('Unexpected skill contents.');
  }
  if (readdirSync(path).length !== 3 ||
      ['scripts', 'agents'].some(name => readdirSync(join(path, name)).length !== 1)) {
    throw new Error('Unexpected skill entries.');
  }
}

export function installSkill(args, home = homedir()) {
  const { agent, apply } = parse(args);
  const scope = agent === 'codex' ? '.agents' : '.claude';
  const label = '~/' + scope + '/skills/n27';
  const snapshots = new Map();
  let existing = false, started = false;
  function verify() {
    for (const [path, stat] of snapshots) {
      if (!sameEntry(stat, localDirectory(path))) throw new Error('Skill path changed.');
    }
  }
  function create(path) {
    verify();
    mkdirSync(path, { mode: 0o700 });
    started = true;
    snapshots.set(path, localDirectory(path));
  }
  try {
    if (!isAbsolute(home)) throw new Error();
    const files = payload();
    let path = home;
    snapshots.set(home, localDirectory(home));
    for (const name of [scope, 'skills']) {
      path = join(path, name);
      if (info(path)) snapshots.set(path, localDirectory(path));
      else if (apply) create(path);
    }
    const target = join(path, 'n27');
    existing = Boolean(info(target));
    if (existing) {
      for (const dir of [target, join(target, 'scripts'), join(target, 'agents')]) {
        snapshots.set(dir, localDirectory(dir));
      }
      verifyFiles(target, files);
      verify();
      return 'N27 skill already installed at ' + label + '. No changes.';
    }
    if (!apply) return 'Preview only. Create ' + label + ' with instructions and a private launcher for this N27 installation. Add --apply to install.';
    create(target);
    for (const name of ['scripts', 'agents']) create(join(target, name));
    for (const [name, bytes] of files) {
      verify();
      writeFileSync(join(target, name), bytes, { flag: 'wx', mode: 0o600 });
    }
    verify();
    verifyFiles(target, files);
    return 'Installed ' + label + '. Keep this N27 installation in place and start a new agent session.';
  } catch {
    if (existing) throw new Error('An existing skill at ' + label + ' differs. Nothing was overwritten. Review the existing folder.');
    if (started) throw new Error('Skill installation incomplete. Keep the files and review ' + label + ' before retrying.');
    throw new Error('Cannot prepare the N27 skill. Check the package, permissions and physical home directories.');
  }
}
