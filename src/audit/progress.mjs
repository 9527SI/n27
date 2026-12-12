// Keep the failure distinguishable under redaction. Never trust error codes
// or messages supplied by a progress handler.
const exhausted = new WeakSet();
export function rethrowReadLimit(error) {
  if (exhausted.has(error)) throw readLimitError();
}

function readLimitError() {
  const error = new RangeError('Hashing would exceed --max-read-bytes. Select fewer projects or one package.');
  error.code = 'N27_READ_LIMIT';
  exhausted.add(error);
  return error;
}

export function readLimit(value) {
  if (value === undefined) return;
  if ((typeof value !== 'bigint' && !Number.isSafeInteger(value)) || value < 0 || value >= 10n ** 30n) {
    throw new RangeError('maxReadBytes must be a nonnegative safe integer or bigint of up to 30 digits.');
  }
  return BigInt(value);
}

// One callback in flight at a time. No timers or background work survive
// a failed scan. Stage transitions occur only between drained worker queues.
export class AuditProgress {
  #listener;
  #remaining;
  #signal;
  #phase;
  #projectFiles = 0;
  #storeFiles = 0;
  #bytes = 0n;
  #next = 0;
  #now;

  constructor(listener, signal, { now = () => performance.now(), maxReadBytes } = {}) {
    this.#remaining = readLimit(maxReadBytes);
    this.#listener = listener;
    this.#signal = signal;
    this.#now = now;
  }

  // Reserve the entire sample or full digest before its first read. Every
  // worker and every phase spends from this one counter without awaiting.
  reserve(length) {
    if (this.#remaining === undefined) return;
    if (length > this.#remaining) throw readLimitError();
    this.#remaining -= length;
  }

  stage(phase) {
    if (!this.#listener) return;
    this.#phase = phase;
    return this.#send();
  }

  files(count) {
    if (!this.#listener) return;
    if (this.#phase === 'projects') this.#projectFiles += count;
    else this.#storeFiles += count;
    if (this.#now() >= this.#next) return this.#send();
  }

  read(bytes) {
    if (!this.#listener) return;
    this.#bytes += BigInt(bytes);
    if (this.#now() >= this.#next) return this.#send();
  }

  async #send() {
    this.#signal?.throwIfAborted();
    this.#next = Infinity;
    const send = this.#listener;
    await send(Object.freeze({
      phase: this.#phase,
      projectFiles: this.#projectFiles,
      storeFiles: this.#storeFiles,
      contentBytesRead: String(this.#bytes),
    }));
    this.#signal?.throwIfAborted();
    this.#next = this.#now() + 1000;
  }
}
