import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { info, localDirectory, readSmall, sameContents, sameEntry } from '../src/project.mjs';
import { releaseFiles } from './release-files.mjs';

// Check every input and destination before exporting the first file. A
// conflict on the declaration must leave the adjacent module untouched.
export function exportAssets(root, version, files) {
  const parent = resolve(root);
  const before = localDirectory(parent);
  const out = join(parent, 'dist');
  const names = releaseFiles(version);
  const data = new Map();
  for (const [name, file] of files) {
    if (!names.includes(name) || data.has(name)) throw new Error('Invalid or repeated release filename.');
    localDirectory(dirname(file));
    const content = readSmall(file, 16n * 1024n * 1024n);
    if (!content.length) throw new Error('Cannot export an empty release file.');
    data.set(name, content);
  }
  if (!data.size || !before.ino || !sameEntry(before, localDirectory(parent))) {
    throw new Error('Check the release inputs and output parent.');
  }
  if (!info(out)) mkdirSync(out);
  const saved = localDirectory(out);
  function verify() {
    if (!saved.ino || !sameEntry(before, localDirectory(parent)) || !sameEntry(saved, localDirectory(out))) {
      throw new Error('Release output directory changed.');
    }
  }
  verify();
  for (const name of data.keys()) {
    if (info(join(out, name))) throw new Error('Release file already exists: ' + name);
  }
  for (const [name, content] of data) {
    verify();
    writeFileSync(join(out, name), content, { flag: 'wx', mode: 0o600 });
  }
  verify();
  for (const [name, content] of data) {
    if (!sameContents(join(out, name), content)) throw new Error('Exported release file changed.');
  }
  verify();
}
