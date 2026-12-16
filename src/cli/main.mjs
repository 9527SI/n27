import { createRequire } from 'node:module';
import { join } from 'node:path';
import { runSkill } from './skill.mjs';
import { reportReuse } from './reuse.mjs';
import { runScan } from './scan.mjs';
import { runShare } from './share.mjs';
import { runOptimize } from './optimize.mjs';
import { runAudit } from './audit.mjs';
import { runBackups } from './backups.mjs';
import { runDoctor } from './doctor.mjs';
import { runLock } from './lock.mjs';
import { runRuntime } from './runtime.mjs';
import { prepareWrite, runPnpm } from '../engine/pnpm.mjs';
import { checkLocalPackages, verifyDirectPackages } from '../engine/verify.mjs';
import { runRefs } from './refs.mjs';
import { migrationPlan, migrateWithStore, askMigration } from '../migration/npm.mjs';
import { writeInputs } from '../engine/write-guard.mjs';
import { checkStandalone, info, readManifest } from '../project.mjs';
import { withProjectLock } from '../operation-lock.mjs';
import { inspectLayout, productionLockMessage, optionalLockMessage } from '../layout.mjs';
import { storeLocation } from '../store.mjs';
import { hasHelp, helpText } from './help.mjs';
import { splitImportMethod } from './import-method.mjs';
const metadata = createRequire(import.meta.url)('../../package.json');

export async function main(argv = process.argv.slice(2)) {
  const [command = 'help', ...input] = argv;
  if (['help', '-h', '--help'].includes(command)) {
    const topic = hasHelp(input[0]) ? input.shift() : undefined;
    return void console.log(helpText(metadata.version, input[0] ?? process.env.N27_LANG, topic));
  }
  if (hasHelp(command) && ['--help', '-h'].includes(input[0])) {
    return void console.log(helpText(metadata.version, input[1] ?? process.env.N27_LANG, command));
  }
  if (['-v', '--version'].includes(command) && !input.length) return void console.log(metadata.version);
  if (command === 'refs') return runRefs(input);
  if (command === 'skill') return runSkill(input);
  if (command === 'scan') return runScan(input);
  if (command === 'share') return runShare(input);
  if (command === 'optimize') return runOptimize(input);
  if (command === 'audit') return runAudit(input);
  if (command === 'backups') return runBackups(input);
  if (command === 'doctor') return runDoctor(input);
  if (command === 'demo') {
    const { runDemo } = await import('./demo.mjs');
    return runDemo(input);
  }
  if (command === 'runtime') return runRuntime(process.cwd(), input);
  if (command === 'lock') {
    process.exitCode = runLock(process.cwd(), input);
    if (!process.exitCode) console.log('Created pnpm-lock.yaml without installing dependencies. Review it before a frozen install.');
    return;
  }
  if (!['install', 'add', 'import', 'store'].includes(command)) throw new Error('Unknown command: ' + command);
  const root = process.cwd();
  const manifest = join(root, 'package.json');
  if (!info(manifest)) throw new Error('Run from the target package.json directory.');
  const source = readManifest(root);
  const { pkg } = source;
  if (command === 'store') {
    if (input.length !== 1 || input[0] !== 'path') throw new Error('Usage: n27 store path');
    process.exitCode = runPnpm(['store', 'path'], root);
    return;
  }
  checkStandalone(root, pkg);
  const { volume } = storeLocation(root);
  const { args, method } = command === 'import' ? { args: input } : splitImportMethod(input, volume);
  const report = command !== 'import' && args.includes('--report-reuse');
  if (report) {
    const i = args.indexOf('--report-reuse');
    if (i !== args.lastIndexOf('--report-reuse')) throw new Error('Pass --report-reuse only once.');
    args.splice(i, 1);
  }
  if (command === 'install' && args.some(x => !['--frozen-lockfile', '--offline', '--migrate', '--prod', '--no-optional'].includes(x))) {
    throw new Error('Unexpected install argument. See n27 help install or use n27 add <package> to add a dependency.');
  }
  const { locks, verify } = writeInputs(root, source);
  const { hasPnpmLock, npmLocks, foreign } = locks;
  if (foreign.length || npmLocks.length > 1) throw new Error('Conflicting or unsupported lockfiles. Use a clean standalone copy.');
  const production = command === 'install' && args.includes('--prod');
  const omitOptional = command === 'install' && args.includes('--no-optional');
  if (production || omitOptional) {
    for (const flag of ['--prod', '--no-optional']) {
      if (args.indexOf(flag) !== args.lastIndexOf(flag)) throw new Error('Pass ' + flag + ' only once.');
    }
    if (args.includes('--migrate')) throw new Error('Run npm migration separately before using --prod or --no-optional in a clean copy.');
    if (!hasPnpmLock) throw new Error(production ? productionLockMessage : optionalLockMessage);
    if (!args.includes('--frozen-lockfile')) args.push('--frozen-lockfile');
  }
  if (command === 'import') {
    if (args.length) throw new Error('Usage: n27 import');
    if (!npmLocks.length) throw new Error('No npm lockfile to import.');
    if (hasPnpmLock) throw new Error('pnpm-lock.yaml already exists. Refusing to overwrite it.');
    process.exitCode = withProjectLock(root, (_, verifyMarker) => {
      migrationPlan(root);
      const engine = prepareWrite(root);
      verify();
      verifyMarker();
      const status = engine.run(['import']);
      verifyMarker();
      return status;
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
    const { backup, store } = migrateWithStore(plan, metadata.dependencies.pnpm, undefined, method);
    console.log('Migration complete. Review the lockfile, build and tests before committing.');
    console.log('Original npm lockfile retained. Migration backup (do not commit): ' + backup);
    if (report) await reportReuse(root, store);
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
    if (args.includes('-D') && args.includes('-O')) throw new Error('Choose either -D or -O when adding a package.');
    if (args.some(x => x.startsWith('-') && !flags.has(x)) || !args.some(x => !x.startsWith('-'))) {
      throw new Error('Usage: n27 add <package[@version]|./local-dir|./local.tgz> [-D|-O|-E]');
    }
  }
  let selectedStore;
  process.exitCode = withProjectLock(root, (_, verifyMarker) => {
    const engine = prepareWrite(root, method);
    selectedStore = engine.store;
    const { issue, included } = inspectLayout(root, engine.store, { production, omitOptional });
    if (issue) throw new Error(issue.code + ' — ' + issue.message);
    if (command === 'add' && included) {
      const kind = args.includes('-D') ? 'devDependencies' : args.includes('-O') ? 'optionalDependencies' : 'dependencies';
      if (!included[kind]) throw new Error('This installation excludes ' + kind + '. Use a clean copy to change the selection.');
    }
    checkLocalPackages(root, pkg, command === 'add' ? args : [], { production, included });
    verify();
    verifyMarker();
    const status = engine.run([command, '--ignore-scripts', ...args], { included });
    verifyMarker();
    if (status === 0) verifyDirectPackages(root, readManifest(root).pkg, engine.store, { production, omitOptional });
    return status;
  });
  if (report && process.exitCode === 0) await reportReuse(root, selectedStore);
}
