import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { checkPreview, publication, stableArchive, verifyRegistry } from '../../scripts/npm-archive.mjs';
import { releaseFiles } from '../../scripts/release-files.mjs';

const version = '1.2.3';
const archive = Buffer.from('verified archive');
const hash = data => createHash('sha256').update(data).digest('hex');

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

test('manual runs cannot publish a stable release or a preview', () => {
  const manual = { ...env, GITHUB_EVENT_NAME: 'workflow_dispatch' };
  assert.throws(() => publication(manual, stable, metadata));
  const preview = { ...metadata, version: '0.1.0-alpha.19', publishConfig: { ...metadata.publishConfig, tag: 'alpha' } };
  assert.throws(() => publication({ ...manual, GITHUB_REF: 'refs/heads/main' }, {}, preview));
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
  await assert.rejects(stableArchive(v, [...assets, assets[0]], download), /ambiguous/);
  await assert.rejects(stableArchive(v, [assets[0], { ...assets[1], state: 'new' }], download), /Missing/);
  await assert.rejects(stableArchive(v, assets, async () => archive), /changed/);
  await assert.rejects(stableArchive(v, assets, async () => row), /changed/);
  const twice = Buffer.concat([row, row]);
  await assert.rejects(stableArchive(v, [assets[0], input('SHA256SUMS', twice)],
    async (_, name) => name === file ? archive : twice));
});

test('public checks tolerate stale npm metadata and transient failures, but reject other bytes', async () => {
  const plan = { version, channel: 'latest' };
  const integrity = 'sha512-' + createHash('sha512').update(archive).digest('base64');
  const doc = (tag, digest = integrity) => Response.json({
    'dist-tags': { latest: tag },
    versions: { [version]: { version, name: metadata.name, dist: { integrity: digest } } },
  });
  let waits = 0;
  const pause = async () => { waits++; };
  const request = async () => {
    if (!waits) throw new DOMException('Timed out', 'TimeoutError');
    if (waits < 4) return new Response(null, { status: [0, 404, 429, 503][waits] });
    if (waits < 8) return Response.json({ versions: {} });
    return doc(waits > 20 ? version : '1.2.2');
  };
  await verifyRegistry(plan, archive, { request, pause });
  assert.equal(waits, 21);
  await assert.rejects(verifyRegistry(plan, archive, { request: async () => doc(version, 'wrong'), pause }));
  await assert.rejects(verifyRegistry(plan, archive, { request: async () => new Response(null, { status: 403 }), pause }), /403/);
  assert.equal(waits, 21);
  await assert.rejects(verifyRegistry(plan, archive, { request: async () => doc('1.2.2'), pause }), /propagation/);
  assert.equal(waits, 61);
});

test('only the npm publish job can request a short-lived identity', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/npm.yml', import.meta.url), 'utf8');
  assert.match(workflow, /release:\s+types: \[published\]/);
  assert.match(workflow, /!github\.event\.release\.draft && !github\.event\.release\.prerelease/);
  assert.doesNotMatch(workflow, /workflow_dispatch|inputs\.|workflow_call/);
  assert.doesNotMatch(workflow, /\b(?:pull_request|push|workflow_run|secrets|NODE_AUTH_TOKEN|NPM_TOKEN)\b/);
  assert.equal(workflow.match(/id-token: write/g)?.length, 1);
  const [before, publish, registry] = workflow.split(/\n  (?:publish|registry):\n/);
  assert.match(registry, /needs: publish/);
  assert.match(registry, /node scripts\/npm-archive\.mjs registry/);
  assert.doesNotMatch(registry, /id-token:|npm publish/);
  assert(!before.includes('id-token:'));
  assert.match(before, /npm publish .* --dry-run --offline --ignore-scripts/);
  assert.match(publish, /needs: verify\s+if: github\.event_name == 'release'\s+permissions:/);
  assert.match(publish, /node scripts\/npm-archive\.mjs fetch/);
  assert.match(publish, /npm publish \.\/n27\.tgz --ignore-scripts --access public --tag "\$CHANNEL" --registry=https:\/\/registry\.npmjs\.org\//);
});
