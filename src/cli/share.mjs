import { isPackageName } from '../package-name.mjs';
import { bytes } from './audit.mjs';
import { projects } from '../share/projects.mjs';
import { plan } from '../share/plan.mjs';
import { load, recoveryDir } from '../share/recovery.mjs';
import { apply } from '../share/transaction.mjs';

export const shareUsage = 'n27 share [--package NAME] [--min-bytes N] [--apply --backup DIR | --undo DIR [--apply]] [--json] [--package-names] <project> <project>...';

function validSize(value) {
  return Number.isSafeInteger(value) && value >= 1 && value <= 64 * 1024 * 1024;
}

export function parseShare(args) {
  const paths = [], options = {};
  const bad = () => { throw new Error('Usage: ' + shareUsage); };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--') { paths.push(...args.slice(i + 1)); break; }
    if (!arg.startsWith('-')) { paths.push(arg); continue; }
    const key = { '--apply': 'apply', '--json': 'json', '--package-names': 'packageNames', '--min-bytes': 'minBytes',
      '--package': 'package', '--backup': 'backup', '--undo': 'undo' }[arg];
    if (!key || Object.hasOwn(options, key)) bad();
    if (['apply', 'json', 'packageNames'].includes(key)) options[key] = true;
    else {
      const value = args[++i];
      if (!value?.trim() || value.startsWith('-') || /[\x00-\x1f]/.test(value)) bad();
      if (key === 'minBytes' && (!/^[1-9]\d{0,7}$/.test(value) || !validSize(Number(value)))) bad();
      if (key === 'package' && !isPackageName(value)) bad();
      options[key] = key === 'minBytes' ? Number(value) : value;
    }
  }
  if (paths.length < 2 || paths.length > 64 || paths.some(p => !p.trim() || /[\x00-\x1f]/.test(p))) bad();
  if (options.undo && (options.backup || options.minBytes || options.package)) bad();
  if (!options.undo && Boolean(options.apply) !== Boolean(options.backup)) {
    throw new Error('Sharing requires both --apply and --backup with a new directory. Omit both for a preview.');
  }
  return { paths, minBytes: 4096, ...options };
}

export function share(options) {
  const selected = projects(options.paths);
  let recovery, directory;
  if (options.undo) {
    directory = recoveryDir(options.undo, selected, false);
    recovery = load(directory, selected);
    if (!validSize(recovery.minBytes) || (recovery.package !== undefined && !isPackageName(recovery.package))) {
      throw new Error('Invalid recovery settings.');
    }
    options = { ...options, minBytes: recovery.minBytes, package: recovery.package };
  }
  const { groups, report } = plan(selected, options, recovery?.records);
  selected.forEach(project => project.verify());
  const result = { operation: options.undo ? 'undo' : 'share', preview: !options.apply, minBytes: options.minBytes,
    ...report, completed: 0 };
  if (options.apply && groups.length) {
    directory ??= recoveryDir(options.backup, selected, true);
    Object.assign(result, apply(selected, groups, options, directory, recovery));
  }
  return result;
}

export function runShare(args) {
  const options = parseShare(args);
  let report;
  try { report = share(options); }
  catch (error) {
    // Native errors may include user paths or fragments of a private manifest.
    if (error.code || error instanceof SyntaxError || error instanceof TypeError || error.path) {
      throw new Error('Share stopped. Check npm lockfiles, package metadata, physical paths and permissions. Keep any recovery files.');
    }
    throw error;
  }
  if (options.json) return console.log(JSON.stringify(report, null, 2));
  const lines = ['N27 ' + report.operation + (report.preview ? ' preview · no changes' : ' · verified changes: ' + report.completed),
    report.involved + ' of ' + report.projects + ' projects · ' + report.groups + ' groups · ' + report.files + ' paths',
    (options.undo ? 'Independent copies: ' : 'Equal copies: ') + bytes(report.bytes)];
  if (report.allocatedBytes !== null) lines.push('Allocation of selected copies: ' + bytes(report.allocatedBytes));
  if (report.recoveryBytes) lines.push('Recovery file lengths: ' + bytes(report.recoveryBytes));
  for (const row of report.topPackages) if (row.name) lines.push('  ' + row.name + ' · ' + bytes(row.bytes));
  const s = report.stats;
  lines.push('Existing links skipped: ' + s.linked + ' · size exclusions: ' + s.outsideSize +
    ' · permission exclusions: ' + s.permissions + ' · changed or external: ' + s.drift);
  if (!options.undo) lines.push('Hard links share in-place edits. Stop installers and watchers first. Allocation does not predict free space.');
  if (report.preview && report.files) lines.push(options.undo ? 'Add --apply to separate the verified links.' :
    'To share, repeat with --apply --backup <new-directory>. Keep the backup for --undo.');
  console.log(lines.join('\n'));
}
