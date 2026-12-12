import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { audit } from '../audit/index.mjs';
import { runPnpm } from '../engine/pnpm.mjs';
import { printRefs, parseRefsArgs, refs } from '../refs/index.mjs';
import { migrationPlan, migrateNpm, askMigration } from '../migration/npm.mjs';
import { checkModules, checkStandalone, info, lockfiles, regular, withProjectLock } from '../project.mjs';
import { helpText } from './help.mjs';
const metadata = createRequire(import.meta.url)('../../package.json');

export async function main(argv = process.argv.slice(2)) {
  const [command = 'help', ...args] = argv;
  if (['help', '-h', '--help'].includes(command)) return void console.log(helpText(metadata.version, args[0] ?? process.env.N27_LANG));
  if (['-v', '--version'].includes(command) && !args.length) return void console.log(metadata.version);
  if (command === 'refs') {
    const { roots, filter, json } = parseRefsArgs(args);
    const result = await refs(roots, filter);
    console.log(json ? JSON.stringify(result, null, 2) : printRefs(result));
    return;
  }
  if (command === 'audit') {
    const json = args[0] === '--json';
    const targets = json ? args.slice(1) : args;
    if (targets.some(s => s.startsWith('-'))) throw new Error('Usage: n27 audit [--json] [project ...]');
    const result = await audit(targets.length ? targets : [process.cwd()]);
    if (json) return void console.log(JSON.stringify(result, null, 2));
    for (const p of result.projects) console.log(p.root + ': ' + p.files + ' regular files, ' + p.logicalBytes + ' logical bytes');
    console.log('Logical: ' + result.logicalBytes + ' B | unique file IDs: ' + result.uniqueFileBytes + ' B');
    console.log('Already hard-linked within the scan: ' + result.hardlinkReuseBytes + ' B');
    console.log('Identical content in separate files on the same volume: ' + result.sameVolumeDuplicateBytes + ' B (not a reclaimed-space estimate)');
    console.log('Links/reparse points represented as symlinks were not followed; store and allocation overhead are excluded.');
    return;
  }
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
    checkModules(root);
    return runPnpm([command, '--ignore-scripts', ...args], root);
  });
}
