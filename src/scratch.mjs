import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, isAbsolute, join, relative } from 'node:path';
import { info, localDirectory, physicalPath, sameEntry } from './project.mjs';

// The caller gets a cleanup closure for one newly created directory. It
// never supplies a target for recursive removal. Preserve anything that
// no longer matches the directory created here, even at the same path.
export function createScratch(prefix) {
  if (typeof prefix !== 'string' || !/^n27-[a-z0-9-]+-$/.test(prefix)) {
    throw new TypeError('Expected an N27 temporary directory prefix.');
  }
  const tmp = tmpdir();
  if (!isAbsolute(tmp)) throw new Error('Choose an absolute location for temporary files.');
  // Windows TEMP can be an 8.3 alias. Give permission checks, pnpm and
  // asynchronous realpath calls a consistent physical spelling.
  const parent = physicalPath(tmp);
  const before = localDirectory(parent);
  if (!before.ino) throw new Error('Use a temporary volume with file IDs.');
  const path = mkdtempSync(join(parent, prefix));
  const created = localDirectory(path);
  const name = basename(path);
  if (!name.startsWith(prefix) || !/^[a-zA-Z0-9]{6}$/.test(name.slice(prefix.length)) ||
      relative(parent, path) !== name) throw new Error('Unexpected temporary directory name.');
  let disposed = false;
  function verify() {
    const current = info(path);
    if (disposed || !created.ino || !sameEntry(before, info(parent)) ||
        !current?.isDirectory() || current.isSymbolicLink() || !sameEntry(created, current) ||
        relative(path, physicalPath(path)) !== '') {
      throw new Error('Temporary directory identity changed. Cleanup stopped.');
    }
  }
  function cleanup() {
    if (disposed) return;
    verify();
    disposed = true;
    rmSync(path, { recursive: true, maxRetries: 4, retryDelay: 200 });
  }
  verify();
  return Object.freeze({ path, verify, cleanup });
}
