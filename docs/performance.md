# Reproduce the measurements

Use Node.js 22+ and run `npm ci --ignore-scripts` in the N27 checkout first. Both benchmarks use temporary projects and stores. The first download requires access to the public npm registry.

## File sharing

~~~sh
npm run bench:sharing
~~~

One seed project populates a temporary store and generates a single lockfile for TypeScript 5.9.3, is-odd 3.0.1 and is-number 7.0.0. Six fresh projects then install offline and frozen from that store. The first three use `package-import-method=copy`. The others use `package-import-method=hardlink`. A hard-link-capable volume is required.

The scanner measures each group separately. The seed, store and any external caches are outside both scans. The comparison isolates the file import method within the same pnpm engine. It does not compare different package managers.

### Windows sample

Windows x64, NTFS, Node.js 26.13.0, pnpm 10.34.10. Each group had 459 file paths.

| Bytes in the three project directories | Copy | Hard link |
| --- | ---: | ---: |
| Logical | 70,982,778 | 70,983,222 |
| By unique file ID | 70,982,778 | 23,682,920 |
| Already shared by hard link | 0 | 47,300,302 |
| Equal content in separate files | 47,302,682 | 2,380 |

The difference by unique file ID was **47,299,858 bytes (45.11 MiB)**. The logical totals differ slightly because generated files can include paths and configuration. Physical free space also depends on allocation, external stores, compression and copy-on-write behavior. N27 leaves the default import method on auto unless configured. Results depend on filesystem support and project overlap.

## Install timing

~~~sh
npm run bench -- 3
~~~

Each round generates a lockfile against a fresh store, installs frozen against another empty store, installs offline in a second project from the populated store, and audits both projects. The fixture pins the packages. It checks runtime results and verifies the lockfiles. Times include subprocess startup. OS, antivirus, DNS and network caches may affect them.

[Earlier Windows timing sample](../bench/windows-baseline.md) · [Audit fields](audit.md)
