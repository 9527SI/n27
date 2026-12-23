import assert from 'node:assert/strict';
import test from 'node:test';
import { render } from '../../site/render.mjs';
import { verifySite } from '../../site/verify.mjs';

const root = 'https://9527si.github.io/n27/';
const files = render();
const types = {
  html: 'text/html', css: 'text/css', js: 'application/javascript', svg: 'image/svg+xml', xml: 'application/xml',
};

function serve(url, options) {
  assert(url.startsWith(root));
  assert.equal(options.credentials, 'omit');
  assert.equal(options.redirect, 'manual');
  assert.deepEqual(options.headers, { 'cache-control': 'no-cache' });
  assert(options.signal instanceof AbortSignal);
  const path = url.slice(root.length);
  const name = path.endsWith('/') || !path ? path + 'index.html' : path.split('?')[0];
  assert(files.has(name), path);
  if (name.endsWith('.js') || name.endsWith('.css')) {
    assert(files.get('index.html').includes('"./' + path + '"'));
    assert(files.get('zh-CN/index.html').includes('"../' + path + '"'));
  } else {
    assert(!path.includes('?') && !path.includes('index.html'));
  }
  const type = types[name.split('.').at(-1)];
  return new Response(files.get(name), { headers: { 'content-type': type + '; charset=utf-8' } });
}

test('the public check requests each canonical page and linked asset once, without credentials', async () => {
  const urls = new Set();
  const count = await verifySite({
    pause: assert.fail,
    request(url, options) {
      urls.add(url);
      const response = serve(url, options);
      if (url !== root + 'zh-CN/') return response;
      // A multibyte character can span two network chunks.
      const bytes = Buffer.from(files.get('zh-CN/index.html'));
      const split = bytes.findIndex(byte => byte >= 0xc0) + 1;
      return new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(bytes.subarray(0, split));
          controller.enqueue(bytes.subarray(split));
          controller.close();
        },
      }), { headers: response.headers });
    },
  });
  assert.equal(count, files.size);
  assert.equal(urls.size, count);
});

test('only missing, stale or temporarily unavailable files are retried', async () => {
  const calls = new Map();
  const pauses = [];
  const count = await verifySite({
    pause: ms => pauses.push(ms),
    request(url, options) {
      const response = serve(url, options);
      calls.set(url, (calls.get(url) ?? 0) + 1);
      if (url === root + 'copy.html' && calls.get(url) === 1) return new Response(null, { status: 404 });
      if (url === root) {
        if (calls.get(url) === 1) throw new DOMException('offline', 'TimeoutError');
        if (calls.get(url) === 2) return new Response('older revision', { headers: response.headers });
      }
      return response;
    },
  });
  assert.deepEqual([...calls.values()].sort(), [...Array(count - 2).fill(1), 2, 3]);
  assert.equal(pauses.length, 2);
  assert(pauses.every(ms => ms > 0));
});

test('redirects, incorrect MIME types and blocked homepages fail without following or retrying', async () => {
  for (const [headers, status, reason] of [
    [{ location: 'https://example.org/' }, 302, /unexpected HTTP 302/],
    [{ 'content-type': 'text/plain' }, 200, /wrong content type/],
    [{ 'content-type': 'text/html', 'x-robots-tag': 'googlebot: NOINDEX, follow' }, 200, /X-Robots-Tag/],
    [{ 'content-type': 'text/html', 'x-robots-tag': 'none' }, 200, /X-Robots-Tag/],
  ]) {
    await assert.rejects(verifySite({
      pause: assert.fail,
      request: (url, options) => url === root + 'zh-CN/'
        ? new Response(files.get('zh-CN/index.html'), { status, headers }) : serve(url, options),
    }), reason);
  }
});

test('persistent byte mismatches fail within a bounded window without exposing response data', async () => {
  let elapsed = 0;
  await assert.rejects(verifySite({
    pause(ms) { elapsed += ms; },
    request(url, options) {
      const response = serve(url, options);
      if (url === root + 'sitemap.xml') return new Response(files.get('sitemap.xml').slice(0, -1), response);
      if (url === root + 'zh-CN/hardlink.html') {
        return new Response(files.get('zh-CN/hardlink.html') + 'unexpected payload', response);
      }
      return response;
    },
  }), error => {
    assert.match(error.message, /sitemap\.xml: incomplete response/);
    assert.match(error.message, /zh-CN\/hardlink\.html: content differs/);
    assert.doesNotMatch(error.message, /unexpected payload/);
    return true;
  });
  assert(elapsed >= 600000 && elapsed < 720000);
});
