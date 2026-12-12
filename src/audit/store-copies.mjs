import { createHash } from 'node:crypto';
import { relative, sep } from 'node:path';
import { digest } from './digest.mjs';
import { concurrency, runQueue } from './queue.mjs';

// Index the selected project contents, never the entire store. A pnpm 10
// address is only a lookup hint. Re-read every potential match before
// counting it. Keep sizes grouped by device, like the project audit.
export class StoreCopies {
  #groups = new Map();

  async project(file, buffer, signal) {
    if (!file.ino) return digest(file, buffer, signal);
    const address = createHash('sha512');
    const hash = await digest(file, buffer, signal, address);
    const id = file.dev + ':' + address.digest('hex');
    let group = this.#groups.get(id);
    if (!group) {
      group = { hash, size: file.size, count: 0, candidates: [] };
      this.#groups.set(id, group);
    } else if (group.hash !== hash || group.size !== file.size) {
      throw new Error('Inconsistent project file hashes.');
    }
    group.count++;
    file.storeGroup = group;
    return hash;
  }

  // Called once for an ID observed on both sides, even if the other path
  // is in the index or has a nonstandard filename.
  shared(file) {
    if (file?.storeGroup) file.storeGroup.count--;
  }

  candidate(root, path, stat) {
    if (!stat.size || !stat.ino || !this.#groups.size) return;
    const parts = relative(root, path).split(sep);
    if (parts.length !== 2 || !/^[a-f0-9]{2}$/.test(parts[0]) || !/^[a-f0-9]{126}(?:-exec)?$/.test(parts[1])) return;
    const { dev, ino, size, mtimeNs, ctimeNs } = stat;
    const group = this.#groups.get(dev + ':' + parts[0] + parts[1].slice(0, 126));
    if (group?.size === size) group.candidates.push({ path, dev, ino, size, mtimeNs, ctimeNs });
  }

  async report(signal) {
    let files = 0, bytes = 0n;
    const groups = this.#groups.values();
    async function worker(buffer, stop) {
      for (const group of groups) {
        stop.throwIfAborted();
        if (!group.count) continue;
        for (const file of group.candidates) {
          if (await digest(file, buffer, stop) !== group.hash) continue;
          files += group.count;
          bytes += BigInt(group.count) * group.size;
          break;
        }
      }
    }
    const buffers = Array.from({ length: concurrency }, () => Buffer.allocUnsafe(128 * 1024));
    await runQueue(buffers, worker, signal);
    this.#groups.clear();
    return { files, bytes: String(bytes) };
  }
}
