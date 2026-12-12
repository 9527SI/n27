import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';

const stats = { bigint: true };

function checkSnapshot(file, stat) {
  if (!stat.isFile() || stat.dev !== file.dev || stat.ino !== file.ino ||
      stat.size !== file.size || stat.mtimeNs !== file.mtimeNs || stat.ctimeNs !== file.ctimeNs) {
    throw new Error('File changed during audit: ' + file.path + '. Stop installs and rerun.');
  }
}

// A fully hashed project file can also appear at its store address. Check
// that the store name still refers to the same unchanged file at report time.
export async function recheckFile(file, signal) {
  signal?.throwIfAborted();
  checkSnapshot(file, await lstat(file.path, stats));
  signal?.throwIfAborted();
}

export function digest(file, buffer, signal, { address, progress } = {}) {
  return hashBytes(file, buffer, file.size, signal, address, progress);
}

// A sample can rule out equality but cannot establish it. Only digest()
// above may be used for backup verification or counting duplicate bytes.
export function digestSample(file, buffer, signal, progress) {
  // Keep a sequential prefix for offsets outside JS safe integers.
  const windows = file.size <= BigInt(Number.MAX_SAFE_INTEGER) ? [
    [0, 8192n], [Number(file.size / 2n) - 2048, 4096n], [Number(file.size) - 8192, 8192n],
  ] : null;
  return hashBytes(file, buffer, 20480n, signal, undefined, progress, windows);
}

async function hashBytes(file, buffer, length, signal, address, progress, windows) {
  signal?.throwIfAborted();
  const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
  // Only folder scans may skip an unavailable open. Once the file is
  // open, any snapshot mismatch, read error or cancellation stays fatal.
  const task = open(file.path, flags);
  const handle = await (file.unavailable ? task.catch(file.unavailable) : task);
  if (!handle) return null;
  try {
    checkSnapshot(file, await handle.stat(stats));
    progress?.reserve(length);
    const hash = createHash('sha256');
    const capacity = BigInt(buffer.length);
    // Keep all sample ranges on the same verified handle. A short read
    // advances within its own range. Full digests stay sequential.
    let left = length, span = windows ? 0n : length;
    let index = 0, position = null;
    while (left > 0n) {
      signal?.throwIfAborted();
      if (!span) [position, span] = windows[index++];
      const { bytesRead } = await handle.read(buffer, 0, span < capacity ? Number(span) : buffer.length, position);
      if (!bytesRead) break;
      const chunk = buffer.subarray(0, bytesRead);
      hash.update(chunk);
      address?.update(chunk);
      const read = BigInt(bytesRead);
      left -= read;
      span -= read;
      if (position !== null) position += bytesRead;
      const tick = progress?.read(bytesRead);
      if (tick) await tick;
    }
    checkSnapshot(file, await handle.stat(stats));
    checkSnapshot(file, await lstat(file.path, stats));
    if (left !== 0n) throw new Error('Short or inconsistent read during audit: ' + file.path);
    return hash.digest('hex');
  } finally { await handle.close(); }
}
