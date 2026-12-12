// A unique length on one device cannot produce a duplicate. Keep just its
// first snapshot until another file qualifies for a content comparison.
export class Candidates {
  #devices = new Map();
  #groups = [];

  add(file) {
    let sizes = this.#devices.get(file.dev);
    if (!sizes) {
      sizes = new Map();
      this.#devices.set(file.dev, sizes);
    }
    const prior = sizes.get(file.size);
    if (!prior) sizes.set(file.size, file);
    else if (Array.isArray(prior)) prior.push(file);
    else {
      const group = [prior, file];
      this.#groups.push(group);
      sizes.set(file.size, group);
    }
  }

  // Release all singletons and lookup tables before allocating hash buffers.
  takeGroups() {
    this.#devices.clear();
    const groups = this.#groups;
    this.#groups = [];
    return groups;
  }
}
