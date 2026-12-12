import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { localDirectory, readSmall, sameEntry } from '../src/project.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
// Copy reviewed source as-is. Do not include the package manager, installer,
// local developer files or any dependency downloaded during the build.
const files = new Map([
  ['README.md', 'packaging/action/README.md'],
  ['.github/workflows/test.yml', 'packaging/action/test.yml'],
  ...[
    '.gitattributes', 'LICENSE', 'action.yml', '.github/audit-action.mjs',
    'src/package-name.mjs', 'src/project.mjs', 'src/store.mjs',
    ...['budget', 'candidates', 'digest', 'index', 'links', 'packages', 'progress', 'queue',
      'store-copies', 'store', 'walk'].map(name => 'src/audit/' + name + '.mjs'),
  ].map(path => [path, path]),
]);

export function actionFiles() {
  return new Map([...files].map(([name, path]) => {
    const bytes = readSmall(join(root, path), 256n * 1024n);
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return [name, Buffer.from(text.replaceAll('\r\n', '\n'))];
  }));
}

// Accept a fresh destination only. No overwrite, merge or automatic removal.
export function stageAction(target) {
  const dir = resolve(target);
  const payload = actionFiles();
  const parents = new Map([[dirname(dir), localDirectory(dirname(dir))]]);
  function check(path) {
    if (!sameEntry(parents.get(path), localDirectory(path))) throw new Error('Action package directory changed.');
  }
  for (const path of [dir, ...['.github', '.github/workflows', 'src', 'src/audit'].map(name => join(dir, name))]) {
    check(dirname(path));
    mkdirSync(path);
    parents.set(path, localDirectory(path));
  }
  for (const [name, bytes] of payload) {
    const dest = join(dir, name);
    check(dirname(dest));
    writeFileSync(dest, bytes, { flag: 'wx' });
  }
  for (const path of parents.keys()) check(path);
  return join(dir, '.github', 'audit-action.mjs');
}
