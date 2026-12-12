# Security and data protection

N27 is an alpha for trusted, standalone Node.js projects. Reproduce issues against the latest GitHub preview or a current source checkout. The repository does not maintain security patches for earlier alpha versions.

## Reporting a problem

Do not publish credentials, private registry URLs, personal paths, private dependencies or a working exploit in a GitHub issue. Use **Report a vulnerability** under the [Security tab](https://github.com/9527SI/n27/security) if available. If private reporting is unavailable, open a minimal issue requesting a private contact method without including sensitive details.

Include the N27 version, Node.js version, OS and filesystem when safe. A disposable project with public packages is the best way to demonstrate a problem. Review any logs before sharing them. Use `--redact` on `audit` and `doctor` reports to remove path details.

## Operating safely

- **Upgrade from alpha.3.** Changing the pnpm store or layout in CI or with purge confirmation disabled can recreate a dependency directory and remove unrelated files inside it. Use alpha.4 or later for installs. Keep personal files outside `node_modules`. The read-only audit and doctor commands are unaffected.
- **Windows paths.** Use long directory names for projects and stores. Through alpha.8, a short (8.3) name can hide a protected directory from a path check. Keep stores outside project and backup directories.
- **Audit and preflight.** Scan directories you trust. Audit ignores symbolic links inside physical dependency trees. Avoid concurrent changes during a scan. A directory walk cannot guarantee a consistent snapshot while other processes are writing.
- **Store location.** Through alpha.9, use a dedicated absolute `N27_STORE_DIR` when writing. From alpha.10 N27 also checks the store chosen through pnpm settings before installation, lockfile creation or import. Review user and project settings before running the engine.
- **Installation.** Install, add, import and migration can write dependency directories, lockfiles and shared store data. The `lock` command can also populate a metadata cache. Trust local package paths before using them. N27 invokes its pinned pnpm engine with lifecycle scripts and pnpmfile hooks disabled. A package manager still consumes project and registry configuration. Use trusted projects, registries and configuration, and run with ordinary user privileges.
- **Offline runtime.** Use `runtime` only with trusted registry projects, trusted parents and a private destination. It copies the complete manifest and lockfile. Review private package names, internal URLs, scripts and other settings before distributing the result. Keep incomplete outputs and their operation markers out of deployments. [Runtime guide](docs/migration.md#prepare-an-offline-runtime)
- **Shared files.** Changes to a hard-linked file can affect other projects and the store. Avoid editing installed package files. Never use an audit or reference report as permission to delete an entry.
- **Recovery.** Keep migration backups private. Stop if an unexpected operation marker remains. Follow the [recovery guide](docs/migration.md#preserve-the-fallback) before attempting a new install.
- **Downloads.** Use this repository's [GitHub releases](https://github.com/9527SI/n27/releases). Verify SHA-256 checksums before installing. A checksum detects differences from the published file. It cannot establish trust in the source of the checksum.
