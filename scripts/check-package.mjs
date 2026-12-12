import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { exportAssets } from './export-assets.mjs';
import { checkSkill } from './check-skill.mjs';
import { checkReinstall } from './check-reinstall.mjs';
import { createScratch } from '../src/scratch.mjs';

const source = fileURLToPath(new URL('../', import.meta.url));
const metadata = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'));
const npm = process.env.npm_execpath;
if (!npm) throw new Error('Run this check with npm run test:package.');
const { path: scratch, cleanup } = createScratch('n27-package-');
const consumer = join(scratch, 'consumer');
const testApp = join(scratch, 'sample app');
function run(cwd, args) {
  const result = spawnSync(process.execPath, args, {
    cwd, encoding: 'utf8', timeout: 120000, windowsHide: true, maxBuffer: 4 * 1024 * 1024,
    env: {
      ...process.env, N27_STORE_DIR: join(scratch, 'store'), npm_config_cache: join(scratch, 'empty-cache'),
      npm_config_userconfig: join(scratch, 'empty.npmrc'), npm_config_fetch_retries: '0',
      npm_config_offline: 'true', npm_config_audit: 'false', npm_config_fund: 'false',
    },
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return result.stdout.trim();
}

try {
  const [pkg] = JSON.parse(run(source, [npm, 'pack', '--json', '--ignore-scripts', '--offline', '--pack-destination', scratch]));
  assert.equal(pkg.filename, '9527si-n27-' + metadata.version + '.tgz');
  assert.deepEqual(pkg.bundled, ['pnpm']);
  assert.equal(metadata.name, '@9527si/n27');
  assert.equal(pkg.name, metadata.name);
  assert.deepEqual(metadata.bin, { n27: './bin/n27.mjs' });
  assert.equal(metadata.private, undefined);
  const channel = metadata.version.includes('-alpha.') ? 'alpha' : 'latest';
  assert.deepEqual(metadata.publishConfig, {
    access: 'public', tag: channel, registry: 'https://registry.npmjs.org/',
  });
  assert.match(metadata.version, /^\d+\.\d+\.\d+(?:-alpha\.\d+)?$/);
  const tarball = join(scratch, pkg.filename);
  const checksum = () => 'sha512-' + createHash('sha512').update(readFileSync(tarball)).digest('base64');
  assert.equal(pkg.integrity, checksum());
  // Run both checks on the same archive.
  // npm 11 may wrap its JSON response in a package-name key.
  const preview = JSON.parse(run(scratch, [
    npm, 'publish', tarball, '--dry-run', '--offline', '--ignore-scripts', '--json',
    '--access=public', '--tag=' + channel, '--registry=https://registry.npmjs.org/',
  ]));
  const details = preview[metadata.name] ?? preview;
  for (const key of ['name', 'version', 'integrity', 'size', 'entryCount', 'shasum']) {
    assert.equal(details[key], pkg[key], 'npm publish preview differs for ' + key);
  }
  assert.equal(checksum(), pkg.integrity);
  console.log('Verified npm dry run for ' + pkg.id + ' with the same SHA-512 as the offline archive.');
  const files = new Set(pkg.files.map(f => f.path));
  for (const path of ['bin/n27.mjs', 'src/cli/main.mjs', 'src/cli/runtime.mjs', 'src/cli/reuse.mjs',
    'src/audit/scan-html.mjs', 'src/runtime-inputs.mjs', 'skills/n27/SKILL.md', 'skills/n27/agents/openai.yaml', 'src/cli/skill.mjs', 'src/engine/isolated-environment.mjs', 'src/scan.mjs', 'src/index.mjs', 'src/index.d.mts', 'node_modules/pnpm/bin/pnpm.cjs', 'node_modules/pnpm/LICENSE', 'LICENSE']) {
    assert(files.has(path), 'Missing ' + path);
  }
  const allowed = [
    /^(README|CHANGELOG|CONTRIBUTING|SECURITY)\.md$|^(LICENSE|package\.json|n27\.cmd)$/,
    /^src\/[\w/-]+\.(?:mjs|d\.mts)$/, /^(?:bin\/n27|scripts\/quick-demo)\.mjs$/,
    /^skills\/n27\/(?:SKILL\.md|agents\/openai\.yaml)$/,
    /^docs\/(?:[\w-]+\/)*[\w-]+(?:\.[\w-]+)*\.(?:md|svg|png)$/, /^bench\/windows-baseline\.md$/,
    /^\.github\/ISSUE_TEMPLATE\/(?:config|bug_report|feature_request)\.yml$/,
  ];
  for (const path of files) {
    assert.doesNotMatch(path, /(^|\/)(?:\.git|\.env(?:\..*)?|\.npmrc|\.n27-migration[^/]*|\.test-tmp-[^/]*)(\/|$)/);
    assert.doesNotMatch(path, /^(?:dist|test|coverage|site|_site|\.github\/workflows)\//);
    assert(!path.includes('\\') && !path.split('/').some(part => !part || part === '..' || part === '.'));
    if (path.startsWith('node_modules/pnpm/')) continue;
    assert(allowed.some(pattern => pattern.test(path)), 'Unexpected file in the CLI package');
    if (!path.endsWith('.png')) {
      const body = readFileSync(join(source, path), 'utf8');
      if (/(?:\b[A-Za-z]:[\\/]Users[\\/]|\/(?:Users|home)\/[^/\s]+\/|\bnpm_[a-zA-Z0-9]{32,}|\bgh[pousr]_[a-zA-Z0-9]{30,}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/.test(body)) {
        throw new Error('Check the CLI package for local paths or credentials before release.');
      }
    }
  }
  mkdirSync(consumer);
  mkdirSync(testApp);
  writeFileSync(join(consumer, 'package.json'), '{"name":"n27-consumer","private":true}');
  writeFileSync(join(testApp, 'package.json'), '{"name":"n27-test-app","private":true}');
  run(consumer, [npm, 'install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', join(scratch, pkg.filename)]);
  const installation = join(consumer, 'node_modules', '@9527si', 'n27');
  // A link may exist in the checkout but be absent from the published tarball.
  for (const name of files) {
    if (!/^(?:docs\/.*|README|CHANGELOG|CONTRIBUTING|SECURITY)\.md$/.test(name)) continue;
    const body = readFileSync(join(installation, name), 'utf8');
    for (const [, url] of body.matchAll(/(?:\]\(|src=")([^\s)"]+)/g)) {
      if (url.includes('://') || url.startsWith('#')) continue;
      const target = posix.join(posix.dirname(name), url.split('#')[0]);
      const available = files.has(target) || pkg.files.some(f => f.path.startsWith(target + '/'));
      assert(available, name + ' links to a missing package file: ' + target);
    }
  }
  const entry = join(installation, 'bin', 'n27.mjs');
  const bundled = JSON.parse(readFileSync(join(installation, 'node_modules', 'pnpm', 'package.json'), 'utf8'));
  assert.equal(bundled.version, metadata.dependencies.pnpm);
  assert.equal(run(testApp, [entry, '--version']), metadata.version);
  checkSkill(scratch, entry, metadata.version);
  checkReinstall(scratch, process.execPath, [entry]);
  run(testApp, [entry, 'install', '--offline']);
  run(testApp, [entry, 'install', '--offline', '--frozen-lockfile']);
  const report = JSON.parse(run(testApp, [entry, 'audit', '--json', '--links-only', '--redact']));
  assert.equal(report.projects[0].root, 'project-1');
  assert.equal(report.sameVolumeDuplicateBytes, null);
  const html = run(testApp, [entry, 'audit', '--html', '--top', '3', '--package', 'private-sample']);
  assert.match(html, /^<!doctype html>[^]+<\/html>$/);
  assert.match(html, /project-1/);
  assert.doesNotMatch(html, /private-sample|sample app|<script|n27-package-/);
  const consumerCheck = [
    "import { audit, backups, doctor, scan } from '@9527si/n27'",
    "const roots = ['../sample app']",
    "if ((await backups(roots[0], { compare: true })).comparisonIssue !== 'no-originals') throw Error('Unexpected backup state')",
    "if (doctor(roots).blocked) throw Error('Unexpected project blocker')",
    "const totals = await audit(roots, { linksOnly: true, redact: true })",
    "const folder = await scan(roots[0], { mode: 'measure', summary: true })",
    "if (folder.partial || folder.installed !== 1 || folder.summary.discovered !== 1 || folder.projects.length || folder.totals.uniqueFileBytes !== totals.uniqueFileBytes) throw Error('Unexpected folder scan')",
    "console.log(JSON.stringify(totals))",
  ].join(';');
  const api = JSON.parse(run(consumer, ['--input-type=module', '-e', consumerCheck]));
  assert.deepEqual(api, report);
  if (process.argv[2] === '--export') {
    // Keep the GitHub asset name stable and publish these exact bytes to npm.
    exportAssets(source, metadata.version, [['n27-' + metadata.version + '.tgz', tarball]]);
  }
  console.log(pkg.filename + ' installed and ran offline with bundled pnpm ' + bundled.version + '.');
} finally {
  cleanup();
}
