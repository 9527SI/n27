import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { constants, copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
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
      npm_config_offline: 'true', npm_config_audit: 'false', npm_config_fund: 'false',
    },
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return result.stdout.trim();
}

try {
  const [pkg] = JSON.parse(run(source, [npm, 'pack', '--json', '--ignore-scripts', '--offline', '--pack-destination', scratch]));
  assert.equal(pkg.filename, 'n27-' + metadata.version + '.tgz');
  assert.deepEqual(pkg.bundled, ['pnpm']);
  const files = new Set(pkg.files.map(f => f.path));
  for (const path of ['bin/n27.mjs', 'src/cli/main.mjs', 'src/cli/runtime.mjs',
    'src/runtime-inputs.mjs', 'skills/n27/SKILL.md', 'skills/n27/agents/openai.yaml', 'src/cli/skill.mjs', 'src/engine/isolated-environment.mjs', 'src/index.mjs', 'src/index.d.mts', 'node_modules/pnpm/bin/pnpm.cjs', 'node_modules/pnpm/LICENSE', 'LICENSE']) {
    assert(files.has(path), 'Missing ' + path);
  }
  for (const path of files) {
    assert.doesNotMatch(path, /(^|\/)(?:\.git|\.env(?:\..*)?|\.npmrc|\.n27-migration[^/]*|\.test-tmp-[^/]*)(\/|$)/);
    assert.doesNotMatch(path, /^(?:dist|test|coverage|site|_site|\.github\/workflows)\//);
  }
  mkdirSync(consumer);
  mkdirSync(testApp);
  writeFileSync(join(consumer, 'package.json'), '{"name":"n27-consumer","private":true}');
  writeFileSync(join(testApp, 'package.json'), '{"name":"n27-test-app","private":true}');
  run(consumer, [npm, 'install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', join(scratch, pkg.filename)]);
  const installation = join(consumer, 'node_modules', 'n27');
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
    "import { audit, backups, doctor } from 'n27'",
    "const roots = ['../sample app']",
    "if ((await backups(roots[0], { compare: true })).comparisonIssue !== 'no-originals') throw Error('Unexpected backup state')",
    "if (doctor(roots).blocked) throw Error('Unexpected project blocker')",
    "console.log(JSON.stringify(await audit(roots, { linksOnly: true, redact: true })))",
  ].join(';');
  const api = JSON.parse(run(consumer, ['--input-type=module', '-e', consumerCheck]));
  assert.deepEqual(api, report);
  if (process.argv[2] === '--export') {
    const output = join(source, 'dist');
    mkdirSync(output, { recursive: true });
    copyFileSync(join(scratch, pkg.filename), join(output, pkg.filename), constants.COPYFILE_EXCL);
  }
  console.log(pkg.filename + ' installed and ran offline with bundled pnpm ' + bundled.version + '.');
} finally {
  cleanup();
}
