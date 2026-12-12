import { doctor } from '../doctor.mjs';
import { childProjects } from './children.mjs';

export const doctorUsage = 'n27 doctor [--installed] [--prod] [--no-optional] [--json] [--redact] [--children] [path ...]';

export function runDoctor(args) {
  const separator = args.indexOf('--');
  const flags = separator === -1 ? args : args.slice(0, separator);
  const inputs = flags.filter(arg => !['--json', '--redact', '--children', '--installed', '--prod', '--no-optional'].includes(arg));
  if (inputs.some(arg => arg.startsWith('-'))) throw new Error('Usage: ' + doctorUsage);
  if (separator !== -1) inputs.push(...args.slice(separator + 1));
  const redact = flags.includes('--redact');
  let roots = inputs.length ? inputs : [process.cwd()];
  if (flags.includes('--children')) {
    if (!inputs.length) throw new Error('--children requires an explicit parent directory.');
    try { roots = childProjects(inputs); }
    catch (err) {
      if (!redact) throw err;
      throw new Error('Cannot discover projects. Omit --redact locally for details.');
    }
  }
  const report = doctor(roots, {
    redact, installed: flags.includes('--installed'), production: flags.includes('--prod'),
    omitOptional: flags.includes('--no-optional'),
  });
  if (report.blocked) process.exitCode = 1;
  if (flags.includes('--json')) return void console.log(JSON.stringify(report, null, 2));
  if (report.production) console.log('Production preflight (--prod, frozen lockfile).');
  if (report.omitOptional) console.log('Skip optional dependencies (--no-optional, frozen lockfile). Test runtime features in a clean copy.');
  for (const project of report.projects) {
    const location = project.store?.volume;
    const store = !location ? 'unavailable' : location === 'unknown' ? 'engine-selected, unchecked' : location + ' volume';
    console.log(project.root.replace(/[\u0000-\u001f\u007f-\u009f]/g, '\ufffd') + '  [' + project.status + ']  ' +
      (project.volume ?? 'unknown volume') + '  store: ' + store);
    if (project.included) {
      const keys = Object.keys(project.included).filter(k => project.included[k]);
      console.log('  Recorded dependency selection: ' + keys.join(', '));
    }
    if (project.direct) {
      const { verified, external, failed, problems, omitted } = project.direct;
      console.log('  Required direct packages: ' + verified + ' verified, ' + external + ' external, ' + failed + ' failed.');
      for (const { name, reason } of problems) console.log('    ' + (name ? name + '  ' : '') + reason);
      if (omitted) console.log('    Additional failures: ' + omitted);
    }
    for (const item of project.findings) console.log('  ' + item.code + '  ' + item.message);
  }
  if (report.volumeCount > 1) console.log('Multiple volumes detected. Use a separate store on each volume for hard links.');
  console.log('Read-only preflight. No packages or hooks ran. Test your build in a clean copy.');
}
