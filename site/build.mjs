import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { render } from './render.mjs';
import { checkDownloads } from './downloads.mjs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
checkDownloads(read('../docs/releases.md'), JSON.parse(read('release.json')));
const output = fileURLToPath(new URL('../_site/', import.meta.url));
const files = render();
mkdirSync(output);
mkdirSync(join(output, 'zh-CN'));
for (const [name, content] of files) {
  writeFileSync(join(output, name), content, { flag: 'wx' });
}
console.log('Built ' + files.size + ' static pages and assets.');
