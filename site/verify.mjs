import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { homepage } from './page.mjs';
import { publicPath, render } from './render.mjs';

const types = {
  html: ['text/html'],
  css: ['text/css'],
  js: ['text/javascript', 'application/javascript'],
  svg: ['image/svg+xml'],
  xml: ['application/xml', 'text/xml'],
};

async function check(request, { url, name, expected }) {
  let response;
  try {
    response = await request(url, {
      credentials: 'omit', redirect: 'manual', signal: AbortSignal.timeout(12000),
      headers: { 'cache-control': 'no-cache' },
    });
    const { status, headers, body } = response;
    if (status !== 200) {
      if ([404, 408, 429].includes(status) || status >= 500) return 'HTTP ' + status;
      throw new Error(name + ': unexpected HTTP ' + status);
    }
    const type = headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    if (!types[name.split('.').at(-1)].includes(type)) throw new Error(name + ': wrong content type');
    if (name.endsWith('index.html') && /\b(noindex|none)\b/i.test(headers.get('x-robots-tag'))) {
      throw new Error(name + ': indexing restricted by X-Robots-Tag');
    }
    if (!body) return 'empty response';
    // Compare decoded bytes as they arrive. Stop on the first difference,
    // without buffering, logging or executing content from the network.
    let offset = 0;
    for await (const chunk of body) {
      if (!expected.subarray(offset, offset + chunk.length).equals(chunk)) return 'content differs';
      offset += chunk.length;
    }
    if (offset !== expected.length) return 'incomplete response';
  } catch (error) {
    if (error.name === 'TimeoutError' || error instanceof TypeError) return 'request failed';
    throw error;
  } finally {
    if (response && !response.bodyUsed) await response.body?.cancel();
  }
}

export async function verifySite({ request = fetch, pause = delay } = {}) {
  const files = render();
  const pending = new Map();
  for (const [name, content] of files) {
    const url = new URL(publicPath(name, content), homepage).href;
    if (!url.startsWith(homepage)) throw new Error('Unexpected Pages URL');
    pending.set(name, { name, url, expected: Buffer.from(content) });
  }
  // Pages can serve an older revision during propagation. Retry only missing
  // or stale responses, allowing for the ten-minute cache lifetime.
  for (const seconds of [0, 5, 15, 30, 60, 120, 180, 210]) {
    if (seconds) await pause(seconds * 1000);
    await Promise.all([...pending.values()].map(async file => {
      file.issue = await check(request, file);
      if (!file.issue) pending.delete(file.name);
    }));
    if (!pending.size) return files.size;
  }
  const failures = [...pending.values()].map(file => file.name + ': ' + file.issue);
  throw new Error('Pages verification failed. ' + failures.join(', '));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const count = await verifySite();
  console.log('Verified ' + count + ' public files against the local build at ' + homepage);
}
