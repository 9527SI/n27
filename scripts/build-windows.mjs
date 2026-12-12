import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const root=fileURLToPath(new URL('../',import.meta.url));
const pkg=JSON.parse(readFileSync(join(root,'package.json'),'utf8'));
const require=createRequire(import.meta.url);
const pnpmRoot=dirname(require.resolve('pnpm'));
const pnpm=JSON.parse(readFileSync(join(pnpmRoot,'package.json'),'utf8'));
if (pnpm.version!==pkg.dependencies.pnpm) throw new Error('Unexpected pnpm version; run npm ci inside the source checkout.');
if (!/^[A-Za-z0-9.-]+$/.test(pkg.version)) throw new Error('Invalid release version.');
const compiler=join(process.env.SystemRoot??'C:\\Windows','Microsoft.NET','Framework64','v4.0.30319','csc.exe');
if(process.platform!=='win32'||!existsSync(compiler)) throw new Error('The Windows bundle builder needs the Windows .NET Framework compiler.');
if (process.argv.length > 3) throw new Error('Usage: npm run build:windows -- [output-parent]');
const parent = process.argv[2] ? resolve(process.argv[2]) : join(root, 'dist');
const out = join(parent, 'n27-windows-' + pkg.version);
mkdirSync(parent, {recursive:true});
mkdirSync(out);
const app=join(out,'app');
mkdirSync(join(app,'node_modules'),{recursive:true});
for (const name of ['package.json','bin','src','n27.cmd','LICENSE']) {
  cpSync(join(root,name),join(app,name),{recursive:true,errorOnExist:true,force:false});
}
cpSync(pnpmRoot,join(app,'node_modules','pnpm'),{recursive:true,errorOnExist:true,force:false});
cpSync(join(root,'packaging','setup-windows.mjs'),join(out,'setup.mjs'),{errorOnExist:true,force:false});
cpSync(join(root,'docs','install-windows.zh-CN.md'),join(out,'INSTALL.zh-CN.md'),{errorOnExist:true,force:false});
writeFileSync(join(out,'NOTICE.txt'),'N27 ships the pinned pnpm CLI as an embedded runtime dependency. See app/node_modules/pnpm/LICENSE and app/LICENSE. Node.js 22+ is required. No global pnpm or npm command is required to install N27 from this package.\n');
const build=spawnSync(compiler,['/nologo','/target:exe','/platform:anycpu','/optimize+','/out:'+join(out,'n27-launcher.exe'),join(root,'packaging','windows-launcher.cs')],{stdio:'inherit'});
if(build.error||build.status!==0) throw new Error('Launcher build failed.');
console.log(out);
