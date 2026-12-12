import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { runAudit } from './audit.mjs';
import { runDoctor } from './doctor.mjs';
import { runPnpm } from '../engine/pnpm.mjs';
import { runRefs } from './refs.mjs';
import { migrationPlan, migrateNpm, askMigration } from '../migration/npm.mjs';
import { checkStandalone, info, lockfiles, regular, withProjectLock } from '../project.mjs';
import { inspectLayout } from '../layout.mjs';
import { storeLocation } from '../store.mjs';
import { hasHelp, helpText } from './help.mjs';
const metadata = createRequire(import.meta.url)('../../package.json');

export async function main(argv = process.argv.slice(2)) {
  const [command = 'help', ...args] = argv;
  if (['help', '-h', '--help'].includes(command)) {
    const topic = hasHelp(args[0]) ? args.shift() : undefined;
    return void console.log(helpText(metadata.version, args[0] ?? process.env.N27_LANG, topic));
  }
  if (hasHelp(command) && ['--help', '-h'].includes(args[0])) {
    return void console.log(helpText(metadata.version, args[1] ?? process.env.N27_LANG, command));
  }
  if (['-v', '--version'].includes(command) && !args.length) return void console.log(metadata.version);
  if (command === 'refs') return runRefs(args);
  if (command === 'audit') return runAudit(args);
  if (command === 'doctor') return runDoctor(args);
  if (!['install', 'add', 'import', 'store'].includes(command)) throw new Error('Unknown command: ' + command);
  const root = process.cwd();
  const manifest = join(root, 'package.json');
  if (!info(manifest)) throw new Error('Run from the target package.json directory.');
  regular(manifest);
  const pkg = JSON.parse(readFileSync(manifest, 'utf8'));
  if (command === 'store') {
    if (args.length !== 1 || args[0] !== 'path') throw new Error('Usage: n27 store path');
    process.exitCode = runPnpm(['store', 'path'], root);
    return;
  }
  checkStandalone(root, pkg);
  if (process.env.N27_STORE_DIR) storeLocation(root);
  if (command === 'install' && args.some(x => !['--frozen-lockfile', '--offline', '--migrate'].includes(x))) {
    throw new Error('Use n27 add <package> to add a dependency.');
  }
  const { hasPnpmLock, npmLocks, foreign } = lockfiles(root);
  if (foreign.length || npmLocks.length > 1) throw new Error('Conflicting or unsupported lockfiles. Use a clean standalone copy.');
  if (command === 'import') {
    if (args.length) throw new Error('Usage: n27 import');
    if (!npmLocks.length) throw new Error('No npm lockfile to import.');
    if (hasPnpmLock) throw new Error('pnpm-lock.yaml already exists. Refusing to overwrite it.');
    process.exitCode = withProjectLock(root, () => {
      migrationPlan(root);
      return runPnpm(['import'], root);
    });
    return;
  }
  if (args.includes('--frozen-lockfile') && !hasPnpmLock) {
    throw new Error('A frozen install requires an existing pnpm-lock.yaml. Use n27 install to review migration separately.');
  }
  if (!hasPnpmLock && npmLocks.length && command === 'install') {
    if (args.includes('--offline')) throw new Error('Npm lockfile import can require internet. Run n27 install online first.');
    const plan = migrationPlan(root);
    const yes = await askMigration(plan, args.includes('--migrate'));
    if (!yes) {
      console.log('Migration skipped; no files changed. / 已取消，未修改文件。');
      return;
    }
    const backup = migrateNpm(plan, metadata.dependencies.pnpm);
    console.log('Migration complete. Review the lockfile, build and tests before committing.');
    console.log('Original npm lockfile retained. Migration backup (do not commit): ' + backup);
    return;
  }
  if (args.includes('--migrate')) throw new Error('Use --migrate only on first install with an npm lockfile.');
  if (!hasPnpmLock && (npmLocks.length || foreign.length)) {
    throw new Error('A different lockfile exists. For npm, run n27 install to review migration.');
  }
  if (pkg.packageManager && !/^pnpm@/.test(pkg.packageManager)) {
    throw new Error('packageManager specifies a different tool. Review the migration before changing it.');
  }
  if (command === 'add') {
    const flags = new Set(['--save-exact', '-E', '-D', '-O', '--offline']);
    if (args.some(x => x.startsWith('-') && !flags.has(x)) || !args.some(x => !x.startsWith('-'))) {
      throw new Error('Usage: n27 add <package[@version]|./local-dir|./local.tgz> [-D|-O|-E]');
    }
  }
  process.exitCode = withProjectLock(root, () => {
    const issue = inspectLayout(root, process.env.N27_STORE_DIR);
    if (issue?.severity === 'blocked') throw new Error(issue.code + ' — ' + issue.message);
    return runPnpm([command, '--ignore-scripts', ...args], root);
  });
}
