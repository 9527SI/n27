import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { audit } from '../audit/index.mjs';
import { info } from '../project.mjs';
import { parseShare, share } from './share.mjs';

// Simulate two installed npm trees. The registry URL and lock metadata are
// synthetic. No registry, pnpm installation, project files or links are needed.
export async function shareDemo({ path, verify }) {
  for (let dir = path; ; dir = dirname(dir)) {
    if (info(join(dir, '.git'))) throw new Error('Choose a temporary directory outside a repository.');
    if (dirname(dir) === dir) break;
  }
  const name = 'n27-example-data';
  const key = 'node_modules/' + name;
  const values = JSON.stringify(Array.from({ length: 16384 }, (_, i) => i));
  const pkg = { name, version: '1.0.0', main: 'index.json' };
  const entry = { version: pkg.version, resolved: 'https://example.invalid/data.tgz',
    integrity: 'sha512-' + createHash('sha512').update(values).digest('base64') };
  const lock = JSON.stringify({ lockfileVersion: 3, packages: { [key]: entry } });
  const roots = ['first', 'second'].map(id => join(path, id));
  const backup = join(path, 'recovery');
  const write = (file, data) => writeFileSync(file, data, { flag: 'wx' });
  for (const root of roots) {
    verify();
    mkdirSync(join(root, key), { recursive: true });
    write(join(root, 'package.json'), JSON.stringify({ private: true, dependencies: { [name]: pkg.version } }));
    write(join(root, 'package-lock.json'), lock);
    write(join(root, 'node_modules', '.package-lock.json'), lock);
    write(join(root, key, 'package.json'), JSON.stringify(pkg));
    write(join(root, key, 'index.json'), values);
  }
  async function measure() {
    verify();
    for (const root of roots) {
      if (readFileSync(join(root, key, 'index.json'), 'utf8') !== values) throw new Error('Example contents changed.');
    }
    const { uniqueFileBytes, allocation } = await audit(roots, {
      linksOnly: true, allocation: true, redact: true, package: name,
    });
    return { uniqueFileBytes, allocatedBytes: allocation?.bytes ?? null };
  }
  const run = (...args) => {
    verify();
    return share(parseShare([...args, ...roots]));
  };
  const before = await measure();
  const preview = run();
  if (preview.files !== 1) throw new Error('The example files are ineligible on this volume.');
  const applied = run('--apply', '--backup', backup);
  const shared = await measure();
  const undone = run('--undo', backup, '--apply');
  const restored = await measure();
  if (applied.completed !== 1 || undone.completed !== 1 || before.uniqueFileBytes !== restored.uniqueFileBytes ||
      BigInt(before.uniqueFileBytes) - BigInt(shared.uniqueFileBytes) !== BigInt(preview.bytes)) {
    throw new Error('Unexpected change in the temporary example.');
  }
  return { offline: true, mode: 'share', projects: roots.length, before, shared, restored,
    recoveryBytes: applied.recoveryBytes, completed: applied.completed, undone: undone.completed };
}
