import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { printDemo, printShareDemo } from '../../src/cli/demo-text.mjs';
import { runDemo } from '../../src/cli/demo.mjs';
import { isolatedEnvironment } from '../../src/engine/isolated-environment.mjs';
import { createScratch } from '../../src/scratch.mjs';

const one = '9007199254740993';
const two = String(BigInt(one) * 2n);
const copy = { uniqueFileBytes: two, sharedBytes: '0', duplicateBytes: one, storeSharedBytes: '0', storeCopyBytes: two };
const hardlink = { uniqueFileBytes: one, sharedBytes: one, duplicateBytes: '0', storeSharedBytes: one, storeCopyBytes: '0' };
const report = { copy, hardlink, uniqueFileDifferenceBytes: one };
const missing = { copy, hardlink: null, uniqueFileDifferenceBytes: null };

test('demo translates both outcomes without rounding byte counts or guessing missing results', () => {
  const headings = {
    en: 'Hard link', 'zh-CN': '硬链接', 'zh-TW': '硬式連結', ja: 'ハードリンク',
    de: 'Hardlink', es: 'Enlace físico', fr: 'Lien physique', ru: 'Жёсткая ссылка',
  };
  for (const [locale, column] of Object.entries(headings)) {
    const full = printDemo(report, locale);
    const unavailable = printDemo(missing, locale);
    const formatted = new Intl.NumberFormat(locale).format(BigInt(one)) + ' B';
    assert(full.includes(column));
    const all = new Intl.NumberFormat(locale).format(BigInt(two)) + ' B';
    assert.equal(full.split(all).length - 1, 2);
    assert.equal(unavailable.split(all).length - 1, 2);
    assert.equal(full.split(formatted).length - 1, 5);
    assert.equal(unavailable.split(formatted).length - 1, 1);
    for (const text of [full, unavailable]) {
      assert.match(text, /42/);
      assert.match(text, /n27 audit --links-only --project-sharing/);
      assert.doesNotMatch(text, /null|undefined|NaN|\ufffd/);
      if (locale !== 'en') assert(!text.includes('Offline demo'));
    }
  }
  assert.match(printDemo(missing, 'en'), /Only copies were measured/);
  assert.equal(printDemo(report, 'zh_Hant'), printDemo(report, 'zh-TW'));
  assert.equal(printDemo(report, 'unknown'), printDemo(report, 'en'));
});

test('generated examples use fresh config and caches, default to offline and omit unrelated settings', () => {
  for (const online of [false, true]) {
    const { path, cleanup } = createScratch('n27-demo-settings-');
    try {
      const env = online ? isolatedEnvironment(path, { online }) : isolatedEnvironment(path);
      assert.equal(env.HOME, join(path, 'home'));
      assert.equal(env.N27_STORE_DIR, join(path, 'store'));
      for (const field of ['userconfig', 'globalconfig']) {
        const target = env['npm_config_' + field];
        assert(target.startsWith(env.HOME));
        assert.equal(readFileSync(target, 'utf8'), '');
      }
      for (const field of ['npm_config_cache', 'npm_config_cache_dir', 'TEMP', 'TMPDIR', 'USERPROFILE']) {
        assert(env[field].startsWith(env.HOME));
      }
      assert.equal(env.npm_config_offline, online ? undefined : 'true');
      assert.equal(env.npm_config_registry, online ? 'https://registry.npmjs.org/' : undefined);
      for (const key of Object.keys(env)) assert.doesNotMatch(key, /token|auth|proxy|node_options|password|node_path/i);
    } finally { cleanup(); }
  }
});

test('demo takes no paths, installation flags or user-supplied package input', async () => {
  for (const args of [['.'], ['--json', './app'], ['--prod'], ['--json', '--json'], ['--store', 'tmp'],
    ['--share', './app'], ['--share', '--share'], ['--share', '--apply']]) {
    await assert.rejects(runDemo(args), /Usage: n27 demo/);
  }
});

test('offline share demo measures the round trip without writing to the current project', t => {
  if (process.platform !== 'win32' && !['/usr/bin/python3', '/usr/local/bin/python3'].some(p => existsSync(p))) {
    return t.skip('POSIX file metadata checks require system Python');
  }
  const { path, cleanup } = createScratch('n27-share-example-');
  t.after(cleanup);
  const temp = join(path, 'private-temporary-location');
  mkdirSync(temp);
  writeFileSync(join(path, 'package.json'), 'do not read or modify');
  const cli = fileURLToPath(new URL('../../bin/n27.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [cli, 'demo', '--share', '--json'], {
    cwd: path, encoding: 'utf8', windowsHide: true, timeout: 90000,
    env: { ...process.env, TEMP: temp, TMP: temp, TMPDIR: temp, NODE_DISABLE_COMPILE_CACHE: '1' },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stdout, /private-temporary|n27-example-data|node_modules/);
  const data = JSON.parse(result.stdout);
  assert.equal(data.completed, 1);
  assert.equal(data.undone, 1);
  assert.equal(data.before.uniqueFileBytes, data.restored.uniqueFileBytes);
  assert(BigInt(data.shared.uniqueFileBytes) < BigInt(data.before.uniqueFileBytes));
  assert(BigInt(data.recoveryBytes) > 0n);
  assert.deepEqual(readdirSync(temp), []);
  assert.equal(readFileSync(join(path, 'package.json'), 'utf8'), 'do not read or modify');
  for (const locale of ['en', 'zh-CN', 'zh-TW', 'ja', 'de', 'es', 'fr', 'ru']) {
    const output = printShareDemo(data, locale);
    assert.match(output, /n27 share/);
    assert.doesNotMatch(output, /undefined|null|NaN/);
    if (locale !== 'en') assert(!output.includes('Two temporary'));
  }
});

test('demo refuses a temporary workspace, redacts paths and cleans up after failure', () => {
  const { path, cleanup } = createScratch('n27-demo-check-');
  try {
    const temp = join(path, 'private-location');
    mkdirSync(temp);
    writeFileSync(join(temp, 'pnpm-workspace.yaml'), 'packages: []');
    writeFileSync(join(path, 'package.json'), 'invalid');
    const cli = fileURLToPath(new URL('../../bin/n27.mjs', import.meta.url));
    const result = spawnSync(process.execPath, [cli, 'demo', '--json'], {
      cwd: path, encoding: 'utf8', windowsHide: true, timeout: 15000,
      env: { ...process.env, TMPDIR: temp, TEMP: temp, TMP: temp, NODE_DISABLE_COMPILE_CACHE: '1' },
    });
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /preparing the temporary directory/);
    assert.doesNotMatch(result.stderr, /private-location|n27-demo-check-|package\.json/);
    assert.deepEqual(readdirSync(temp), ['pnpm-workspace.yaml']);
    assert.equal(readFileSync(join(temp, 'pnpm-workspace.yaml'), 'utf8'), 'packages: []');
  } finally { cleanup(); }
});
