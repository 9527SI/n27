import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { checkDownloads } from '../site/downloads.mjs';
import { fetchAsset } from './download-asset.mjs';

const sha256 = data => createHash('sha256').update(data).digest('hex');
const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');

// Publish only a complete release pinned by the default branch. Never accept
// an input URL or an unverified checksum file from the release itself.
export async function checkedArchive(version, guide, release, download = fetchAsset) {
  assert.match(version, /^\d+\.\d+\.\d+-alpha\.\d+$/);
  assert.equal(version, release.version, 'Select the latest verified release');
  const pin = checkDownloads(guide, release);
  assert.equal(pin.version, version);
  const sums = await download(version, 'SHA256SUMS');
  assert.equal(sha256(sums), pin.checksum, 'Unrecognized download checksums');
  const name = 'n27-' + version + '.tgz';
  const archive = await download(version, name);
  assert(sums.toString('utf8').split('\n').includes(sha256(archive) + '  ' + name),
    'The CLI package differs from the verified release');
  return archive;
}

export function checkPreview(preview, version, archive) {
  const name = '@9527si/n27';
  const pkg = preview[name] ?? preview;
  assert.equal(pkg.name, name);
  assert.equal(pkg.version, version);
  assert.equal(pkg.size, archive.length);
  assert.deepEqual(pkg.bundled, ['pnpm']);
  assert.equal(pkg.integrity, 'sha512-' + createHash('sha512').update(archive).digest('base64'));
  return pkg.integrity;
}

export function publication(env, event, pkg) {
  assert.equal(env.GITHUB_REPOSITORY, '9527SI/n27');
  assert.equal(pkg.name, '@9527si/n27');
  assert.equal(pkg.repository.url, 'git+https://github.com/9527SI/n27.git');
  assert.equal(pkg.publishConfig.registry, 'https://registry.npmjs.org/');
  assert.equal(pkg.publishConfig.access, 'public');
  const version = pkg.version;
  if (env.GITHUB_EVENT_NAME === 'workflow_dispatch') {
    assert.equal(env.GITHUB_REF, 'refs/heads/main');
    assert.equal(version, '0.1.0-alpha.19');
    assert.equal(pkg.publishConfig.tag, 'alpha');
    return { version, channel: 'alpha' };
  }
  assert.equal(env.GITHUB_EVENT_NAME, 'release');
  assert.equal(event.action, 'published');
  assert.equal(event.release.draft, false);
  assert.equal(event.release.prerelease, false);
  assert.match(version, /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/);
  assert.equal(env.GITHUB_REF, 'refs/tags/v' + version);
  assert.equal(event.release.tag_name, 'v' + version);
  assert.equal(pkg.publishConfig.tag, 'latest');
  return { version, channel: 'latest' };
}

export async function stableArchive(version, assets, download = fetchAsset) {
  const name = 'n27-' + version + '.tgz';
  async function get(file) {
    const matches = assets.filter(asset => asset.name === file && asset.state === 'uploaded');
    assert.equal(matches.length, 1, 'Missing or ambiguous release asset');
    const data = await download(version, file);
    assert.equal('sha256:' + sha256(data), matches[0].digest, 'Asset changed after publication');
    return data;
  }
  const sums = await get('SHA256SUMS');
  const archive = await get(name);
  const rows = sums.toString('utf8').split(/\r?\n/).filter(row => row.endsWith('  ' + name));
  assert.deepEqual(rows, [sha256(archive) + '  ' + name]);
  return archive;
}

async function verifyRegistry({ version, channel }, data) {
  const expected = 'sha512-' + createHash('sha512').update(data).digest('base64');
  for (let i = 0; i < 8; i++) {
    const res = await fetch('https://registry.npmjs.org/@9527si%2fn27', {
      redirect: 'error', signal: AbortSignal.timeout(15000), headers: { 'cache-control': 'no-cache' },
    });
    if (res.ok) {
      const info = await res.json();
      const pkg = info.versions?.[version];
      if (pkg) {
        assert.equal(pkg.name, '@9527si/n27');
        assert.equal(pkg.dist.integrity, expected);
        if (info['dist-tags']?.[channel] === version) {
          console.log('Verified public package integrity and channel for ' + version);
          return;
        }
      }
    } else {
      await res.body?.cancel();
    }
    await delay(4000);
  }
  throw new Error('Check the public npm version and channel before retrying publication.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { RUNNER_TEMP, GITHUB_EVENT_PATH, GITHUB_OUTPUT } = process.env;
  assert(isAbsolute(RUNNER_TEMP));
  const event = JSON.parse(readFileSync(GITHUB_EVENT_PATH, 'utf8'));
  const plan = publication(process.env, event, JSON.parse(read('../package.json')));
  const { version, channel } = plan;
  const work = join(RUNNER_TEMP, 'n27-publication');
  const target = join(work, 'n27.tgz');
  if (process.argv[2] === 'fetch') {
    const data = channel === 'alpha'
      ? await checkedArchive(version, read('../docs/releases.md'), JSON.parse(read('../site/release.json')))
      : await stableArchive(version, event.release.assets);
    mkdirSync(work, { mode: 0o700 });
    writeFileSync(target, data, { flag: 'wx', mode: 0o600 });
    appendFileSync(GITHUB_OUTPUT, 'channel=' + channel + '\n');
    console.log('Verified the GitHub archive for ' + version, sha256(data));
  } else if (process.argv[2] === 'registry') {
    await verifyRegistry(plan, readFileSync(target));
  } else {
    assert.equal(process.argv[2], 'check');
    const preview = JSON.parse(readFileSync(join(work, 'preview.json'), 'utf8'));
    const integrity = checkPreview(preview, version, readFileSync(target));
    console.log('@9527si/n27@' + version, integrity);
  }
}
