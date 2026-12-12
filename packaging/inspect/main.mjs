import { runScan, scanUsage } from '../../src/cli/scan.mjs';
import { auditUsage, runAudit } from '../../src/cli/audit.mjs';
import { backupsUsage, runBackups } from '../../src/cli/backups.mjs';
import { doctorUsage, runDoctor } from '../../src/cli/doctor.mjs';
import { examples, topics } from '../../src/cli/inspect-topics.mjs';
import { selectLocale } from '../../src/locale.mjs';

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

export async function main(version, [command = 'help', ...args]) {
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
