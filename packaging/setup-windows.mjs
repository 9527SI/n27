import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmdirSync, writeFileSync } from 'node:fs';
import { copyTree } from './copy-tree.mjs';
import { spawnSync } from 'node:child_process';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.platform !== 'win32') throw new Error('This installer is for Windows.');
if (Number(process.versions.node.split('.')[0]) < 22) throw new Error('Node.js 22+ is required.');
const source=fileURLToPath(new URL('./app/',import.meta.url));
const args=process.argv.slice(2);
let noPath=false, custom;
for(let i=0;i<args.length;i++){
 if(args[i]==='--no-path') noPath=true;
 else if(args[i]==='--dir' && !custom && isAbsolute(args[i+1]??'')) custom=args[++i];
 else throw new Error('Usage: node setup.mjs [--dir ABSOLUTE_PATH --no-path]');
}
if(custom&&!noPath) throw new Error('--dir requires --no-path.');
if(!custom&&!process.env.LOCALAPPDATA) throw new Error('LOCALAPPDATA is unavailable.');
const dest=resolve(custom??join(process.env.LOCALAPPDATA,'N27'));
const pkg=JSON.parse(readFileSync(join(source,'package.json'),'utf8'));
const bundled=JSON.parse(readFileSync(join(source,'node_modules','pnpm','package.json'),'utf8'));
if(pkg.name!=='n27'||!(/^[A-Za-z0-9.-]+$/).test(pkg.version)||bundled.version!==pkg.dependencies.pnpm){
 throw new Error('Invalid N27 release bundle.');
}
function plainDir(dir) {
 const entry=lstatSync(dir,{throwIfNoEntry:false});
 if(entry&&(!entry.isDirectory()||entry.isSymbolicLink())) throw new Error('Expected a regular folder: '+dir);
 mkdirSync(dir,{recursive:true});
}
if (/[%"!\r\n;]/.test(dest) || /[%"!\r\n]/.test(process.execPath)) throw new Error('Unsupported characters in install or Node path.');
plainDir(dest);
const bin=join(dest,'bin'), releases=join(dest,'releases');
plainDir(bin);plainDir(releases);
const shim=join(bin,'n27.exe'), config=join(bin,'n27-launcher.conf'), magic='N27 managed launcher';
for (const target of [shim,config]) {
  const entry=lstatSync(target,{throwIfNoEntry:false});
  if(entry&&(!entry.isFile()||entry.isSymbolicLink()||entry.nlink!==1)) throw new Error('Invalid launcher path: '+target);
}
if(existsSync(shim)||existsSync(config)) {
 const lines=existsSync(config)?readFileSync(config,'utf8').split('\n'):[];
 if(!existsSync(shim)||lines.length!==4||lines[0]!==magic||!isAbsolute(lines[1])||
    !resolve(lines[2]).startsWith(releases+'\\')||!lines[2].endsWith('\\bin\\n27.mjs')) {
   throw new Error('Not overwriting an unmanaged launcher in '+bin);
 }
}
const exe=fileURLToPath(new URL('./n27-launcher.exe',import.meta.url));
if(!existsSync(exe)) throw new Error('N27 launcher missing from bundle.');
const release=mkdtempSync(join(releases,pkg.version+'-'));
for (const name of readdirSync(source)) copyTree(join(source,name),join(release,name));
for (const file of ['bin/n27.mjs', 'node_modules/pnpm/bin/pnpm.cjs']) {
  if (!lstatSync(join(release,file)).isFile()) throw new Error('Incomplete installation: '+file);
}
const prepared=mkdtempSync(join(bin,'.n27-'));
copyTree(exe,join(prepared,'n27.exe'));
writeFileSync(join(prepared,'n27.conf'),[magic,process.execPath,join(release,'bin','n27.mjs')].join('\n')+'\n',{flag:'wx'});
renameSync(join(prepared,'n27.exe'),shim);
renameSync(join(prepared,'n27.conf'),config);
rmdirSync(prepared);
if(!noPath) {
 const conflicts=spawnSync(process.env.ComSpec??'cmd.exe',['/d','/s','/c','where.exe n27'],{encoding:'utf8'});
 if(conflicts.status===0 && conflicts.stdout.split(/\r?\n/).filter(Boolean).some(x=>x.toLowerCase()!==shim.toLowerCase())){
   console.error('Another n27 command is already on PATH. User PATH was not changed. Use the full path below.');
 } else {
   const script="$p=$env:N27_INSTALL_BIN; $s=[Environment]::GetEnvironmentVariable('Path','User'); " +
     "$e=@($s -split ';' | Where-Object { $_ }); " +
     "if ($e -notcontains $p) { [Environment]::SetEnvironmentVariable('Path', (($e+@($p)) -join ';'), 'User') }";
   const powerShell=join(process.env.SystemRoot??'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
   const run=spawnSync(powerShell,['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],
     {env:{...process.env,N27_INSTALL_BIN:bin},stdio:'inherit'});
   if(run.error||run.status!==0) throw new Error('N27 files saved but PATH update failed: '+shim);
   console.log('Open a new terminal, then run: n27 --version');
 }
}
console.log('Launcher: '+shim);
