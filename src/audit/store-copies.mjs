import { createHash } from 'node:crypto';
import { relative, sep } from 'node:path';
import { digest, recheckFile } from './digest.mjs';
import { concurrency, runQueue } from './queue.mjs';

// Index the selected project contents, never the entire store. A pnpm 10
// address is only a lookup hint. Only full digests can establish matches.
// Keep sizes grouped by device, like the project audit.
export class StoreCopies {
  #groups = new Map();
  #singletons = new Map();
  #buffers = [];
  #progress;

  constructor(progress) {
    this.#progress = progress;
  }

  defer(file) {
    if (file.ino) this.#singletons.set(file.dev + ':' + file.size, file);
  }

  // Directory workers may encounter two same-size store entries at once.
  // Share one pending read, with at most one buffer per active worker.
  async #read(file, signal) {
    const buffer = this.#buffers.pop() ?? Buffer.allocUnsafe(128 * 1024);
    try { await this.project(file, buffer, signal); }
    finally {
      this.#buffers.push(buffer);
      this.#singletons.delete(file.dev + ':' + file.size);
    }
  }

  async project(file, buffer, signal) {
    if (!file.ino) return digest(file, buffer, signal, { progress: this.#progress });
    const address = createHash('sha512');
    const hash = await digest(file, buffer, signal, { address, progress: this.#progress });
    // A folder scan may skip a locked file. An unused hash state would
    // otherwise probe the empty-content address, regardless of file size.
    if (hash === null) return null;
    const id = file.dev + ':' + address.digest('hex');
    let group = this.#groups.get(id);
    if (!group) {
      group = { hash, size: file.size, count: 0, shared: false, candidates: [] };
      this.#groups.set(id, group);
    } else if (group.hash !== hash || group.size !== file.size) {
      throw new Error('Inconsistent project file hashes.');
    }
    // A later alias can mark this ID shared while its read is pending.
    if (file.inStore) group.shared = true;
    else {
      group.count++;
      // Retain only counter references, never paths or entire snapshots.
      // Equal contents can belong to separate IDs with different owners.
      if (file.attribution) {
        file.attribution.next = group.members;
        group.members = file.attribution;
      }
    }
    file.storeGroup = group;
    return hash;
  }

  *addresses(device) {
    const prefix = device + ':';
    for (const [key, group] of this.#groups) {
      if (key.startsWith(prefix)) yield [key.slice(prefix.length), group];
    }
  }

  // Called once for an ID observed on both sides, even if the other path
  // is in the index or has a nonstandard filename.
  shared(file) {
    if (!file) return;
    file.inStore = true;
    if (file.attribution) {
      file.attribution.row = null;
      file.attribution.project = null;
    }
    if (file.storeGroup) {
      file.storeGroup.count--;
      file.storeGroup.shared = true;
    } else this.#singletons.delete(file.dev + ':' + file.size);
  }

  // An alias is proof only if the device, ID and snapshot were checked by
  // countAlias AND the project digest belongs to this exact address group.
  // Prefer it to reading the other executable variant in either walk order.
  addCandidate(group, path, stat, hashedGroup) {
    if (!group || !stat.ino || group.size !== stat.size || group.alias) return;
    const { dev, ino, size, mtimeNs, ctimeNs } = stat;
    const file = { path, dev, ino, size, mtimeNs, ctimeNs };
    if (group === hashedGroup) group.alias = file;
    else group.candidates.push(file);
  }

  candidate(root, path, stat, signal, hashedGroup) {
    if (!stat.size || !stat.ino || !(this.#groups.size || this.#singletons.size)) return;
    const parts = relative(root, path).split(sep);
    if (parts.length !== 2 || !/^[a-f0-9]{2}$/.test(parts[0]) || !/^[a-f0-9]{126}(?:-exec)?$/.test(parts[1])) return;
    const { dev, size } = stat;
    const key = dev + ':' + parts[0] + parts[1].slice(0, 126);
    const single = this.#singletons.get(dev + ':' + size);
    const match = () => this.addCandidate(this.#groups.get(key), path, stat, hashedGroup);
    if (!single) return match();
    if (single.inStore) return;
    single.pending ??= this.#read(single, signal);
    return single.pending.then(match);
  }

  async report(signal) {
    this.#singletons.clear();
    let files = 0, bytes = 0n, overlap = 0n;
    const groups = this.#groups.values();
    const progress = this.#progress;
    async function worker(buffer, stop) {
      for (const group of groups) {
        stop.throwIfAborted();
        if (!group.count) continue;
        if (group.alias) await recheckFile(group.alias, stop);
        else {
          let matched = false;
          for (const file of group.candidates) {
            if (await digest(file, buffer, stop, { progress }) !== group.hash) continue;
            matched = true;
            break;
          }
          if (!matched) continue;
        }
        files += group.count;
        const matchedBytes = BigInt(group.count) * group.size;
        bytes += matchedBytes;
        // Project duplicates reserve one file per content and device.
        // An existing store link can serve as that baseline. Otherwise
        // one separate match is new information from the store lookup.
        overlap += group.shared ? matchedBytes : matchedBytes - group.size;
        for (let item = group.members; item; item = item.next) {
          if (item.row) item.row.separate += group.size;
          if (item.project) item.project.separate += group.size;
        }
      }
    }
    signal?.throwIfAborted();
    if (this.#groups.size) {
      while (this.#buffers.length < concurrency) this.#buffers.push(Buffer.allocUnsafe(128 * 1024));
      await runQueue(this.#buffers, worker, signal);
    }
    this.#groups.clear();
    return { files, bytes, overlap };
  }
}
