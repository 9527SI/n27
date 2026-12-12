# Architecture

N27 has no background service. Each invocation either inspects selected directories or delegates a package operation to the pinned pnpm CLI. [N27 Inspect](inspect.md) uses the same audit, preflight and backup commands with a separate entry point. Its dependency graph excludes the engine, migration writer and project lock writer.

## Read-only commands

- **Scan** discovers projects under a selected folder. It releases visited paths, retains directory IDs to avoid loops and keeps dependency measurements on the same device. Optional content ranking reuses the full audit’s hashes. A shared or externally linked ID has priority as the baseline for each group, then the earliest project. Unknown IDs receive no credit. The scan records [partial results and skipped entries](audit.md#find-projects-under-a-folder).
- **Audit** walks regular files in physical `node_modules` directories. It skips symlinks and junctions. The metadata pass visits up to four directories concurrently, counts file lengths and detects hard links by device and file ID. A full comparison groups same-sized files on each device. Without a store content comparison, files of at least 1 MiB also pass through a 20 KiB sample filter spanning the beginning, middle and end. The [optional read limit](audit.md#limit-content-reads) reserves each sample or whole file against a single counter shared by every worker. Only a whole-file SHA-256 match counts as duplicate content. Four workers share the work and each uses one fixed read buffer. Each worker checks file identity and timestamps before and after reading. See [counter definitions](audit.md) and the [offline benchmark](performance.md#scanner-throughput).
- **Doctor** checks project metadata, directory layout and an explicitly configured store. It compares the filesystem device of the project and the closest existing ancestor of the store. It never creates a directory to probe link support. Both doctor and audit can run before installing the engine.
- **Backups** verifies saved manifests and npm locks against local recovery records. For `--compare`, one metadata audit visits the active tree first and each retained original once. The active tree's shared bytes give the overlap with all originals, including files linked into several backups. N27 checks the backup list, selected roots, saved file metadata and operation marker again before returning totals.
- **References** runs pnpm list in a selected installed project. N27 verifies local manifests in batches of four, reusing pending reads of the same resolved path within a project. It checks file identity and timestamps around a bounded read and applies results in graph order. A missing, external, invalid or mismatched manifest is unverified. References are incomplete outside the selected projects and cannot justify store cleanup.

## Installation and storage

pnpm owns semver resolution, lockfiles, peer contexts and integrity checks. Each standalone project gets its own lockfile and isolated local virtual store under `node_modules/.pnpm`. A content-addressed store can provide identical package files to many projects on one volume. The actual import method depends on pnpm configuration and the filesystem. Directory links preserve each project's resolution graph. See [pnpm's layout](https://pnpm.io/10.x/symlinked-node-modules-structure).

N27 invokes the pinned JavaScript entry with Node directly. It disables lifecycle scripts, pnpmfile hooks, package-manager version switching and build-result reuse. Credentials belong in the project's trusted registry configuration. A build requiring native compilation or generated outputs needs separate compatibility testing.

An exclusive marker coordinates N27 writers. Before an npm migration, N27 checks the physical project directory, lockfiles, manifest and existing dependencies again. It creates a private backup, moves old dependencies there, changes the manager field, imports the npm lock and installs frozen. A rollback keeps unexpected edits and retains a recovery marker if it cannot restore everything safely. See [migration and recovery](migration.md).

## Source map

| Path | Responsibility |
| --- | --- |
| `bin/n27.mjs` | Process entry, exit status and errors |
| `src/cli/` | Command parsing, help, reports and project selection |
| `src/audit/` | Filesystem traversal and comparisons |
| `src/engine/` | Pinned pnpm invocation and configuration |
| `src/project.mjs`, `src/layout.mjs`, `src/store.mjs` | Filesystem, existing installation and store checks |
| `src/migration/`, `src/refs/` | npm migration, backup verification and dependency references |
| `test/unit/`, `scripts/` | Regression tests, installation checks and packaging |
| `packaging/` | Windows installer, managed launcher and standalone inspector |
| `bench/` | Repeatable storage comparisons and timings |
