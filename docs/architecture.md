# Architecture

- **Resolution:** the pinned pnpm engine owns semver, lockfiles, peer contexts and integrity checks. Sharing file bytes does not merge projects' resolution graphs or set NODE_PATH.
- **Storage:** pnpm shares content-addressed files for direct and transitive packages. Prefer a store per volume; a volume boundary prevents hard links, so pnpm may copy. See [pnpm disk behavior](https://pnpm.io/faq).
- **Build outputs:** source bytes and binary compatibility are separate. The alpha disables lifecycle scripts and build-result reuse. See [Node-API](https://nodejs.org/api/n-api.html).
- **Local packages:** pnpm file specs or tarballs; avoid editing shared installed files. Keep secrets in the existing private registry configuration.
- **Read-only audit:** regular files under explicitly selected node_modules directories only. Count logical bytes by path and unique bytes by file ID. Hash same-size candidates within a volume. Never mutate files. Run without concurrent installs; unique logical bytes do not measure compression, reflinks, metadata, or actual free space. JSON byte counters are decimal strings.

## Repository map

- `bin/`: executable entry and error handling.
- `src/cli/`: command policy and help; `src/engine/`: pnpm subprocess adapter.
- `src/audit/`: read-only file measurement, independent of the installer.
- `test/unit/` and `scripts/smoke.mjs`: unit and cross-project installation tests.
- `bench/`: reproducible benchmark, never a substitute for contract tests.
