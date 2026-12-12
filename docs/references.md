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
| `--why NAME` | Select one name or alias and show [example routes](#trace-a-package) from direct dependencies. Use this in place of `--package` in the source build. |
| `--multiple-versions` | Keep names with at least two different confirmed versions across the selection. Warnings and unverified references may still be present. |
| `--children DIR` | Inspect immediate physical project directories with a package manifest and a pnpm installation marker. Hidden directories, linked directories and other package managers are skipped. |
| `--redact` | Replace paths, names and versions with numbered labels. Omit underlying failure details. Labels are local to this run. |
| `--json` | Print a machine-readable report. The `cleanupSafe` field is always `false`. |

A reference is verified when its package manifest is inside the selected dependency tree and confirms the resolved name and any plain listed version. Aliases of the same package and version are grouped together. If one occurrence fails verification in a project, that project's group is unverified. This check does not authenticate package contents.

In the source build, N27 checks regular UTF-8 JSON files up to 8 MiB, including an optional BOM. A hard-linked file is valid here. A symlink in place of `package.json`, a directory link outside the tree, a missing file or a mismatch leaves the reference unverified. The size limit applies to N27's verification step. The earlier `pnpm list` call can read manifests independently and may itself fail on a broken installation.

On Windows, pnpm can list an installation using 8.3 short directory names. The source build checks each short name against the physical project path before accepting the alias. External junctions still fail the tree check.

When `verified` is false, the source build includes an `issues` array on the project reference. These codes remain visible under `--redact`.

| Codes | What to check |
| --- | --- |
| `invalid-path`, `outside-tree`, `missing`, `access-denied` | Check the installation and permissions. Keep external links separate from the selected tree. |
| `manifest-type`, `manifest-size`, `invalid-json`, `invalid-identity` | The manifest must be a nonempty regular file containing valid UTF-8 JSON and a supported package name and version. |
| `changed-before-read`, `changed-during-read`, `changed-path`, `short-read` | The file or its metadata was inconsistent. Pause installers and retry. |
| `name-mismatch`, `version-mismatch` | Compare the local package identity with the installed dependency list. |

N27 cannot see consumers outside the selection, other branches, offline requirements or missing projects. Never delete store entries based on these results. Redaction still reveals graph structure and counts. Review the report and any command lines you share.

## Trace a package

After [finding a large package](audit.md#find-the-largest-packages), look for the direct dependency that brought it into the installed project. Run these commands from the source checkout with the pinned engine installed.

~~~sh
node bin/n27.mjs refs --why is-number ../web
node bin/n27.mjs refs --why is-number --multiple-versions --json --redact ../web ../api
~~~

For example, suppose the project depends on `is-odd`, declares `is-number@7` directly and uses the alias `legacy` for version 6 in development. The output can include these lines.

~~~text
is-number@6.0.0
  ./web [direct, transitive]
    devDependencies  legacy
    dependencies  is-odd > is-number
is-number@7.0.0
  ./web [direct]
    dependencies  is-number
~~~

Version 6 can still be needed in production through `is-odd`. A development alias alone tells you little about runtime needs. Verify a [fresh deployment copy](migration.md#production-installs) with your application's tests. The example shortens the project path.

Each project reference has a `via` list. N27 keeps one shortest example per top-level section and dependency key, with up to five examples per project and target version. The shortest examples appear first. The `moreVia` flag indicates additional top-level entries.

- `section` is the top-level group from pnpm, including `unsavedDependencies` for entries outside the declared groups.
- `names` contains the dependency keys, including aliases. Unsupported keys appear as `null` in JSON or `?` in text. Redaction applies to these keys as well.
- `omitted` counts hidden steps between the first key and the final seven keys in a long path.

pnpm can collapse shared branches. N27 warns when the list reports such a branch. The examples come from that list, and verification checks the target manifest only. Neither an absent route nor `moreVia: false` proves there are no other users.

[CLI](../README.md#commands) · [Disk audit](audit.md) · [安装与共享仓库](shared-store.zh-CN.md)
