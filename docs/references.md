# Find projects that depend on a package

Run `n27 refs` on trusted projects installed by N27 or pnpm. It reads the installed dependency graph with N27's pinned pnpm and checks local package manifests. It requires the bundled or locally installed engine. For projects installed with npm, start with [the dependency-free audit](audit.md).

~~~sh
n27 refs --package is-number ./web ./api
n27 refs --multiple-versions --children ./projects
n27 refs --json --redact ./web ./api
~~~

If you are running from a source checkout, substitute `node bin/n27.mjs` for `n27` and adjust the project paths accordingly.

## Interpret the result

Suppose the web app requires `is-number@7` and both apps depend on `is-odd@3.0.1`, which requires `is-number@6`. The same project can show up under both versions.

~~~text
is-number@6.0.0
  project-1 [transitive]
  project-2 [direct, transitive]
is-number@7.0.0
  project-1 [direct]
~~~

The example shows shortened project paths. Check each project's declared range and tests before changing dependencies. Separate versions can legitimately coexist. Use `n27 audit` on the same projects to measure actual hard-link reuse.

| Option | Scope |
| --- | --- |
| `--package NAME` | Select one exact installed package name or dependency alias, including scoped names. The report uses the resolved name. |
| `--multiple-versions` | Keep names with at least two different confirmed versions across the selection. Warnings and unverified references may still be present. |
| `--children DIR` | Inspect immediate physical project directories with a package manifest and a pnpm installation marker. Hidden directories, linked directories and other package managers are skipped. |
| `--redact` | Replace paths, names and versions with numbered labels. Omit underlying failure details. Labels are local to this run. |
| `--json` | Print a machine-readable report. The `cleanupSafe` field is always `false`. |

A reference is verified when its package manifest is inside the selected dependency tree and confirms the resolved name and any plain listed version. Aliases of the same package and version are grouped together. If one occurrence fails verification in a project, that project's group is unverified. This check does not authenticate package contents.

In the source build, N27 checks regular UTF-8 JSON files up to 8 MiB, including an optional BOM. A hard-linked file is valid here. A symlink in place of `package.json`, a directory link outside the tree, a missing file or a mismatch leaves the reference unverified. The size limit applies to N27's verification step. The earlier `pnpm list` call can read manifests independently and may itself fail on a broken installation.

N27 cannot see consumers outside the selection, other branches, offline requirements or missing projects. Never delete store entries based on these results. Redaction still reveals graph structure and counts. Review the report and any command lines you share.

[CLI](../README.md#commands) · [Disk audit](audit.md) · [安装与共享仓库](shared-store.zh-CN.md)
