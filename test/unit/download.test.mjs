import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fetchAsset } from '../../scripts/download-asset.mjs';

const version = '0.1.0-alpha.4';
const name = 'n27-' + version + '.tgz';
const chunk = 512 * 1024;
const silent = { warn: () => {}, pause: async () => {} };
const redirect = url => new Response(null, { status: 302, headers: { location: url } });
const target = 'https://release-assets.githubusercontent.com/assets/file?sample=private';

test('public downloads accept full responses through validated HTTPS redirects', async () => {
  const seen = [];
  const fetchImpl = async (url, init) => {
    seen.push(url.host);
    assert.equal(init.redirect, 'manual');
    assert.equal(init.headers.Range, undefined);
    return url.host === 'github.com' ? redirect(target) : new Response('archive', { headers: { 'content-length': '7' } });
  };
  const bytes = await fetchAsset(version, name, { ...silent, fetchImpl });
  assert.equal(bytes.toString(), 'archive');
  assert.deepEqual(seen, ['github.com', 'release-assets.githubusercontent.com']);
});

test('partial downloads recover transient failures and validate every range before combining bytes', async () => {
  const data = Buffer.alloc(3 * chunk + 257);
  for (let i = 0; i < data.length; i++) data[i] = i % 251;
  const starts = [], warnings = [];
  let retry = true;
  const fetchImpl = async (url, { headers }) => {
    if (!headers.Range) throw new Error('Network interruption ' + target);
    if (url.host === 'github.com') return redirect(target);
    const [, start, end] = /^bytes=(\d+)-(\d+)$/.exec(headers.Range).map(Number);
    starts.push(start);
    if (start === chunk && retry) {
      retry = false;
      return new Response(null, { status: 503 });
    }
    const final = Math.min(data.length - 1, end);
    return new Response(data.subarray(start, final + 1), {
      status: 206, headers: { 'content-range': 'bytes ' + start + '-' + final + '/' + data.length },
    });
  };
  const bytes = await fetchAsset(version, name, { ...silent, fetchImpl, warn: msg => warnings.push(msg) });
  assert.deepEqual(bytes, data);
  assert.deepEqual(starts.sort((a, b) => a - b), [0, chunk, chunk, 2 * chunk, 3 * chunk]);
  assert.equal(warnings.length, 1);
  assert.doesNotMatch(warnings.join(''), /private|https:/);
});

test('download failures never follow foreign redirects, expose signed URLs or accept bad ranges', async () => {
  for (const location of ['http://github.com/file', 'https://elsewhere.invalid/', 'https://github.com:444/file',
    'https://github.com.example.invalid/file', 'https://private@github.com/file']) {
    const seen = new Set(), warnings = [];
    const fetchImpl = async url => {
      seen.add(url.href);
      return redirect(location + '?private');
    };
    await assert.rejects(fetchAsset(version, name, { ...silent, fetchImpl, warn: msg => warnings.push(msg) }),
      e => e.message.includes('Cannot verify') && !e.message.includes('private'));
    assert.equal(seen.size, 1);
    assert.doesNotMatch(warnings.join(''), /private|https:/);
  }
  const mock = fetchImpl => fetchAsset(version, name, { ...silent, fetchImpl });
  for (const invalid of ['bytes 1-3/4', 'bytes 0-2/4', 'bytes 0-3/4', 'bytes 0-2/20000000', 'bytes 0-2/*']) {
    await assert.rejects(mock(async () => new Response('bad', {
      status: 206, headers: { 'content-range': invalid },
    })), /Cannot verify/);
  }
  for (const length of ['8', '99999999']) {
    await assert.rejects(mock(async () => new Response('small', { headers: { 'content-length': length } })), /Cannot verify/);
  }
  await assert.rejects(fetchAsset(version, '../invalid', silent), /Invalid/);
});
