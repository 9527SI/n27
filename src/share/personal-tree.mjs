import { join, relative, resolve, sep } from 'node:path';
import { readdirSync } from 'node:fs';
import { info, physicalPath, readInstalledManifest, readSmall, regular, sameEntry } from '../project.mjs';
import { staticProject } from './compress.mjs';
import { fileId, packageName, sha, yarnPackages } from './projects.mjs';

const ignore = /^(?:cache|temp|tmp|coverage|patches|__pycache__|logs?|pnpm-store)$/i;
const staticAsset = /\.(?:[mc]?[jt]sx?|map|css|less|s[ac]ss|html?|svg|md|mdx|txt|json|wasm|vue|svelte|xml|ttf|woff2?|eot|ya?ml|png|jpe?g|webp|gif|ico|avif|bmp|[ch](?:pp)?|tiff?|otf|graphql|gql)$/i;
const protectedName = /^(?:package(?:-lock)?\.json|tsconfig.*\.json|pnpm-lock\.yaml|npm-shrinkwrap\.json|yarn\.lock|bun\.lock|.*\.config\.[cm]?[jt]s)$/i;
const platform = /^(@next\/swc-|@rollup\/rollup-|@esbuild\/win32-|@img\/sharp-win32-|app-builder-bin$|electron$)/;
const valid = name => !/[\x00-\x1f:"*?<>|]|[ .]$/.test(name) && !/^(?:con|aux|prn|nul|com\d|lpt\d)(?:\.|$)/i.test(name);
const denied = error => ['EACCES', 'EPERM', 'EBUSY'].includes(error.code);

export function personalProject(root, index, options) {
  const p = staticProject(root, index, options);
  if (info(join(root, 'patches')) || /patch-package/i.test(JSON.stringify(JSON.parse(readSmall(join(root, 'package.json'),
      8n * 1024n * 1024n)).scripts ?? {}))) throw new Error('Patched dependencies.');
  const inputs = [];
  const get = path => {
    const s = regular(path);
    const bytes = readSmall(path, 64n * 1024n * 1024n, s);
    inputs.push([path, s, sha(bytes)]);
    return bytes;
  };
  const npm = [join(p.modules, '.package-lock.json'), join(root, 'package-lock.json')]
    .filter(f => info(f)).map(f => JSON.parse(get(f)).packages).filter(Boolean);
  const yarn = info(join(root, 'yarn.lock')) ? yarnPackages(root, inputs, true) : null;
  const pnpm = join(root, 'pnpm-lock.yaml');
  const slots = new Set();
  if (info(pnpm)) {
    for (const m of get(pnpm).toString().matchAll(/^  '?([^'\s]+@[\d][\w.+-]*)'?:\r?\n    resolution: \{integrity: sha(?:512|256)-/gm)) {
      slots.add(m[1]);
    }
  }
  if (!npm.length && !yarn && !slots.size) throw new Error('No registry metadata.');
  p.identity.push(...inputs.map(row => row[2]));
  const verify = p.verify;
  p.verify = quick => {
    verify(quick);
    if (inputs.some(([path, prev, digest]) => {
      const s = regular(path);
      return !sameEntry(prev, s) || prev.ctimeNs !== s.ctimeNs || prev.mtimeNs !== s.mtimeNs ||
        (!quick && sha(readSmall(path, 64n * 1024n * 1024n, s)) !== digest);
    })) throw new Error('Registry inputs changed.');
  };
  p.accept = (dir, name) => {
    const key = relative(root, dir).split(sep).join('/');
    const slot = /^node_modules\/\.pnpm\/[^/]+\/node_modules\//.test(key);
    const normalized = slot ? key.slice(key.indexOf('/node_modules/') + 1) : key.replace(/^node_modules\/\.ignored\//, 'node_modules/');
    if (packageName(normalized) !== name || !info(join(dir, 'package.json'))?.isFile()) return;
    let pkg;
    try { pkg = JSON.parse(readInstalledManifest(dir)); } catch (e) {
      if (e instanceof SyntaxError) return;
      throw e;
    }
    if (pkg.name !== name || !pkg.version || typeof pkg.version !== 'string' || pkg.private === true) return;
    const entry = npm.map(lock => lock[normalized]).find(v => v?.version === pkg.version);
    const registry = entry && !entry.link && !entry.inBundle && /^https:\/\//.test(entry.resolved) &&
      /^sha(?:512|256|1)-[A-Za-z0-9+/=]+$/.test(entry.integrity);
    if (entry?.link || (entry?.resolved && !/^https:\/\//.test(entry.resolved))) return;
    if (!registry && !(slot && slots.has(name + '@' + pkg.version)) &&
        !yarn?.has(JSON.stringify(['node_modules/' + name, pkg.version]))) return;
    const hooks = pkg.gypfile || entry?.hasInstallScript ||
      ['preinstall', 'install', 'postinstall'].some(k => pkg.scripts?.[k] !== undefined);
    if (hooks && !(options.native && platform.test(name))) return;
    const bin = new Set((typeof pkg.bin === 'string' ? [pkg.bin] : Object.values(pkg.bin ?? {}))
      .filter(v => typeof v === 'string').map(v => resolve(dir, v).toLowerCase()));
    return { name, bin, hooks, version: pkg.version };
  };
  return p;
}

// Only directory entries discovered below physical registry packages can become
// targets. A receipt contains hashes, never a path to follow or remove.
export function collectPersonal(project, options, stats, prior, out) {
  const queue = [{ dir: project.modules, kind: 'modules' }];
  for (let i = 0; i < queue.length; i++) {
    const { dir, kind, scope, name, pkg: outer } = queue[i];
    queue[i] = null;
    let pkg = outer, parent, entries;
    try {
      parent = info(dir);
      if (!parent?.isDirectory() || parent.dev !== project.device || !parent.ino ||
          relative(dir, physicalPath(dir)) || info(join(dir, '.git'))) { stats.skippedFolders++; continue; }
      if (kind === 'package') {
        pkg = project.accept(dir, name);
        if (!pkg) { stats.skippedFolders++; continue; }
      }
      entries = readdirSync(dir, { withFileTypes: true });
    } catch (e) {
      if (!denied(e)) throw e;
      stats.access++;
      continue;
    }
    for (const e of entries) {
      if (!valid(e.name) || e.isSymbolicLink()) continue;
      const path = join(dir, e.name);
      if (e.isDirectory()) {
        if (kind === 'modules' && e.name === '.pnpm') queue.push({ dir: path, kind: 'store' });
        else if (kind === 'modules' && e.name === '.ignored') queue.push({ dir: path, kind: 'modules' });
        else if (e.name.startsWith('.')) continue;
        else if (kind === 'store') queue.push({ dir: path, kind: 'slot' });
        else if (e.name === 'node_modules') queue.push({ dir: path, kind: 'modules' });
        else if (kind === 'modules' && e.name.startsWith('@')) queue.push({ dir: path, kind: 'scope', scope: e.name });
        else if (kind === 'modules' || kind === 'scope') {
          queue.push({ dir: path, kind: 'package', name: scope ? scope + '/' + e.name : e.name });
        } else if (pkg && !ignore.test(e.name)) queue.push({ dir: path, kind: 'data', pkg });
        if (queue.length > 500000) throw new Error('Too many dependency folders. Narrow the selection.');
        continue;
      }
      if (!pkg || !e.isFile() || e.name.startsWith('.') || protectedName.test(e.name) || pkg.bin.has(path.toLowerCase())) continue;
      const bundledTool = options.consolidate && !pkg.hooks && (
        (pkg.name === 'app-builder-bin' && /^app-builder(?:_(?:amd64|arm64))?$/.test(e.name)) ||
        (pkg.name === '7zip-bin' && /^7za(?:\.exe)?$/.test(e.name)));
      const native = options.native && (bundledTool || (platform.test(pkg.name) && /\.(node|exe|dll|pak|bin)$/i.test(e.name)));
      if (!native && (pkg.hooks || !staticAsset.test(e.name))) continue;
      let stat;
      try { stat = info(path); } catch (err) {
        if (!denied(err)) throw err;
        stats.access++; continue;
      }
      if (!stat?.isFile() || stat.dev !== project.device || !stat.ino || !stat.nlink ||
          stat.size < BigInt(options.minBytes) || stat.size > (native ? 256n : 128n) * 1024n * 1024n) continue;
      if (!prior && stat.nlink !== 1n && !options.consolidate) { stats.linked++; continue; }
      if (!prior && (!stat.blocks || stat.blocks < 8n)) { stats.resident++; continue; }
      const key = sha(JSON.stringify([project.identity[0], project.identity[1], fileId(parent), relative(project.modules, path)]));
      if (prior && !prior.has(key)) continue;
      out.push({ path, stat, parent, key, project: project.index, name: pkg.name, native });
      if (out.length > 650000) throw new Error('Too many candidates. Increase --min-bytes or select fewer projects.');
    }
  }
}
