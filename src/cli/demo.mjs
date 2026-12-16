import { createRequire } from 'node:module';
import { linkSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, sep } from 'node:path';
import { audit } from '../audit/index.mjs';
import { runPnpm } from '../engine/pnpm.mjs';
import { physicalPath } from '../project.mjs';
import { isolatedEnvironment } from '../engine/isolated-environment.mjs';
import { createScratch } from '../scratch.mjs';
import { printDemo, printShareDemo } from './demo-text.mjs';
import { shareDemo } from './share-demo.mjs';
import { runLock } from './lock.mjs';

const name = 'n27-demo-lib';
const code = 'module.exports = n => n * 2;\n';
const dependency = 'file:../library/' + name + '-1.0.0.tgz';
const manifest = JSON.stringify({ name: 'n27-demo-app', private: true, dependencies: { [name]: dependency } });
const write = (root, file, body) => writeFileSync(join(root, file), body, { flag: 'wx' });

function supportsLinks(root) {
  write(root, 'probe', 'n27');
  try { linkSync(join(root, 'probe'), join(root, 'link')); }
  catch (error) {
    if (['EPERM', 'EACCES', 'EXDEV', 'ENOSYS', 'ENOTSUP', 'EOPNOTSUPP'].includes(error.code)) return false;
    throw error;
  }
  return true;
}

function checkRuntime(project) {
  const load = createRequire(join(project, 'package.json'));
  const entry = physicalPath(load.resolve(name));
  const inside = relative(join(project, 'node_modules', '.pnpm'), entry);
  if (!inside || isAbsolute(inside) || inside === '..' || inside.startsWith('..' + sep) ||
      readFileSync(entry, 'utf8') !== code || load(entry)(21) !== 42) {
    throw new Error('Unexpected example package.');
  }
}

async function compare({ path: root, verify }, phase) {
  const env = isolatedEnvironment(root);
  const supported = supportsLinks(root);
  function engine(args, cwd, options) {
    verify();
    return runPnpm(args, cwd, { ...options, isolated: true, env, stdio: 'pipe', timeout: 30000 });
  }
  const library = join(root, 'library');
  mkdirSync(library);
  write(library, 'package.json', JSON.stringify({ name, version: '1.0.0', private: true, main: 'index.cjs' }));
  write(library, 'index.cjs', code);
  write(library, 'fixture.bin', Buffer.alloc(64 * 1024, 42));
  phase('packing the local example');
  engine(['pack', '--config.offline=true'], library);
  let lock;
  const groups = { copy: [], ...(supported && { hardlink: [] }) };
  for (const [method, projects] of Object.entries(groups)) {
    for (const id of ['a', 'b']) {
      const project = join(root, method + '-' + id);
      mkdirSync(project);
      write(project, 'package.json', manifest);
      if (lock === undefined) {
        phase('creating the offline lockfile');
        runLock(project, ['--offline'], (args, options) => engine(args, project, options));
        lock = readFileSync(join(project, 'pnpm-lock.yaml'));
      } else write(project, 'pnpm-lock.yaml', lock);
      phase('installing the example with ' + method);
      engine(['install', '--offline', '--frozen-lockfile', '--ignore-scripts'], project, { importMethod: method });
      verify();
      if (!readFileSync(join(project, 'pnpm-lock.yaml')).equals(lock)) throw new Error('The example lockfile changed.');
      phase('loading the ' + method + ' example');
      checkRuntime(project);
      projects.push(project);
    }
  }
  async function measure(paths) {
    const result = await audit(paths, {
      package: name, redact: true, projectSharing: true, includeStore: env.N27_STORE_DIR, compareStore: true,
    });
    if (result.matchedFolders !== 2 || result.projects.length !== 2) throw new Error('Incomplete example.');
    return {
      logicalBytes: result.logicalBytes, uniqueFileBytes: result.uniqueFileBytes,
      sharedBytes: result.sharedAcrossProjects.bytes, duplicateBytes: result.sameVolumeDuplicateBytes,
      storeSharedBytes: result.store.sharedBytes, storeCopyBytes: result.store.separateCopies.bytes,
    };
  }
  phase('measuring the example');
  verify();
  const copy = await measure(groups.copy);
  const hardlink = supported ? await measure(groups.hardlink) : null;
  return {
    offline: true, projectsPerMethod: 2, runtimeResult: 42, copy, hardlink,
    uniqueFileDifferenceBytes: hardlink ? String(BigInt(copy.uniqueFileBytes) - BigInt(hardlink.uniqueFileBytes)) : null,
  };
}

export async function runDemo(args) {
  if (args.some(arg => !['--json', '--share'].includes(arg)) || new Set(args).size !== args.length) {
    throw new Error('Usage: n27 demo [--share] [--json]');
  }
  const sharing = args.includes('--share');
  let result, scratch;
  let step = 'preparing the temporary directory';
  try {
    scratch = createScratch('n27-demo-');
    result = sharing ? await shareDemo(scratch) : await compare(scratch, phase => { step = phase; });
  } catch (error) {
    if (sharing) {
      if (error.message?.startsWith('Sharing requires system Python 3')) throw error;
      throw new Error('Offline share demo failed. Check temporary directory access, ownership, metadata checks and file hard link support.');
    }
    const junction = process.platform === 'win32' &&
      (error.code === 'ETIMEDOUT' || /EPERM.*symlink/i.test(error.message));
    const hint = junction ? ' Check whether Windows permits directory junctions in TEMP. Try n27 demo --share for file hard links without junctions.' :
      ' Check the bundled pnpm engine and temporary directory access.';
    throw new Error('Offline demo failed while ' + step + '.' + hint);
  } finally {
    try { scratch?.cleanup(); }
    catch { throw new Error('Demo cleanup stopped. The temporary directory may still contain generated files.'); }
  }
  console.log(args.includes('--json') ? JSON.stringify(result, null, 2) : sharing ? printShareDemo(result) : printDemo(result));
}
