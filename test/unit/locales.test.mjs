import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import test from 'node:test';
import { helpText } from '../../src/cli/help.mjs';
import { examples, topics } from '../../src/cli/help-topics.mjs';
const root = fileURLToPath(new URL('../../', import.meta.url));
const cli = resolve(root,'bin/n27.mjs');
const probes = {
  en:'Install scripts are disabled', 'zh-CN':'安装默认禁用', 'zh-TW':'安裝時停用',
  ja:'インストール時', es:'están desactivados', de:'sind deaktiviert',
  fr:'sont désactivés', ru:'отключены',
};
const paths = Object.keys(probes).map(k => k === 'en' ? 'README.md' : 'docs/i18n/' + k + '.md');
const decoder = new TextDecoder('utf-8', {fatal:true});
test('all eight language routes emit valid UTF-8 and retain install commands', () => {
  for (const [locale, check] of Object.entries(probes)) {
    const result = spawnSync(process.execPath,[cli,'help',locale]);
    assert.equal(result.status,0, result.stderr?.toString());
    const output = decoder.decode(result.stdout);
    assert(output.includes(check), locale + ': ' + output);
    assert(output.includes('n27 install'));
  }
  const alias = spawnSync(process.execPath,[cli,'--help'],{env:{...process.env,N27_LANG:'zh_Hant'}});
  assert(decoder.decode(alias.stdout).includes(probes['zh-TW']));
  const fallback = spawnSync(process.execPath,[cli,'help','invalid-locale']);
  assert(decoder.decode(fallback.stdout).includes(probes.en));
});
test('one root README and eight reachable languages with local assets', () => {
  for (const file of paths) {
    const full = resolve(root,file);
    const text = decoder.decode(readFileSync(full)).replace(/<!--[\s\S]*?-->/g,'');
    assert(!text.includes('\ufffd'), file + ': contains replacement characters');
    for (const example of ['N27 Inspect', 'n27 skill install --apply', '--agent claude', 'n27 scan ./projects --measure --package typescript', 'audit --package', 'audit --top-packages', '--largest-packages', 'audit --html', 'backups --measure', '--import-method',
      'doctor --redact', 'doctor --installed', 'doctor --prod', 'install --prod', 'audit --top', '--children', '--links-only', '--link-scope', '--project-sharing',
      '--include-store', '--max-combined-bytes', '--no-optional', '--redact', '--max-unique-file-bytes', 'refs --package', 'refs --why', '--offline --frozen-lockfile',
      'backups --compare', 'n27 lock', 'n27 demo', 'n27 runtime ../runtime', '--compare-store --largest-packages 5', '--compare-store', '--progress', '--expect-folder absent']) {
      assert(text.includes(example), file + ': missing ' + example);
    }
    const link = url => relative(dirname(full), resolve(root,url)).replaceAll('\\','/');
    for (const other of paths.filter(p => p !== file)) assert(text.includes('](' + link(other) + ')'), file + ': ' + other);
    assert(text.includes('src="' + link('docs/assets/n27-wordmark.svg') + '"'));
    for (const asset of ['n27-wordmark.svg','n27-terminal-demo.svg','n27-shared-versions.svg']) {
      assert(text.includes(link('docs/assets/' + asset)), file + ': ' + asset);
      assert(existsSync(resolve(root,'docs/assets',asset)));
    }
    for (const [,url] of text.matchAll(/\]\(([^\s)]+)\)/g)) {
      if (url.includes('://') || url.startsWith('#')) continue;
      assert(existsSync(resolve(dirname(full),url.split('#')[0])), file + ': ' + url);
    }
  }
  for (const locale of Object.keys(probes).filter(k=>k!=='en')) {
    assert(!existsSync(resolve(root,'README.'+locale+'.md')), 'stale root README: '+locale);
  }
  const p = JSON.parse(readFileSync(resolve(root,'package.json'),'utf8'));
  const badge = readFileSync(resolve(root,'docs/assets/badge-version.svg'),'utf8');
  assert(badge.includes(p.version), 'version badge disagrees with package version');
});

test('each quick start offers the pinned demo separately from a global install', () => {
  const read = file => readFileSync(resolve(root, file), 'utf8').replaceAll('\r\n', '\n');
  const install = read('README.md').match(/^npm install -g --ignore-scripts (@9527si\/n27@\S+)$/m)[1];
  const trial = 'npm exec --ignore-scripts -- ' + install + ' demo';
  for (const file of [...paths, 'docs/quick-start.md']) {
    const doc = read(file);
    const first = doc.match(/^~~~sh\n([\s\S]*?)\n~~~$/m);
    assert.equal(first?.[1], trial, file);
    assert.deepEqual(doc.match(/^npm exec .*$/gm), [trial], file);
    assert(doc.includes('**42**') && doc.includes('**By file ID**'), file);
    if (file !== 'docs/quick-start.md') {
      assert(doc.indexOf('npm install -g --ignore-scripts ' + install) > first.index, file);
    }
  }
});

test('all CLI topics have examples and translated explanations in every advertised language', () => {
  const commands = ['add', 'audit', 'backups', 'demo', 'doctor', 'import', 'install', 'lock', 'optimize', 'refs', 'runtime', 'scan', 'share', 'skill', 'store'];
  assert.deepEqual(Object.keys(examples).sort(), commands);
  for (const locale of Object.keys(probes)) {
    assert.deepEqual(Object.keys(topics[locale]).sort(), commands);
    for (const command of commands) {
      const text = helpText('1.0.0', locale, command);
      assert(text.includes(topics[locale][command]));
      if (command === 'skill') {
        assert.match(topics[locale][command], /skill status/);
        assert(examples[command].includes('n27 skill status --json'));
      }
      if (command === 'runtime') {
        assert.match(topics[locale][command], /--report-size/);
        assert.match(topics[locale][command], /--check/);
        assert.match(topics[locale][command], /--json/);
        assert(examples[command].some(line => line.includes('--check --json')));
        assert(examples[command].some(line => line.includes('--report-size')));
      }
      if (command === 'install' || command === 'add') {
        assert.match(topics[locale][command], /--report-reuse/);
        assert(examples[command].some(line => line.includes('--report-reuse')));
      }
      assert(examples[command].every(example => text.includes(example)));
      assert.doesNotMatch(text, /undefined|\ufffd/);
      if (locale !== 'en') assert.notEqual(topics[locale][command], topics.en[command]);
    }
  }
});

test('command help is available before reading a manifest or running a package manager', () => {
  const run = args => {
    const result = spawnSync(process.execPath, [cli, ...args], {
      cwd: resolve(root, 'docs'), encoding: 'utf8', env: { ...process.env, N27_LANG: 'zh_Hant_TW' },
    });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  };
  for (const command of Object.keys(examples)) {
    assert(run([command, '--help']).includes(topics['zh-TW'][command]));
  }
  assert.equal(run(['audit', '-h', 'zh-CN']), run(['help', 'audit', 'zh-CN']));
  assert(run(['help', 'install', 'ja']).includes(topics.ja.install));
  assert(run(['help', '__proto__']).includes(probes.en));
});

test('local documentation links and image sources point to checkout files', () => {
  const docs = resolve(root, 'docs');
  const files = readdirSync(docs, {recursive:true}).filter(p => p.endsWith('.md')).map(p => resolve(docs, p));
  for (const file of [...files, ...['README.md', 'SECURITY.md', 'CONTRIBUTING.md'].map(p => resolve(root, p))]) {
    const text = decoder.decode(readFileSync(file));
    for (const [,url] of text.matchAll(/(?:\]\(|src=")([^\s)"]+)/g)) {
      if (url.includes('://') || url.startsWith('#')) continue;
      const target = resolve(dirname(file), url.split('#')[0]);
      assert(!relative(root, target).startsWith('..') && existsSync(target), file + ': ' + url);
    }
  }
});

test('each public Action example uses the full commit tested by CI for that repository', () => {
  const guide = 'docs/github-action.md';
  const read = file => readFileSync(resolve(root, file), 'utf8');
  const examples = file => [...read(file).matchAll(/uses: (9527SI\/n27(?:-action)?)@(\S+)/g)];
  const tested = new Map();
  for (const [, repo, ref] of examples('.github/workflows/ci.yml')) {
    assert.match(ref, /^[0-9a-f]{40}$/, repo);
    if (tested.has(repo)) assert.equal(tested.get(repo), ref);
    tested.set(repo, ref);
  }
  assert.equal(tested.size, 2);
  const version = read(guide).match(/n27-action\/releases\/tag\/(v\d+\.\d+\.\d+)\)/)[1];
  const standalone = examples('packaging/action/README.md');
  assert(standalone.length);
  for (const [, repo, ref] of standalone) {
    assert.equal(repo, '9527SI/n27-action');
    assert.equal(ref, version);
  }
  assert(read('site/page.mjs').includes('9527SI/n27-action@' + tested.get('9527SI/n27-action') + ' # ' + version));
  for (const [repo, ref] of tested) {
    assert(read(guide).includes('https://github.com/' + repo + '/tree/' + ref));
    assert(examples(guide).some(([, name]) => name === repo));
  }
  for (const file of [...paths, guide]) {
    assert(read(file).includes('](https://github.com/marketplace/actions/n27-dependency-disk-audit)'), file);
    const uses = examples(file);
    if (file === 'README.md' || file === 'docs/i18n/zh-CN.md') {
      assert(uses.some(([, repo]) => repo === '9527SI/n27-action'), file);
    }
    for (const [, repo, ref] of uses) assert.equal(ref, tested.get(repo), file);
  }
});
