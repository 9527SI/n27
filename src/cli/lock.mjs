import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { checkStandalone, info, readManifest, regular, sameEntry } from '../project.mjs';
import { withProjectLock } from '../operation-lock.mjs';
import { checkLocalPackages } from '../engine/verify.mjs';
import { writeInputs } from '../engine/write-guard.mjs';
import { prepareWrite } from '../engine/pnpm.mjs';

export const lockUsage = 'n27 lock [--offline]';

function branchLock(root) {
  return readdirSync(root).some(name => /^pnpm-lock\..+\.yaml$/i.test(name));
}

function freshProject(root) {
  const manifest = readManifest(root);
  checkStandalone(root, manifest.pkg);
  const { packageManager } = manifest.pkg;
  if (packageManager !== undefined && (typeof packageManager !== 'string' || !/^pnpm@.+/.test(packageManager))) {
    throw new Error('Resolve the packageManager choice before creating a pnpm lockfile.');
  }
  const { locks: { hasPnpmLock, npmLocks, foreign }, verify } = writeInputs(root, manifest);
  if (hasPnpmLock || npmLocks.length || foreign.length || branchLock(root)) {
    throw new Error('n27 lock creates the first lockfile only. Keep existing locks and review n27 doctor.');
  }
  if (info(join(root, 'node_modules'))) {
    throw new Error('n27 lock needs a fresh project without node_modules. Keep the existing installation intact.');
  }
  return { before: manifest, verify };
}

// Pass no package selectors. Let pnpm resolve the original manifest from
// its own directory so file: dependencies and registry settings stay local.
export function runLock(root, args, engine) {
  if (args.length && (args.length !== 1 || args[0] !== '--offline')) throw new Error('Usage: ' + lockUsage);
  const { before, verify } = freshProject(root);
  return withProjectLock(root, (_, verifyMarker) => {
    const run = engine ?? prepareWrite(root).run;
    checkLocalPackages(root, before.pkg, []);
    verify();
    if (branchLock(root)) throw new Error('Project changed before lockfile creation. Review the new branch lockfile.');
    verifyMarker();
    const status = run(['install', '--ignore-scripts', ...args], { lockfileOnly: true });
    verifyMarker();
    if (status !== 0) return status;
    const after = readManifest(root);
    if (!sameEntry(before.manifestStat, after.manifestStat) || !before.current.equals(after.current) ||
        info(join(root, 'node_modules'))) {
      throw new Error('The manifest or dependency directory changed. Review the project before installing.');
    }
    const lock = join(root, 'pnpm-lock.yaml');
    if (!info(lock) || regular(lock).size === 0n) throw new Error('No usable pnpm-lock.yaml was created.');
    return 0;
  });
}
