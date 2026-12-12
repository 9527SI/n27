import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { checkedArchive, checkPreview, publication, stableArchive } from '../../scripts/npm-archive.mjs';
import { releaseFiles } from '../../scripts/release-files.mjs';

const version = '0.1.0-alpha.19';
const files = releaseFiles(version);
const archive = Buffer.from('verified archive');
const hash = data => createHash('sha256').update(data).digest('hex');
const payload = name => name.endsWith('.tgz') ? archive : Buffer.from(name);
const sums = Buffer.from(files.map(name => hash(payload(name)) + '  ' + name + '\n').join(''));
const release = { version, inspect: hash(payload(files[0])) };
const base = 'https://github.com/9527SI/n27/releases/';
const guide = '### [' + version + '](' + base + 'tag/v' + version + ')\n' +
  [...files, 'SHA256SUMS'].map(name => {
    const digest = hash(name === 'SHA256SUMS' ? sums : payload(name));
    return '| [asset](' + base + 'download/v' + version + '/' + name + ') | `' + digest + '` |';
  }).join('\n');

test('npm publication selects the verified GitHub version and exactly one CLI archive', async () => {
  const calls = [];
  const download = async (tag, name) => {
    calls.push([tag, name]);
    return name === 'SHA256SUMS' ? sums : archive;
  };
  const result = await checkedArchive(version, guide, release, download);
  assert.deepEqual(result, archive);
  assert.deepEqual(calls, [[version, 'SHA256SUMS'], [version, 'n27-' + version + '.tgz']]);
});

test('publication refuses stale inputs, altered checksums and changed archives', async () => {
  let calls = 0;
  const wrong = async () => { calls++; return Buffer.from('other data'); };
  for (const v of ['latest', '0.1.0-alpha.18', version + '\n', '../' + version]) {
    await assert.rejects(checkedArchive(v, guide, release, wrong));
  }
  await assert.rejects(checkedArchive(version, guide.replace(hash(archive), hash(sums)), release, wrong));
  assert.equal(calls, 0);
  await assert.rejects(checkedArchive(version, guide, release, wrong), /checksums/);
  assert.equal(calls, 1);
  await assert.rejects(checkedArchive(version, guide, release, async (_, name) =>
    name === 'SHA256SUMS' ? sums : Buffer.from('changed')), /differs/);
});

test('both npm preview formats must identify the same public package and bytes', () => {
  const pkg = {
    name: '@9527si/n27', version, bundled: ['pnpm'], size: archive.length,
    integrity: 'sha512-' + createHash('sha512').update(archive).digest('base64'),
  };
  for (const preview of [pkg, { [pkg.name]: pkg }]) {
    assert.equal(checkPreview(preview, version, archive), pkg.integrity);
  }
  for (const change of [{ name: 'n27' }, { version: '1.0.0' }, { size: 0 }, { bundled: [] }, { integrity: '' }]) {
    assert.throws(() => checkPreview({ ...pkg, ...change }, version, archive));
  }
});

const metadata = {
  name: '@9527si/n27', version: '1.2.3',
  repository: { url: 'git+https://github.com/9527SI/n27.git' },
  publishConfig: { registry: 'https://registry.npmjs.org/', tag: 'latest', access: 'public' },
};
const env = { GITHUB_REPOSITORY: '9527SI/n27', GITHUB_EVENT_NAME: 'release', GITHUB_REF: 'refs/tags/v1.2.3' };
const stable = { action: 'published', release: { tag_name: 'v1.2.3', draft: false, prerelease: false } };

test('only published stable tags matching the project can reach latest', () => {
  assert.deepEqual(publication(env, stable, metadata), { version: '1.2.3', channel: 'latest' });
  for (const override of [{ draft: true }, { prerelease: true }, { tag_name: 'v1.2.4' }]) {
    assert.throws(() => publication(env, { ...stable, release: { ...stable.release, ...override } }, metadata));
  }
  for (const override of [{ GITHUB_EVENT_NAME: 'push' }, { GITHUB_EVENT_NAME: 'pull_request' },
    { GITHUB_REPOSITORY: 'fork/n27' }, { GITHUB_REF: 'refs/heads/main' }]) {
    assert.throws(() => publication({ ...env, ...override }, stable, metadata));
  }
  for (const v of ['1.02.3', '1.2.3-rc.1', '0.1.0-alpha.19', 'latest', '../1.2.3']) {
    assert.throws(() => releaseFiles(v).length && publication(
      { ...env, GITHUB_REF: 'refs/tags/v' + v },
      { ...stable, release: { ...stable.release, tag_name: 'v' + v } }, { ...metadata, version: v }));
  }
  assert.throws(() => publication(env, { ...stable, action: 'edited' }, metadata));
  assert.throws(() => publication(env, stable, { ...metadata, name: 'another' }));
});

test('the one-time manual route is limited to the verified scoped bootstrap', () => {
  const manual = { ...env, GITHUB_REF: 'refs/heads/main', GITHUB_EVENT_NAME: 'workflow_dispatch' };
  const bootstrap = { ...metadata, version, publishConfig: { ...metadata.publishConfig, tag: 'alpha' } };
  assert.deepEqual(publication(manual, {}, bootstrap), { version, channel: 'alpha' });
  assert.throws(() => publication(manual, {}, metadata));
  assert.throws(() => publication(manual, {}, { ...bootstrap, version: '0.1.0-alpha.20' }));
  assert.throws(() => publication({ ...manual, GITHUB_REF: env.GITHUB_REF }, {}, bootstrap));
});

test('a stable archive must match both published assets and the unique checksum row', async () => {
  const v = '1.2.3', file = 'n27-' + v + '.tgz';
  assert(releaseFiles(v).includes(file));
  const row = Buffer.from(hash(archive) + '  ' + file + '\n');
  const input = (name, bytes) => ({ name, state: 'uploaded', digest: 'sha256:' + hash(bytes) });
  const assets = [input(file, archive), input('SHA256SUMS', row)];
  const download = async (_, name) => name === file ? archive : row;
  assert.deepEqual(await stableArchive(v, assets, download), archive);
  await assert.rejects(stableArchive(v, assets.slice(0, 1), download));
  await assert.rejects(stableArchive(v, assets, async () => row), /changed/);
  const twice = Buffer.concat([row, row]);
  await assert.rejects(stableArchive(v, [assets[0], input('SHA256SUMS', twice)],
    async (_, name) => name === file ? archive : twice));
});

test('only the npm publish job can request a short-lived identity', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/npm.yml', import.meta.url), 'utf8');
  assert.match(workflow, /release:\s+types: \[published\]/);
  assert.match(workflow, /!github\.event\.release\.draft && !github\.event\.release\.prerelease/);
  assert.match(workflow, /type: boolean\s+default: false/);
  assert.doesNotMatch(workflow, /\b(?:pull_request|push|workflow_run|secrets|NODE_AUTH_TOKEN|NPM_TOKEN)\b/);
  assert.equal(workflow.match(/id-token: write/g)?.length, 1);
  const [before, publish] = workflow.split('\n  publish:\n');
  assert(!before.includes('id-token:'));
  assert.match(before, /npm publish .* --dry-run --offline --ignore-scripts/);
  assert.match(publish, /needs: verify\s+if: github\.event_name == 'release' \|\| inputs\.publish/);
  assert.match(publish, /node scripts\/npm-archive\.mjs fetch/);
  assert.match(publish, /npm publish \.\/n27\.tgz --ignore-scripts --access public --tag "\$CHANNEL" --registry=https:\/\/registry\.npmjs\.org\//);
});
