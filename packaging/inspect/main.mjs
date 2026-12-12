import { realpathSync } from 'node:fs';
import { isAbsolute, relative } from 'node:path';
import { runScan, scanUsage } from '../../src/cli/scan.mjs';
import { auditUsage, runAudit } from '../../src/cli/audit.mjs';
import { backupsUsage, runBackups } from '../../src/cli/backups.mjs';
import { doctorUsage, runDoctor } from '../../src/cli/doctor.mjs';
import { examples, topics } from '../../src/cli/inspect-topics.mjs';
import { selectLocale } from '../../src/locale.mjs';

export { audit, backups, doctor, scan } from '../../src/index.mjs';

const commands = {
  scan: { run: runScan, usage: scanUsage },
  audit: { run: runAudit, usage: auditUsage },
  backups: { run: runBackups, usage: backupsUsage },
  doctor: { run: runDoctor, usage: doctorUsage },
};

export function inspectHelp(version, command, locale) {
  const lang = selectLocale(locale, Object.keys(topics));
  const cmd = line => '  ' + line.replace(/^n27 /, 'node n27-inspect-' + version + '.mjs ');
  const lines = ['N27 Inspect ' + version];
  const selected = Object.hasOwn(commands, command) ? [command] : Object.keys(commands);
  for (const name of selected) {
    lines.push('', cmd(commands[name].usage), topics[lang][name]);
    if (selected.length === 1) lines.push('', ...examples[name].map(cmd));
  }
  return lines.join('\n');
}

// Older Node 22 releases lack import.meta.main. A host importing this
// file must never have its arguments treated as Inspect commands.
function invokedDirectly() {
  if (import.meta.main !== undefined) return import.meta.main;
  const entry = process.argv[1];
  if (!entry || !isAbsolute(entry)) return false;
  if (entry === import.meta.filename) return true;
  try { return relative(realpathSync(entry), import.meta.filename) === ''; }
  catch { return false; }
}

export async function main(version, input) {
  if (!input && !invokedDirectly()) return;
  const [command = 'help', ...args] = input ?? process.argv.slice(2);
  if (['-v', '--version'].includes(command) && !args.length) return void console.log(version);
  if (['help', '-h', '--help'].includes(command)) {
    const topic = Object.hasOwn(commands, args[0]) ? args.shift() : undefined;
    return void console.log(inspectHelp(version, topic, args[0] ?? process.env.N27_LANG));
  }
  if (!Object.hasOwn(commands, command)) {
    throw new Error('N27 Inspect is read-only. Choose scan, audit, doctor or backups.');
  }
  if (['-h', '--help'].includes(args[0])) {
    return void console.log(inspectHelp(version, command, args[1] ?? process.env.N27_LANG));
  }
  await commands[command].run(args);
}
