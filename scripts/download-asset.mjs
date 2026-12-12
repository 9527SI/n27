import { setTimeout as delay } from 'node:timers/promises';

const hosts = new Set(['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com']);
const redirects = new Set([301, 302, 303, 307, 308]);
const maxBytes = 16 * 1024 * 1024;
const chunkSize = 512 * 1024;

function safeURL(url) {
  if (url.protocol !== 'https:' || !hosts.has(url.hostname) || url.port || url.username || url.password) {
    throw new Error('Unexpected asset location');
  }
  return url;
}

// Follow only GitHub asset redirects. Never log locations, headers, signed
// query strings or underlying network errors, including on timeout.
async function request(source, range, fetchImpl) {
  let url = safeURL(source);
  const signal = AbortSignal.timeout(45000);
  const headers = { 'Accept-Encoding': 'identity' };
  if (range) headers.Range = 'bytes=' + range.start + '-' + range.end;
  for (let hop = 0; hop <= 4; hop++) {
    const response = await fetchImpl(url, { redirect: 'manual', signal, headers });
    if (!redirects.has(response.status)) return { response, url };
    await response.body?.cancel();
    const location = response.headers.get('location');
    if (!location) throw new Error('Missing redirect URL');
    url = safeURL(new URL(location, url));
  }
  throw new Error('Too many redirects');
}

async function part(source, range, fetchImpl) {
  const { response, url } = await request(source, range, fetchImpl);
  try {
    const encoding = response.headers.get('content-encoding');
    if (encoding && encoding.toLowerCase() !== 'identity') throw new Error('Unexpected asset encoding');
    let total, length;
    if (response.status === 206 && range) {
      const match = /^bytes (\d+)-(\d+)\/(\d+)$/i.exec(response.headers.get('content-range') ?? '');
      if (!match) throw new Error('Missing range');
      const [, start, end, size] = match.map(Number);
      if (start !== range.start || end < start || end !== Math.min(range.end, size - 1) ||
          size > maxBytes || (range.total && range.total !== size)) throw new Error('Unexpected range');
      length = end - start + 1;
      total = size;
    } else if (response.status !== 200 || response.headers.has('content-range') ||
               (range?.start && !range.allowFull)) {
      throw new Error('Unexpected asset response');
    } else if (range?.total) {
      // A server can ignore Range. Only the first resume request may replace
      // the prefix, and only with a complete copy of the expected length.
      length = range.total;
    }
    const declared = response.headers.get('content-length');
    if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > maxBytes ||
        (length !== undefined && length !== Number(declared)))) throw new Error('Unexpected length');
    if (length === undefined && declared !== null) length = Number(declared);
    let received = 0, interrupted = false;
    const chunks = [];
    try {
      for await (const chunk of response.body) {
        received += chunk.byteLength;
        if (received > (length ?? maxBytes)) throw new Error('Asset too large');
        chunks.push(chunk);
      }
    } catch (error) {
      // Keep a prefix only for a length-delimited initial request or a
      // validated range. Never splice a partial 200 into a resumed file.
      if ((range && response.status !== 206) || !received || length === undefined || received >= length) throw error;
      interrupted = true;
    }
    if (!received || (range && !interrupted && length !== undefined && received !== length)) throw new Error('Incomplete asset');
    return { bytes: Buffer.concat(chunks, received), total: total ?? length ?? received, url, interrupted };
  } finally {
    if (response.body && !response.body.locked) await response.body.cancel().catch(() => {});
  }
}

export async function fetchAsset(version, name, { fetchImpl = fetch, pause = delay, warn = console.warn } = {}) {
  if (!/^[0-9]+\.[0-9]+\.[0-9]+-alpha\.[0-9]+$/.test(version) ||
      !['SHA256SUMS', 'n27-' + version + '.tgz', 'n27-windows-' + version + '.zip',
        'n27-inspect-' + version + '.mjs'].includes(name)) {
    throw new Error('Invalid N27 release asset.');
  }
  const url = new URL('https://github.com/9527SI/n27/releases/download/v' + version + '/' + name);
  let first;
  try { first = await part(url, null, fetchImpl); }
  catch { warn('Full download failed for ' + name + '. Retrying in bounded ranges.'); }
  if (first && first.total === first.bytes.length) return first.bytes;
  if (first) warn('Resuming ' + name + ' at byte ' + first.bytes.length + '.');

  // Reuse the validated redirect only in memory for this asset. Go back
  // to the original release URL on a failed request, including expiry.
  let source = first?.url ?? url;

  async function retry(start, total, allowFull = false) {
    let end = Math.min(start + chunkSize, total ?? maxBytes) - 1;
    const pieces = [];
    for (let attempt = 1; attempt <= 3; attempt++) {
      const current = source;
      try {
        const partResult = await part(current, { start, end, total, allowFull }, fetchImpl);
        if (source === current) source = partResult.url;
        if (!partResult.interrupted) {
          if (pieces.length) partResult.bytes = Buffer.concat([...pieces, partResult.bytes]);
          return partResult;
        }
        // The range was validated before reading. Resume its exact missing
        // suffix and pin the asset size even if the first request failed.
        pieces.push(partResult.bytes);
        total = partResult.total;
        end = Math.min(end, total - 1);
        start += partResult.bytes.length;
        allowFull = false;
      } catch {
        if (source === current) source = url;
      }
      if (attempt === 3) throw new Error('Cannot verify download of ' + name + ' at byte ' + start);
      await pause(1000 * attempt);
    }
  }

  const prefix = first?.bytes;
  first = await retry(prefix?.length ?? 0, first?.total, true);
  if (first.total === first.bytes.length) return first.bytes;
  const result = Buffer.alloc(first.total);
  let offset = prefix?.copy(result) ?? 0;
  offset += first.bytes.copy(result, offset);
  // Keep at most two requests in flight. One slow range need not delay
  // unrelated ranges. Always join both readers before returning or failing.
  let failure;
  async function reader() {
    while (!failure && offset < first.total) {
      const start = offset;
      offset += chunkSize;
      try {
        const segment = await retry(start, first.total);
        segment.bytes.copy(result, start);
      } catch (error) {
        failure ??= error;
      }
    }
  }
  await Promise.all([reader(), reader()]);
  if (failure) throw failure;
  return result;
}
