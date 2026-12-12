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

function interrupted(prefix, length) {
  let first = true;
  return new Response(new ReadableStream({
    pull(controller) {
      if (first) {
        first = false;
        controller.enqueue(prefix);
      } else controller.error(new Error('Disconnected from ' + target));
    },
  }), { headers: length === undefined ? {} : { 'content-length': String(length) } });
}

test('resume from the first missing byte, reuse the asset redirect and refresh an expired response', async () => {
  const data = Buffer.alloc(2 * chunk + 11);
  for (let i = 0; i < data.length; i++) data[i] = i % 251;
  const prefix = 32771;
  const starts = [], messages = [];
  let redirects = 0;
  const fetchImpl = async (url, { headers }) => {
    if (url.host === 'github.com') return redirect(target + ++redirects);
    if (!headers.Range) return interrupted(data.subarray(0, prefix), data.length);
    const [, start, end] = /bytes=(\d+)-(\d+)/.exec(headers.Range).map(Number);
    starts.push(start);
    if (start === prefix + chunk && url.href === target + '1') return new Response(null, { status: 403 });
    return new Response(data.subarray(start, end + 1), {
      status: 206, headers: { 'content-range': 'bytes ' + start + '-' + end + '/' + data.length },
    });
  };
  const result = await fetchAsset(version, name, { ...silent, fetchImpl, warn: m => messages.push(m) });
  assert.deepEqual(result, data);
  assert.equal(redirects, 2);
  assert.deepEqual(starts.sort((a, b) => a - b), [prefix, prefix + chunk, prefix + chunk]);
  assert.match(messages.join(''), /Resuming.*32771/);
  assert.doesNotMatch(messages.join(''), /private|https:|Disconnected/);
});

test('if the host ignores Range, replace the prefix with one complete response of the original size', async () => {
  const data = Buffer.alloc(2 * chunk + 37, 5);
  const seen = [];
  const fetchImpl = async (url, { headers }) => {
    seen.push(headers.Range);
    if (!headers.Range) return interrupted(Buffer.from('bad'), data.length);
    return new Response(data);
  };
  assert.deepEqual(await fetchAsset(version, name, { ...silent, fetchImpl }), data);
  assert.deepEqual(seen, [undefined, 'bytes=3-' + (chunk + 2)]);
});

test('an interrupted transfer without a length starts over and inconsistent tails never count as complete', async () => {
  const data = Buffer.from('abcde');
  const prefix = data.subarray(0, 2);
  const retry = async (url, { headers }) => {
    if (!headers.Range) return interrupted(prefix);
    assert.equal(headers.Range, 'bytes=0-' + (chunk - 1));
    return new Response(data, { status: 206, headers: { 'content-range': 'bytes 0-4/5' } });
  };
  assert.deepEqual(await fetchAsset(version, name, { ...silent, fetchImpl: retry }), data);
  for (const invalid of [
    () => new Response('cde'),
    () => new Response('abcde', { headers: { 'content-length': '4' } }),
    () => new Response('abcde', { headers: { 'content-range': 'bytes 0-4/5' } }),
    () => new Response('abcdef'),
    () => new Response('cde', { status: 206, headers: { 'content-range': 'bytes 2-4/6' } }),
    () => new Response('cde', { status: 206, headers: { 'content-range': 'bytes 2-4/5', 'content-encoding': 'gzip' } }),
    () => new Response('cd', { status: 206, headers: { 'content-range': 'bytes 2-4/5' } }),
    () => redirect('https://other.invalid/?private'),
  ]) {
    const fetchImpl = async (url, { headers }) => {
      if (!headers.Range) return interrupted(prefix, data.length);
      assert.equal(headers.Range, 'bytes=2-4');
      return invalid();
    };
    await assert.rejects(fetchAsset(version, name, { ...silent, fetchImpl }),
      e => /Cannot verify.*byte 2/.test(e.message) && !e.message.includes('private'));
  }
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
