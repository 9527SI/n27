import { inspectBackups } from '../migration/backups.mjs';

export const backupsUsage = 'n27 backups [--json] [--redact] [--measure] [--compare] [project]';

function parse(args) {
  const options = { json: false, redact: false, measure: false };
  const paths = [];
  for (const [i, arg] of args.entries()) {
    if (arg === '--') {
      paths.push(...args.slice(i + 1));
      break;
    }
    if (arg === '--json') options.json = true;
    else if (arg === '--redact') options.redact = true;
    else if (arg === '--measure') options.measure = true;
    else if (arg === '--compare') options.compare = true;
    else if (arg.startsWith('-')) throw new Error('Usage: ' + backupsUsage);
    else paths.push(arg);
  }
  if (paths.length > 1 || paths[0] === '') throw new Error('Usage: ' + backupsUsage);
  return { ...options, project: paths[0] ?? process.cwd() };
}

function print(report) {
  const rows = ['Migration backups: ' + report.backups.length];
  if (report.markerPresent) rows.push('An operation is active or interrupted. Keep its marker and backups intact.');
  for (const b of report.backups) {
    const label = b.name.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '\ufffd');
    const modules = b.originalModules === null ? 'unknown' : b.originalModules ? 'present' : 'absent';
    rows.push(label + '  saved manifest and lock: ' + b.integrity +
      (b.lockfile ? ' (' + b.lockfile + ')' : '') + '  original node_modules: ' + modules +
      (b.size ? '  ' + b.size.files + ' files  ' + b.size.logicalBytes + ' B' : '') +
      (b.partialModules ? '  partial install present' : ''));
  }
  if (report.originals) {
    rows.push('Original dependency trees only: ' + report.originals.logicalBytes + ' B logical, ' +
      report.originals.uniqueFileBytes + ' B by unique file ID.');
  } else if (report.originals === null) rows.push('Incomplete selection. Size totals unavailable.');
  const pair = report.comparison;
  if (pair) {
    rows.push('Active dependencies: ' + pair.active.logicalBytes + ' B logical, ' +
      pair.active.uniqueFileBytes + ' B by unique file ID.');
    rows.push('Active only ' + pair.onlyActiveBytes + ' B + shared ' + pair.sharedBytes +
      ' B + backups only ' + pair.onlyBackupBytes + ' B = ' + pair.combinedUniqueFileBytes + ' B combined.');
    rows.push('Other links may exist outside these trees. This count cannot predict free space.');
  } else if (report.comparisonIssue === 'no-originals') {
    rows.push('No retained original dependency tree to compare.');
  } else if (report.comparisonIssue) {
    rows.push('Comparison unavailable (' + report.comparisonIssue + '). Check the project and rerun when idle.');
  }
  rows.push('Read-only. Checksums cover saved manifests and npm lockfiles only. Keep backups private and intact.');
  return rows.join('\n');
}

export async function runBackups(args) {
  const options = parse(args);
  let report;
  try { report = await inspectBackups(options.project, options); }
  catch (error) {
    if (!options.redact) throw error;
    throw new Error('Cannot inspect backups. Check access and rerun after installers have stopped.');
  }
  console.log(options.json ? JSON.stringify(report, null, 2) : print(report));
  if (report.needsAttention) process.exitCode = 1;
}
