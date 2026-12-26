import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants, copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, brotliDecompressSync, constants as zlib } from 'node:zlib';
import { topics, examples, usage } from '../src/cli/inspect-topics.mjs';
import { buildInstallArgs, buildInstallError } from './inspect-tools.mjs';
import { exportAssets } from './export-assets.mjs';
import { releaseFiles } from './release-files.mjs';
import { verifyInspect } from './verify-inspect.mjs';
import { style } from '../src/audit/html-style.mjs';
import { text as labels } from '../src/audit/html-text.mjs';
import { createScratch } from '../src/scratch.mjs';

const root = resolve(fileURLToPath(new URL('../', import.meta.url)));
const { version } = JSON.parse(readFileSync(join(root, 'package.json')));
assert.match(version, /^[0-9]+\.[0-9]+\.[0-9]+(?:-alpha\.[0-9]+)?$/);
const npm = process.env.npm_execpath;
if (!npm) throw new Error('Run with npm run test:inspect.');
const { path: scratch, cleanup } = createScratch('n27-inspect-');
const builder = join(scratch, 'builder');
const [name, types] = releaseFiles(version);
assert(name.endsWith('.mjs') && types.endsWith('.d.mts'));
const file = join(scratch, name);
const permitted = new Map([
  ['node:fs', ['closeSync', 'constants', 'fstatSync', 'lstatSync', 'opendirSync', 'openSync', 'readSync',
    'readdirSync', 'readlinkSync', 'realpathSync', 'statSync']],
  ['node:fs/promises', ['lstat', 'open', 'opendir', 'realpath']],
  ['node:crypto', ['createHash']],
  ['node:zlib', ['brotliDecompressSync']],
  ['node:path', ['basename', 'dirname', 'isAbsolute', 'join', 'relative', 'resolve', 'sep']],
]);

// Check the named imports in the actual emitted program, including aliases.
// Keep all top-level names stable so a build can be reviewed against source.
function bindings(ast) {
  const names = [];
  for (const node of ast.body) {
    if (node.type === 'ImportDeclaration') {
      const module = node.source.value;
      assert(permitted.has(module) && node.specifiers.length, module);
      for (const spec of node.specifiers) {
        assert.equal(spec.type, 'ImportSpecifier');
        assert(permitted.get(module).includes(spec.imported.name), module + '.' + spec.imported.name);
        names.push([module, spec.imported.name, spec.local.name]);
      }
    } else if (node.type === 'ExportNamedDeclaration') {
      assert(!node.source && !node.declaration);
      for (const spec of node.specifiers) names.push(['export', spec.local.name, spec.exported.name]);
    } else if (node.type === 'VariableDeclaration') {
      for (const { id } of node.declarations) {
        assert.equal(id.type, 'Identifier');
        names.push([node.kind, id.name]);
      }
    } else if (node.type !== 'ExpressionStatement') {
      assert(['ClassDeclaration', 'FunctionDeclaration'].includes(node.type), node.type);
      names.push([node.type, node.id.name]);
    }
  }
  return names;
}

// Compress only checked, static data. The entire program stays readable
// JavaScript with the original, independently checked import allowlist.
function packData(name, value) {
  const plain = Buffer.from(JSON.stringify(value));
  assert(plain.length < 64 * 1024);
  checkSource(plain.toString('utf8'));
  const encoded = brotliCompressSync(plain, { params: { [zlib.BROTLI_PARAM_QUALITY]: 11 } });
  const options = { maxOutputLength: plain.length };
  assert.deepEqual(JSON.parse(brotliDecompressSync(encoded, options)), value);
  return 'export const ' + name + ' = JSON.parse(brotliDecompressSync(Buffer.from(' +
    JSON.stringify(encoded.toString('base64')) + ', "base64"), ' + JSON.stringify(options) + ').toString("utf8"));';
}

function checkMessages(table) {
  const keys = Object.keys(table.en).sort();
  for (const [language, values] of Object.entries(table)) {
    assert.deepEqual(Object.keys(values).sort(), keys, language);
    assert(Object.values(values).every(value => typeof value === 'string'));
  }
}

// The two translations describe the same operations in the same languages.
// Share the command vocabulary across usage strings, examples and labels.
// CSS stays separate so every decoded block remains below 64 KiB.
function packTranslations() {
  checkMessages(labels);
  checkMessages(topics);
  assert.deepEqual(Object.keys(labels).sort(), Object.keys(topics).sort());
  assert.deepEqual(Object.keys(examples).sort(), Object.keys(topics.en).sort());
  assert.deepEqual(Object.keys(usage).sort(), Object.keys(examples).sort());
  for (const [command, lines] of Object.entries(examples)) {
    assert(usage[command].startsWith('n27 ' + command + ' '));
    assert(Array.isArray(lines) && lines.every(line => line.startsWith('n27 ' + command + ' ')));
  }
  return [
    packData('messages', { text: labels, topics, examples, usage }),
    'export const usage = messages.usage;',
    'export const text = messages.text;',
    'export const topics = messages.topics;',
    'export const examples = messages.examples;',
  ].join('\n');
}

function checkSource(code) {
  assert(!code.includes(root) && !code.includes(scratch));
  assert.doesNotMatch(code, /\bn27 (?:add|demo|refs|import|lock|runtime|optimize|share|skill|store|install)\b/, 'Full CLI examples leaked into Inspect');
  assert.doesNotMatch(code, /\b(?:spawnSync|writeFileSync|renameSync|unlinkSync|rmSync|mkdirSync|mkdtempSync|createWriteStream|fetch)\b/);
}

try {
  // Keep the build-only tools out of both the project install and the
  // output. Only the isolated builder can resolve them.
  mkdirSync(builder);
  for (const manifest of ['package.json', 'package-lock.json']) {
    copyFileSync(join(root, 'packaging', 'inspect', manifest), join(builder, manifest), constants.COPYFILE_EXCL);
  }
  const install = spawnSync(process.execPath, [npm, ...buildInstallArgs], {
    cwd: builder, timeout: 180000, windowsHide: true, encoding: 'utf8',
    env: { ...process.env, npm_config_registry: 'https://registry.npmjs.org/' },
  });
  if (install.error || install.status !== 0) throw buildInstallError(install);
  const fromBuilder = createRequire(join(builder, 'package.json'));
  const { rollup } = fromBuilder('@rollup/wasm-node');
  const { minify } = fromBuilder('terser');
  const { parseAst } = fromBuilder('@rollup/wasm-node/parseAst');
  const license = readFileSync(join(root, 'LICENSE'), 'utf8').trim().replaceAll('\r\n', '\n');
  const banner = '#!/usr/bin/env node\n/* N27 Inspect ' + version + '\n' + license + '\n*/\n';
  const entry = join(root, 'packaging', 'inspect', 'main.mjs');
  const labelPath = fileURLToPath(new URL('../src/audit/html-text.mjs', import.meta.url));
  const helpPath = fileURLToPath(new URL('../src/cli/inspect-topics.mjs', import.meta.url));
  const stylePath = fileURLToPath(new URL('../src/audit/html-style.mjs', import.meta.url));
  assert.doesNotMatch(style, /<|@import|url\s*\(/i);
  const build = async () => {
    const packed = new Set();
    const bundle = await rollup({
      input: entry, external: [...permitted.keys()],
      plugins: [{
        name: 'pack-static-data',
        load(id) {
          if (![labelPath, helpPath, stylePath].includes(id)) return null;
          packed.add(id);
          const header = "import { brotliDecompressSync } from 'node:zlib';\n";
          if (id === labelPath) return "export { text } from '../cli/inspect-topics.mjs';";
          if (id === stylePath) return header + packData('style', style);
          return header + packTranslations();
        },
      }],
      onwarn(warning) { throw new Error(warning.message); },
    });
    try {
      const { output } = await bundle.generate({
        format: 'es', inlineDynamicImports: true,
        footer: [
          'main(' + JSON.stringify(version) + ').catch(error => {',
          "  console.error('n27-inspect: ' + error.message); process.exitCode = 1;",
          '});',
        ].join('\n'),
      });
      assert.deepEqual(packed, new Set([labelPath, helpPath, stylePath]));
      assert.equal(output.length, 1);
      const [chunk] = output;
      assert.equal(chunk.type, 'chunk');
      assert.deepEqual([...chunk.exports].sort(), ['audit', 'backups', 'doctor', 'inspectHelp', 'main', 'scan']);
      assert.deepEqual(chunk.dynamicImports, []);
      for (const input of Object.keys(chunk.modules)) {
        const path = relative(root, input).replaceAll('\\', '/');
        assert.match(path, /^(?:packaging\/inspect\/main\.mjs|src\/(?:audit\/[a-z-]+|cli\/(?:audit|backups|children|doctor|inspect-topics|scan)|migration\/(?:backups|plan)|doctor|index|installed|installed-manifest|layout|locale|modules|package-name|project|required|scan|store)\.mjs)$/, path);
      }
      for (const item of chunk.imports) assert(permitted.has(item), item);
      const source = chunk.code.replaceAll('\r\n', '\n');
      checkSource(source);
      // Keep top-level bindings for review. Use standard compression
      // without property mangling, top-level removal or unsafe options.
      const compact = await minify(source, {
        ecma: 2022,
        compress: { passes: 2, keep_fnames: true, keep_classnames: true },
        mangle: { toplevel: false, keep_fnames: true, keep_classnames: true },
        format: { comments: false, max_line_len: 360 },
      });
      assert(compact.code && Buffer.byteLength(compact.code) < Buffer.byteLength(source));
      assert.deepEqual(bindings(parseAst(compact.code)), bindings(parseAst(source)));
      return { original: banner + source, code: banner + compact.code + '\n' };
    } finally { await bundle.close(); }
  };
  const { original, code } = await build();
  assert.equal(code, (await build()).code, 'The repeated build produced different code.');
  const bytes = Buffer.from(code);
  const digest = createHash('sha256').update(bytes).digest('hex');
  const release = JSON.parse(readFileSync(join(root, 'site', 'release.json'), 'utf8'));
  if (release.version === version) {
    assert.equal(bytes.byteLength, release.bytes, 'Inspect size differs from the release metadata');
    assert.equal(digest, release.inspect, 'Inspect digest differs from the release metadata');
  }
  assert(bytes.byteLength < 128 * 1024, 'Inspect must remain smaller than 128 KiB. Got ' + bytes.byteLength + ' bytes.');
  assert(code.startsWith('#!/usr/bin/env node\n') && code.includes(license));
  checkSource(code);
  writeFileSync(file, bytes, { flag: 'wx' });
  const reference = join(scratch, 'original.mjs');
  writeFileSync(reference, original, { flag: 'wx' });
  verifyInspect(scratch, file, version, reference);
  if (process.argv[2] === '--export') {
    exportAssets(root, version, [[name, file], [types, join(root, 'src', 'index.d.mts')]]);
  }
  console.log(name + ' ' + bytes.byteLength + ' bytes sha256:' + digest);
} finally {
  cleanup();
}
