import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { promisify } from 'node:util';

const execute = promisify(execFile);
const packages = [
  { name: 'n27-fixture-number', version: '6.0.0', source: 'module.exports = n => typeof n === "number";' },
  { name: 'n27-fixture-number', version: '7.0.0', source: 'module.exports = Number.isFinite;' },
  {
    name: 'n27-fixture-odd', version: '3.0.1', dependencies: { 'n27-fixture-number': '^6.0.0' },
    source: 'module.exports = n => require("n27-fixture-number")(n) && n % 2 === 1;',
  },
];

// Serve only the three synthetic archives and their metadata. No filesystem
// paths come from requests. Nothing is forwarded to an external registry.
export async function fixtureRegistry(scratch, env) {
  const npm = process.env.npm_execpath;
  if (!npm) throw new Error('Run with npm run smoke.');
  const packed = [];
  for (const { source, ...manifest } of packages) {
    const id = manifest.name + '-' + manifest.version;
    const cwd = join(scratch, '.' + id);
    await mkdir(cwd);
    await writeFile(join(cwd, 'package.json'), JSON.stringify(manifest));
    await writeFile(join(cwd, 'index.js'), source);
    await execute(process.execPath, [npm, 'pack', '--offline', '--ignore-scripts', '--no-audit', '--no-fund'], {
      cwd, env, timeout: 30000, windowsHide: true,
    });
    const name = id + '.tgz';
    const bytes = await readFile(join(cwd, name));
    const integrity = 'sha512-' + createHash('sha512').update(bytes).digest('base64');
    packed.push({ manifest, name, bytes, integrity });
  }

  const routes = new Map(), fetched = new Set();
  let requests = 0;
  const server = createServer((req, res) => {
    requests++;
    const body = req.method === 'GET' && routes.get(req.url);
    if (!body) {
      res.writeHead(404);
      res.end();
      return;
    }
    if (Buffer.isBuffer(body)) fetched.add(req.url);
    res.writeHead(200, {
      'content-type': Buffer.isBuffer(body) ? 'application/octet-stream' : 'application/json',
      'content-length': Buffer.byteLength(body),
    });
    res.end(body);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const registry = 'http://127.0.0.1:' + server.address().port + '/';
  const metadata = new Map();
  for (const { manifest, name, bytes, integrity } of packed) {
    const id = manifest.name;
    const pack = metadata.get(id) ?? { name: id, 'dist-tags': {}, versions: {} };
    pack['dist-tags'].latest = manifest.version;
    pack.versions[manifest.version] = { ...manifest, dist: { tarball: registry + name, integrity } };
    metadata.set(id, pack);
    routes.set('/' + name, bytes);
  }
  for (const [id, data] of metadata) routes.set('/' + id, JSON.stringify(data));
  return {
    registry,
    requests: () => requests,
    archives: () => [...fetched].sort(),
    verify: () => assert.equal(fetched.size, packages.length, 'Expected to fetch each local package'),
    close: () => new Promise(resolve => {
      server.close(resolve);
      server.closeAllConnections();
    }),
  };
}
