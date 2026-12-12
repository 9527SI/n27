import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { copyTree } from '../packaging/copy-tree.mjs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root=fileURLToPath(new URL('../',import.meta.url));
const pkg=JSON.parse(readFileSync(join(root,'package.json'),'utf8'));
const require=createRequire(import.meta.url);
const pnpmRoot=dirname(require.resolve('pnpm'));
const pnpm=JSON.parse(readFileSync(join(pnpmRoot,'package.json'),'utf8'));
if (pnpm.version!==pkg.dependencies.pnpm) throw new Error('Unexpected pnpm version; run npm ci inside the source checkout.');
if (!/^[A-Za-z0-9.-]+$/.test(pkg.version)) throw new Error('Invalid release version.');
if (process.platform !== 'win32') throw new Error('Build the Windows bundle on Windows.');
if (process.argv.length > 3) throw new Error('Usage: npm run build:windows -- [output-parent]');
const parent = process.argv[2] ? resolve(process.argv[2]) : join(root, 'dist');
const out = join(parent, 'n27-windows-' + pkg.version);
mkdirSync(parent, {recursive:true});
mkdirSync(out);
const app=join(out,'app');
mkdirSync(join(app,'node_modules'),{recursive:true});
for (const name of ['package.json','bin','src','LICENSE']) {
  copyTree(join(root,name),join(app,name));
}
const skill=join(app,'skills','n27');
mkdirSync(join(skill,'agents'),{recursive:true});
for (const name of ['SKILL.md','agents/openai.yaml']) {
  copyTree(join(root,'skills','n27',name),join(skill,name));
}
copyTree(pnpmRoot,join(app,'node_modules','pnpm'));
writeFileSync(join(out, 'n27.mjs'), "import './app/bin/n27.mjs';\n", { flag: 'wx' });
copyTree(join(root,'packaging','setup-windows.mjs'),join(out,'setup.mjs'));
copyTree(join(root,'packaging','copy-tree.mjs'),join(out,'copy-tree.mjs'));
copyTree(join(root,'packaging','windows-command.mjs'),join(out,'windows-command.mjs'));
copyTree(join(root,'docs','install-windows.zh-CN.md'),join(out,'INSTALL.zh-CN.md'));
writeFileSync(join(out,'NOTICE.txt'),'N27 ships the pinned pnpm CLI as an embedded runtime dependency. See app/node_modules/pnpm/LICENSE and app/LICENSE. Node.js 22+ is required. No global pnpm or npm command is required to install N27 from this package.\n');
console.log(out);
