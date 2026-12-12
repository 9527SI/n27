import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  constants, copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyInspect } from './verify-inspect.mjs';

const root = resolve(fileURLToPath(new URL('../', import.meta.url)));
const { version } = JSON.parse(readFileSync(join(root, 'package.json')));
assert.match(version, /^[0-9]+\.[0-9]+\.[0-9]+-alpha\.[0-9]+$/);
const npm = process.env.npm_execpath;
if (!npm) throw new Error('Run with npm run test:inspect.');
const temp = realpathSync(tmpdir());
const scratch = mkdtempSync(join(temp, 'n27-inspect-'));
const builder = join(scratch, 'builder');
const name = 'n27-inspect-' + version + '.mjs';
const file = join(scratch, name);
const permitted = new Set(['node:fs', 'node:fs/promises', 'node:crypto', 'node:path']);

try {
  // Keep the build-only dependency out of both the project install and the
  // output. Only the isolated builder can resolve it.
  mkdirSync(builder);
  for (const manifest of ['package.json', 'package-lock.json']) {
    copyFileSync(join(root, 'packaging', 'inspect', manifest), join(builder, manifest), constants.COPYFILE_EXCL);
  }
  const install = spawnSync(process.execPath, [
    npm, 'ci', '--omit=optional', '--no-bin-links', '--ignore-scripts', '--no-audit', '--no-fund', '--prefer-offline',
  ], {
    cwd: builder, timeout: 120000, windowsHide: true, encoding: 'utf8',
    env: { ...process.env, npm_config_registry: 'https://registry.npmjs.org/' },
  });
  if (install.error) throw install.error;
  assert.equal(install.status, 0, 'Could not install the locked Inspect build dependency.');
  const { rollup } = createRequire(join(builder, 'package.json'))('@rollup/wasm-node');
  const license = readFileSync(join(root, 'LICENSE'), 'utf8').trim().replaceAll('\r\n', '\n');
  const entry = join(root, 'packaging', 'inspect', 'main.mjs');
  const build = async () => {
    const bundle = await rollup({
      input: entry, external: [...permitted],
      onwarn(warning) { throw new Error(warning.message); },
    });
    try {
      const { output } = await bundle.generate({
        format: 'es', inlineDynamicImports: true,
        banner: '#!/usr/bin/env node\n/* N27 Inspect ' + version + '\n' + license + '\n*/',
        footer: [
          'main(' + JSON.stringify(version) + ', process.argv.slice(2)).catch(error => {',
          "  console.error('n27-inspect: ' + error.message); process.exitCode = 1;",
          '});',
        ].join('\n'),
      });
      assert.equal(output.length, 1);
      const [chunk] = output;
      assert.equal(chunk.type, 'chunk');
      assert(chunk.exports.includes('main'));
      assert.deepEqual(chunk.dynamicImports, []);
      for (const input of Object.keys(chunk.modules)) {
        const path = relative(root, input).replaceAll('\\', '/');
        assert.match(path, /^(?:packaging\/inspect\/main\.mjs|src\/(?:audit\/[a-z-]+|cli\/(?:audit|backups|children|doctor|inspect-topics)|migration\/(?:backups|plan)|doctor|layout|locale|package-name|project|store)\.mjs)$/, path);
      }
      for (const item of chunk.imports) assert(permitted.has(item), item);
      return chunk.code.replaceAll('\r\n', '\n');
    } finally { await bundle.close(); }
  };
  const code = await build();
  assert.equal(code, await build(), 'The repeated build produced different code.');
  const bytes = Buffer.from(code);
  const digest = createHash('sha256').update(bytes).digest('hex');
  const release = JSON.parse(readFileSync(join(root, 'site', 'release.json'), 'utf8'));
  if (release.version === version) {
    assert.equal(bytes.byteLength, release.bytes, 'Inspect size differs from the release metadata');
    assert.equal(digest, release.inspect, 'Inspect digest differs from the release metadata');
  }
  assert(bytes.byteLength < 128 * 1024, 'Inspect must remain smaller than 128 KiB.');
  assert(!code.includes(root) && !code.includes(scratch));
  assert.doesNotMatch(code, /\bn27 (?:add|refs|import|lock|store|install)\b/, 'Full CLI examples leaked into Inspect');
  assert.doesNotMatch(code, /\b(?:spawnSync|writeFileSync|renameSync|unlinkSync|rmSync|mkdirSync|mkdtempSync|createWriteStream|fetch)\b/);
  writeFileSync(file, bytes, { flag: 'wx' });
  verifyInspect(scratch, file, version);
  if (process.argv[2] === '--export') {
    const out = join(root, 'dist');
    mkdirSync(out, { recursive: true });
    copyFileSync(file, join(out, name), constants.COPYFILE_EXCL);
  }
  console.log(name + ' ' + bytes.byteLength + ' bytes sha256:' + digest);
} finally {
  assert.match(relative(temp, realpathSync(scratch)), /^n27-inspect-[a-z0-9]+$/i);
  rmSync(scratch, { recursive: true, force: true, maxRetries: 4 });
}
