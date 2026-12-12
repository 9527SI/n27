import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants, copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, brotliDecompressSync, constants as zlib } from 'node:zlib';
import { topics, examples } from '../src/cli/inspect-topics.mjs';
import { releaseFiles } from './release-files.mjs';
import { verifyInspect } from './verify-inspect.mjs';
import { text as labels } from '../src/audit/html-text.mjs';
import { createScratch } from '../src/scratch.mjs';

const root = resolve(fileURLToPath(new URL('../', import.meta.url)));
const { version } = JSON.parse(readFileSync(join(root, 'package.json')));
assert.match(version, /^[0-9]+\.[0-9]+\.[0-9]+-alpha\.[0-9]+$/);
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

// Only localised strings are compressed. Validate both the shape and the
// exact decoded content before embedding the data. All executable code
// stays in the ordinary ESM bundle, with named imports checked below.
function packMessages(name, table) {
  const keys = Object.keys(table.en).sort();
  for (const [language, values] of Object.entries(table)) {
    assert.deepEqual(Object.keys(values).sort(), keys, language);
    assert(Object.values(values).every(value => typeof value === 'string'));
  }
  const plain = Buffer.from(JSON.stringify(table));
  assert(plain.length < 64 * 1024);
  const encoded = brotliCompressSync(plain, { params: { [zlib.BROTLI_PARAM_QUALITY]: 11 } });
  const options = { maxOutputLength: plain.length };
  assert.deepEqual(JSON.parse(brotliDecompressSync(encoded, options)), table);
  return "import { brotliDecompressSync } from 'node:zlib';\n" +
    'export const ' + name + ' = JSON.parse(brotliDecompressSync(Buffer.from(' +
    JSON.stringify(encoded.toString('base64')) + ', "base64"), ' + JSON.stringify(options) + ').toString("utf8"));';
}

function checkSource(code) {
  assert(!code.includes(root) && !code.includes(scratch));
  assert.doesNotMatch(code, /\bn27 (?:add|demo|refs|import|lock|runtime|skill|store|install)\b/, 'Full CLI examples leaked into Inspect');
  assert.doesNotMatch(code, /\b(?:spawnSync|writeFileSync|renameSync|unlinkSync|rmSync|mkdirSync|mkdtempSync|createWriteStream|fetch)\b/);
}

try {
  // Keep the build-only tools out of both the project install and the
  // output. Only the isolated builder can resolve them.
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
  assert.equal(install.status, 0, 'Could not install the locked Inspect build tools.');
  const fromBuilder = createRequire(join(builder, 'package.json'));
  const { rollup } = fromBuilder('@rollup/wasm-node');
  const { minify } = fromBuilder('terser');
  const { parseAst } = fromBuilder('@rollup/wasm-node/parseAst');
  const license = readFileSync(join(root, 'LICENSE'), 'utf8').trim().replaceAll('\r\n', '\n');
  const banner = '#!/usr/bin/env node\n/* N27 Inspect ' + version + '\n' + license + '\n*/\n';
  const entry = join(root, 'packaging', 'inspect', 'main.mjs');
  const labelPath = fileURLToPath(new URL('../src/audit/html-text.mjs', import.meta.url));
  const helpPath = fileURLToPath(new URL('../src/cli/inspect-topics.mjs', import.meta.url));
  const build = async () => {
    const packed = new Set();
    const bundle = await rollup({
      input: entry, external: [...permitted.keys()],
      plugins: [{
        name: 'pack-translations',
        load(id) {
          if (id !== labelPath && id !== helpPath) return null;
          packed.add(id);
          if (id === labelPath) return packMessages('text', labels);
          return packMessages('topics', topics) + '\nexport const examples = ' + JSON.stringify(examples) + ';';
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
      assert.deepEqual(packed, new Set([labelPath, helpPath]));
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
      // Keep top-level bindings for review. Opt in only to control-flow
      // and syntax rewrites, without property mangling or unsafe options.
      const compact = await minify(source, {
        ecma: 2022,
        compress: {
          defaults: false, booleans: true, conditionals: true, sequences: true,
          join_vars: true, if_return: true,
        },
        mangle: { toplevel: false, keep_fnames: true, keep_classnames: true },
        format: { comments: false, max_line_len: 140 },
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
  assert(bytes.byteLength < 128 * 1024, 'Inspect must remain smaller than 128 KiB.');
  assert(code.startsWith('#!/usr/bin/env node\n') && code.includes(license));
  checkSource(code);
  writeFileSync(file, bytes, { flag: 'wx' });
  const reference = join(scratch, 'original.mjs');
  writeFileSync(reference, original, { flag: 'wx' });
  verifyInspect(scratch, file, version, reference);
  if (process.argv[2] === '--export') {
    const out = join(root, 'dist');
    mkdirSync(out, { recursive: true });
    copyFileSync(file, join(out, name), constants.COPYFILE_EXCL);
    copyFileSync(join(root, 'src', 'index.d.mts'), join(out, types), constants.COPYFILE_EXCL);
  }
  console.log(name + ' ' + bytes.byteLength + ' bytes sha256:' + digest);
} finally {
  cleanup();
}
