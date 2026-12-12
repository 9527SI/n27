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

export async function digest(file, buffer, signal) {
  const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
  const handle = await open(file.path, flags);
  try {
    checkSnapshot(file, await handle.stat(stats));
    const hash = createHash('sha256');
    let total = 0n;
    while (total < file.size) {
      signal?.throwIfAborted();
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, null);
      if (!bytesRead) break;
      hash.update(buffer.subarray(0, bytesRead));
      total += BigInt(bytesRead);
    }
    checkSnapshot(file, await handle.stat(stats));
    checkSnapshot(file, await lstat(file.path, stats));
    if (total !== file.size) throw new Error('Short or inconsistent read during audit: ' + file.path);
    return hash.digest('hex');
  } finally { await handle.close(); }
}
