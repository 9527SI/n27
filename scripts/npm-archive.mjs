import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { fetchAsset } from './download-asset.mjs';

const sha256 = data => createHash('sha256').update(data).digest('hex');
const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');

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

// Check propagation in a read-only job. Retrying this job never uploads a second copy.
export async function verifyRegistry({ version, channel }, data, { request = fetch, pause = delay } = {}) {
  const expected = 'sha512-' + createHash('sha512').update(data).digest('base64');
  for (let attempt = 0; attempt < 41; attempt++) {
    if (attempt) await pause(15000);
    let info;
    try {
      const res = await request('https://registry.npmjs.org/@9527si%2fn27', {
        redirect: 'error', signal: AbortSignal.timeout(12000), headers: { 'cache-control': 'no-cache' },
      });
      if (!res.ok) {
        await res.body?.cancel();
        if (res.status === 404 || res.status === 429 || res.status >= 500) continue;
        throw new Error('Unexpected npm registry status ' + res.status);
      }
      info = await res.json();
    } catch (error) {
      if (error.name === 'TimeoutError' || error instanceof TypeError) continue;
      throw error;
    }
    const pkg = info.versions?.[version];
    if (!pkg) continue;
    assert.equal(pkg.name, '@9527si/n27');
    assert.equal(pkg.version, version);
    assert.equal(pkg.dist.integrity, expected);
    if (info['dist-tags']?.[channel] === version) return;
  }
  throw new Error('Registry propagation pending. Check npm and retry only the read-only registry job.');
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
    const data = await stableArchive(version, event.release.assets);
    mkdirSync(work, { mode: 0o700 });
    writeFileSync(target, data, { flag: 'wx', mode: 0o600 });
    appendFileSync(GITHUB_OUTPUT, 'channel=' + channel + '\n');
    console.log('Verified the GitHub archive for ' + version, sha256(data));
  } else if (process.argv[2] === 'registry') {
    await verifyRegistry(plan, readFileSync(target));
    console.log('Verified public package integrity and channel for ' + version);
  } else {
    assert.equal(process.argv[2], 'check');
    const preview = JSON.parse(readFileSync(join(work, 'preview.json'), 'utf8'));
    const integrity = checkPreview(preview, version, readFileSync(target));
    console.log('@9527si/n27@' + version, integrity);
  }
}
