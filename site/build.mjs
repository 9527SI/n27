import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { render } from './render.mjs';

const output = fileURLToPath(new URL('../_site/', import.meta.url));
const files = render();
mkdirSync(output);
mkdirSync(join(output, 'zh-CN'));
for (const [name, content] of files) {
  writeFileSync(join(output, name), content, { flag: 'wx' });
}
console.log('Built ' + files.size + ' static pages and assets.');
