# Adopt N27 in one project

Start with a trusted, standalone JavaScript project. Keep a clean copy with its original npm workflow, including its lockfile. Ensure you have room for both old and new dependencies. Stop other installers and watchers before continuing.

## Check before installing

~~~sh
node bin/n27.mjs doctor --redact ../web ../api
node bin/n27.mjs doctor --json --redact ../web ../api
~~~

From a source checkout, this preflight needs only Node.js. It checks the selected directories without creating a store, invoking pnpm or running project code. The report groups projects by volume. With `N27_STORE_DIR` set, the nearest existing ancestor determines the store volume. A matching volume is necessary for hard links. Filesystem support and permissions are still required. With no explicit store the result is `unknown`. After installing the engine, run `n27 store path` in the project to inspect the engine's choice.

| Status | What to do |
| --- | --- |
| `ready` | No known layout blockers were detected. Try an install in a disposable copy. |
| `review` | Review migration, lifecycle script requirements or cross-volume storage before continuing. |
| `blocked` | Resolve the reported issue first. The command returns exit code 1 if any project is blocked. |

The check does not test registry connectivity, disk capacity, package compatibility or lockfile consistency. Use `--redact` to replace local paths with numbered labels.

Starting with alpha.7, N27 reads an unlinked `package.json` containing a UTF-8 JSON object up to 8 MiB. This limit applies to the project manifest. An npm lockfile can be larger. Doctor checks its file type and location without reading its contents. Migration reads it in chunks up to 128 KiB, checks for changes after approval and verifies the backup against the SHA-256 digest before moving the old dependencies. The package manager can still use additional memory during import.

### Check installed dependencies

Use `doctor` on a fresh checkout to check whether you can install. From alpha.12, add `--installed` to check a project that **should already be installed**. This is useful after restoring a dependency cache or preparing a runtime.

~~~sh
n27 doctor --installed --redact ./web ./api
n27 doctor --installed --prod --redact ./runtime
~~~

The check requires a recognized pnpm layout. It checks the required direct entries for the dependency categories recorded at installation. An omitted development package in a production install is fine. Optional packages are excluded, including optional overrides of required declarations. A name listed twice counts once.

- **Verified** means a direct link points into the project's physical virtual store and the package manifest identifies the expected package. Registry aliases use the target name. For exact declarations like `7.0.0` or `npm:lib@1.0.0-rc.1`, Doctor compares the installed version with the declared pin. Review intentional overrides if these differ. A `file:` package may have a different local alias and may omit its version.
- **External** means an explicit `link:` declaration matches the link text. Doctor never opens the external target. This produces a review finding even if the linked directory no longer exists. Check that directory separately.
- **Failed** includes missing links, redirected scopes, unexpected targets, changes to exact version pins and invalid or mismatched package manifests. A missing installation or a failed check blocks the project and returns exit code 1. Inspect the original and try a frozen installation in a separate copy.

The CLI lists up to 12 problems per project. `--redact` hides names as well as paths. Use [the JSON report](api.md#doctorpaths-options) to count the rest. Doctor does not resolve version ranges, check every transitive import or execute application code. Run your tests after this check.

### Changing a store or layout

N27 checks the layout recorded by the bundled pnpm before an install or add. Run `n27 doctor --redact` to see the same findings without starting the package manager. To inspect a path that starts with a dash, put it after `--`.

| Finding | What to check |
| --- | --- |
| `store-mismatch` | The recorded store differs from the selected one. Restore the original store settings for this checkout. |
| `layout-mismatch` | The recorded layout version, linker or virtual store differs from the bundled engine's isolated `node_modules/.pnpm` layout. Use a fresh checkout. |
| `layout-unverified` | N27 cannot verify the prior selection. Metadata may lack required fields, contain invalid UTF-8, use another format or exceed 8 MiB. Preserve this installation and test in a fresh copy. |
| `production-lock` | A production install requires an existing `pnpm-lock.yaml`. Run the regular build and any migration separately. |
| `production-layout` | This installation includes development dependencies. Prepare a separate deployment directory. |
| `optional-lock` | Skipping optional dependencies requires an existing `pnpm-lock.yaml`. |
| `optional-layout` | The current installation includes the optional category. Keep it intact and use a new copy. |
| `invalid-store` | Use a dedicated absolute path outside dependency trees, Git internals and migration backups. Check the versioned directory and its data directories for unexpected links. |
| `migration-backup` | Keep this copy intact. Run the installer from the project or a separate clean checkout. |

On Windows, prefer the same long directory names for the project and store on every run. From alpha.9, N27 expands 8.3 short names when it checks selected projects, store locations and migration backups. Earlier previews can miss those relationships. Keep backups separate and avoid short names in store settings.

The preflight compares path strings in the JSON metadata written by the pinned engine. It never follows recorded paths. A different spelling through a directory link may count as a change. Without an explicit store, `doctor` reports the store volume as `unknown`.

**Before a write (alpha.10+).** If `N27_STORE_DIR` is unset, `install`, `add`, `import` and `lock` ask the bundled pnpm for the effective store path. This includes the choice from project or user settings. The engine may use temporary files to check the volume. N27 checks the resolved destination and pins it for the operation. Migration checks it before creating the backup. The default path lookup adds an engine startup. Setting a valid absolute `N27_STORE_DIR` skips that lookup.

From alpha.12, N27 compares the project manifest bytes and rechecks metadata for the known lockfiles, project `.npmrc`, dependency directory and pnpm layout files before writing. It also checks the operation marker and repeats the input checks after saving a migration backup. If the project changes, stop other writers, inspect any partial backup and review the current files before retrying. Other programs can still write between checks or while pnpm runs. These checks do not lock the filesystem or monitor settings outside the project.

If the engine reports an unexpected location, use `n27 store path` in the project and review your settings locally. Keep the store separate from the project root, `node_modules`, `.git` and recovery folders. Do not share output that contains private paths. With previews through alpha.9, set an explicit, dedicated `N27_STORE_DIR` before testing a write in a clean copy.

For an existing `node_modules/.modules.yaml`, N27 alpha.9 checks for the numeric layout version `5` written by pnpm 10.34.10. This number describes the dependency layout. It is independent of the pnpm package version and the `v10` store directory. Preserve this file if the check fails. Editing it to pass a check can hide an incompatible installation.

### Local package links

Use `n27 add ./lib` when `./lib` is a local package directory with its own `package.json`. The resulting `link:` dependency points at the source folder. Keep the target available at the same relative path in each checkout. Changes to that source affect its consumers. With `n27 add file:./lib`, the package is installed into the project’s virtual store.

~~~sh
n27 add ./lib --offline
n27 doctor --redact
n27 install --offline --frozen-lockfile
~~~

On a first install with only local links, the bundled engine can omit `.modules.yaml`. From alpha.10, N27 can recognize a full, isolated installation when the project and virtual store lockfiles match, the workspace state agrees and the links match the manifest. The check reads link text and recognizes command wrappers without executing them. Extra files, redirected scopes or unexpected wrappers block this exception. Preserve the original tree and try a clean copy if N27 cannot establish the layout. The alpha.10 download still requires `.modules.yaml` for `refs`. From alpha.11, [reference checks](references.md#local-links) can report direct declarations for this layout without following their targets.

`doctor` checks the local layout without opening the external packages. Write commands check required local directories. From alpha.11, that includes relative paths in the manifest and named additions such as `n27 add alias@../lib`. N27 checks explicit local archives for fresh installs and new additions. An existing installation may reuse the installed package even when its archive is no longer available. After installation, N27 checks for a package directory and manifest for each required direct dependency in the selected categories. Optional dependencies can be absent. These checks do not exercise exports or native modules. Run your application tests.

## Create the first lockfile

Use `n27 lock` (full CLI, alpha.10+) when you have a trusted standalone `package.json` and want to review the resolved versions before installing anything. A typical use is a JavaScript app that can start without its development tools.

~~~sh
n27 lock
# Review pnpm-lock.yaml and package.json before continuing.
n27 doctor --prod --redact
n27 install --prod
~~~

For a development environment, run `n27 install --frozen-lockfile` instead of the last two commands. Keep the reviewed lockfile with the project. Subsequent checkouts can install from it directly.

- Start without a lockfile or a `node_modules` entry. An empty directory, a link, a pnpm branch lockfile or a supported foreign lockfile also stops the command. Keep the existing project intact. Use [npm migration](#preview-then-decide) if you already have an npm lock.
- N27 asks the pinned pnpm engine for a [lockfile-only install](https://pnpm.io/10.x/cli/install#--lockfile-only) with no package selectors. It disables install scripts and pnpmfile hooks, then checks that the manifest bytes are unchanged, the lockfile is a nonempty unlinked file and no dependency directory appeared. Stop other writers first. Investigate unexpected changes before retrying.
- Lock creation resolves development and optional versions too. It can use disk space for metadata or package data. Use `n27 lock --offline` only when the required metadata and local inputs are already available. A lockfile alone cannot provide the archives needed by an offline installation.
- The [loopback registry test](https://github.com/9527SI/n27/blob/main/scripts/smoke.mjs) resolves a direct package, its transitive dependency and a separate development version. Lock creation requests metadata and zero archives. The following production install downloads the two runtime archives. Other dependency sources can behave differently. [Compare fresh stores](performance.md#runtime-only-installation).

## Prepare an offline runtime

From alpha.11 the full CLI can install just the runtime dependencies alongside a working build. Start in the **trusted build project** with a matching pnpm 10 lockfile and a populated store. Pick a destination that does not exist.

~~~sh
n27 runtime ../runtime
n27 audit --links-only --package typescript --expect-folder absent ../runtime
~~~

The second command is an example for a project that needs TypeScript only at build time. It checks the whole dependency tree, including transitive packages. Add your built JavaScript and required assets to the new directory. Start the app there and test on its target platform. N27 does not build, run or publish the app.

- The parent must already exist. Choose a physical local directory outside the source project, pnpm workspaces, dependency trees, stores, Git metadata and migration backups. Even an empty existing destination is refused.
- N27 copies only `package.json` and `pnpm-lock.yaml` from the source. They can contain private information, script commands and development dependency declarations. Review both before sharing. N27 also writes local `.gitignore` and `.npmignore` files and installs a new `node_modules`.
- Use registry dependencies, one standalone importer and a pnpm lockfile of at most 32 MiB. Local paths, workspaces, patches and custom lockfile formats can depend on their original location or settings. For those projects review [production installs](#production-installs).
- N27 selects the source project's store or uses `N27_STORE_DIR`. The separate install uses a temporary home and blank user settings. It freezes the lockfile, disables scripts and runs offline. It does not copy the project's `.npmrc` or `.env`. Complete a normal source install first if the store lacks required packages.
- To test a smaller runtime, pass [`--no-optional`](#optional-dependencies). To request hard links, keep the destination and store on the same volume and pass [`--import-method hardlink`](#choose-how-dependencies-are-shared). Treat installed files as read-only.
- If installation fails, keep the incomplete directory and any `.n27-migration.lock` inside it for inspection. Never deploy it. Correct the cause and retry with a **new** destination. N27 does not remove a partial runtime or trim the source tree.

### Check a runtime before installing

From alpha.19, the full CLI can check a trusted build and a proposed destination without creating the directory, running pnpm or loading project settings. Start in the build directory. The destination must be new and its parent must already exist.

```sh
n27 runtime ../service --check --json
```

- `mode: "check"` reports the requested options and the number of direct declarations in each manifest section. A name in two sections counts in each. These counts say nothing about transitive dependencies.
- With an explicit `N27_STORE_DIR`, N27 checks the store layout and compares the destination volume with the store and its files directory. `--import-method hardlink` rejects a volume mismatch. With an engine-selected store, `store.targetVolume` stays `"unknown"`.
- `packagesVerified: false` means the offline install still has to verify the frozen lockfile against the manifest and find the packages. A successful check reserves no names. The install checks the inputs again.

Omit `--json` for a text preview. Keep `--check` for any read-only request. The separate `--report-size` command below **installs dependencies**.

### Compare runtime and build sizes

From alpha.15, run `n27 runtime ../runtime --report-size` with a **new** destination. Once the offline installation completes, N27 compares the two `node_modules` directories in one read-only pass. The report shows byte counts without paths or package names. It uses file metadata and does not walk the store.

| Line | What it counts |
| --- | --- |
| Build and Runtime | Unique file lengths within each dependency tree |
| Shared by build and runtime | IDs present in both trees, once each |
| Build only and Runtime only | IDs in one tree but absent from the other |
| Combined | Build + Runtime only, counting shared IDs once |

The breakdown under **Runtime only** distinguishes IDs with all links in the tree, links elsewhere and unknown link scope. A file can be absent from the build and still have a link in the store. The report excludes application code outside the dependency trees and does not predict allocated disk blocks or deployment archive size.

For automation, `n27 runtime ../service --report-size --json` (alpha.19+) returns `mode: "installed"` and a `size` object. Both `size.build` and `size.runtime` include `uniqueFileBytes`, `sharedBytes`, `onlyHereBytes` and `onlyHereLinks`. Byte counts are decimal strings. With a build tree, `size.combinedUniqueFileBytes` equals the build's unique bytes plus runtime-only bytes. A missing build tree gives `size.build: null`. A failed measurement after a successful install gives `size: null`, a warning on stderr and exit code 0. Never retry installation just to obtain the report.

If the source has no installed tree, the report covers just the runtime. If the measurement fails, the completed installation stays in place. Check the source and runtime paths before repeating the measurement with `n27 audit --links-only --project-sharing --link-scope --redact . ../runtime`. There is no need to install again.

## Production installs

Use a separate directory for the runnable app. Finish the build first. Put the compiled files, the matching `package.json`, `pnpm-lock.yaml` and any required local package sources in the deployment copy. Leave the original `node_modules` in place in the build checkout. Run both commands from the deployment copy with the full CLI.

~~~sh
n27 doctor --prod --redact
n27 install --prod
~~~

N27 passes a frozen lockfile to [pnpm](https://pnpm.io/10.x/cli/install#--prod--p) and omits development dependencies. A dependency also required at runtime can still be installed transitively. Optional packages follow the project's configuration. Use `--offline` with a populated store. Test the deployed program, including any native modules that might require installation scripts.

In the [TypeScript integration check](https://github.com/9527SI/n27/blob/main/scripts/check-typescript.mjs), the build uses TypeScript 5.9.3 as its only development dependency. The compiled JavaScript runs in a fresh production directory without the compiler. The build checkout and shared store still contain TypeScript.

### Optional dependencies

From alpha.8, N27 supports [pnpm's `--no-optional` selection](https://pnpm.io/10.x/cli/install#--no-optional). Try it only if your application can run without those packages. Some packages distribute platform-specific binaries as optional dependencies. Test startup and the features that use them on each target platform.

Use a fresh deployment copy with the same manifest, lockfile and application files as above. These commands skip development and optional dependencies.

~~~sh
n27 doctor --prod --no-optional --redact
n27 install --prod --no-optional
n27 audit --links-only --redact .
~~~

To test a development copy, leave off `--prod`. Add `--offline` when the required packages are available locally. A package required through another dependency can still be installed.

- N27 requires a frozen pnpm lockfile. Run the initial install or npm migration separately. The command does not change the project's dependency declarations.
- N27 stops if the existing dependency selection includes optional packages, even if this platform did not install any. An ordinary reinstall preserves a recognized selection. Keep passing the flags for fresh copies, including projects with no installed packages.
- Compare the same package with `audit --package NAME --links-only` in each copy. The shared store can retain files after an installation skips them.

### Reinstalling without changing the dependency selection

Run `n27 doctor` to see the recorded dependency categories. On a recognized installation, N27 keeps that selection for `install` and `add`, even after changes to `only`, `production`, `dev` or `optional` settings. An existing full install cannot be converted with `--prod`. Adding a package in an excluded category also stops before pnpm starts.

For a different selection, use a new clean copy. If N27 cannot verify the existing metadata, it blocks installation. These checks protect the dependency selection. Package upgrades or manifest changes can still replace managed files. Keep your own edits outside `node_modules`.

Starting in alpha.4, N27 stops if pnpm requests permission to recreate an existing dependency directory. This also applies to CI and projects with `confirm-modules-purge=false`. If you see `ABORTED_REMOVE_MODULES_DIR_NO_TTY`, keep the original checkout intact. Restore the original store settings or install into a clean copy containing the same manifest and lockfile. Verify the new copy before retiring the old one.

Normal package updates can still change individual files in `node_modules`. Keep your own files outside that directory. For reproducible CI installs, pass `--frozen-lockfile` explicitly.

## Choose how dependencies are shared

The CLI accepts `--import-method` on `install` and `add`, including the frozen install after an approved npm migration. It selects [pnpm’s package import method](https://pnpm.io/10.x/settings#packageimportmethod) for this command. Omit it to keep the project and engine settings.

| Method | When to use it |
| --- | --- |
| `auto` | Let the engine try a copy-on-write clone, then a hard link, then a copy. |
| `hardlink` | Share immutable files on the same volume. An in-place edit to a shared file affects every link. |
| `clone-or-copy` | Prefer copy-on-write and fall back to independent copies. Useful when a build modifies installed files. |
| `copy` | Request separate copies, including for a comparison baseline. |
| `clone` | Request copy-on-write clones on a compatible filesystem. |

Try this in a fresh standalone checkout with a pnpm lockfile. The examples assume `n27` is available on your command line.

~~~sh
n27 doctor
n27 install --frozen-lockfile --import-method hardlink
n27 audit --links-only . ../another-checkout
~~~

The option does not rewrite your configuration or convert existing files in place. Use the same method on future installs and additions if you need consistent behavior. Test in a new checkout to change methods. Different file IDs can still share storage through copy-on-write. Compare like-for-like scans with the [controlled benchmark](performance.md#file-sharing).

### Verify reuse after installing

From alpha.14, add `--report-reuse` to `install` or `add` to measure what the installed tree actually shares with the store used for that operation. It also works after an approved migration. The flag does not select an import method, enable scripts or grant permission to migrate.

~~~sh
n27 install --report-reuse
n27 add typescript@5.9.3 -D -E --report-reuse
~~~

The report counts each nonempty installed file ID once. The three rows add up to the installed total.

| Row | How to read it |
| --- | --- |
| Linked to the store | A matching content address in the store refers to the same file ID. |
| Separate files matching the store | A distinct file has verified matching content. It could be a copy-on-write clone. |
| No verified store match | Includes generated files and metadata. It can also include files outside the supported store layout. |

For example, in a test with TypeScript 5.9.3, the hard-link install shared 23,625,066 bytes across 132 package files. A fresh offline install with `clone-or-copy` put those bytes in the separate files row. Both compiled the same source to identical JavaScript. [Reproduce the comparison](https://github.com/9527SI/n27/blob/main/scripts/check-typescript.mjs).

N27 reads eligible files and checks their [pnpm 10 content addresses](audit.md#look-up-a-package-in-a-large-store) on the same volume. It skips a full store scan. Omit the flag to skip this extra work. The summary omits paths and package names. Normal install messages can still contain both.

From alpha.15, both `--report-reuse` and `runtime --report-size` check that each dependency tree stays on its original volume. A nested mount on another device or a repeated directory ID interrupts the report. The reuse check also verifies the volume of the store files directory before hashing installed files.

The check runs after installation succeeds. If the check cannot finish, N27 warns without changing the install result. For a check that fails CI on excess copies, use [a separate audit with a byte limit](audit.md).

## Preview, then decide

From alpha.7, N27 uses `lockfile-only=false`, `enable-modules-dir=true` and `symlink=true` for `install` and `add`. This leaves your configuration files unchanged. Use `n27 import` in a fresh copy to create only the pnpm lockfile.

**Earlier previews through alpha.6** can report success while leaving direct dependencies unavailable when these settings conflict. Avoid migrating in those configurations. If already affected, preserve the original backup, verify it with [the backup check](#inspect-migration-backups) and test the application in a separate copy.

1. Run `n27 audit --redact` if the project already has `node_modules`. This command leaves the project unchanged.
2. Run `n27 install` in a separate working copy. A single `package-lock.json` or `npm-shrinkwrap.json` without a pnpm lockfile prompts for migration. Enter declines by default. In a noninteractive shell the command stops unless `--migrate` is explicit.
3. If you agree, N27 saves the original manifest and npm lockfile in a new `.n27-migration-*` folder. An existing physical dependency directory moves there on the same volume. N27 sets `packageManager` to the pinned pnpm version, imports the lockfile and installs with `--frozen-lockfile`. The original npm lockfile stays in the project.
4. After installing, N27 checks the selected direct dependency directories and starts rollback if a required one is absent. Optional packages can legitimately be missing. N27 does not run the dependencies to check them.
5. Review the generated lockfile, check resolved versions and run your build, tests and application. A converted lockfile can differ from npm's resolution. Keep the npm fallback available until validation is complete.

N27 changes only the top-level `packageManager` value or appends that field if absent. It keeps existing whitespace, line endings and numeric literals elsewhere. A repeated or non-string manager field requires manual review. The backup keeps the original bytes.

For manual review, run `n27 import` in a clean copy without existing dependencies. It creates a pnpm lockfile without installing. Review the manifest and update `packageManager` to `pnpm@10.34.10` if your team approves. Then run `n27 install --frozen-lockfile`.

## Preserve the fallback

Add the following entries to a local Git exclude file or to the project's `.gitignore` before migration. N27 also creates local `.gitignore` and `.npmignore` files inside each new backup. Forced adds, custom packaging rules and other archive tools can still include private files. Review staged paths and release contents individually. Backups can contain private code and registry details.

~~~gitignore
.n27-migration-*/
.n27-migration.lock
node_modules/
~~~

An ordinary failed migration attempts to move partial output into the backup and restore original files. N27 stops if a file was edited unexpectedly or a target path cannot be restored safely.

If the process stops unexpectedly or reports incomplete recovery, keep the marker and all backups. Verify that no installer is running. Compare the project manifest and lockfiles with `package.json` and `npm-lock.original` in the backup. Recover into a **new directory** from your trusted source copy. Restore the npm lockfile under its original name there and use your original npm workflow. Validate the recovered copy before deciding what to retain. N27 never automatically prunes migration backups.

## Inspect migration backups

Run these read-only commands from the source checkout with Node.js 22 or later. Select one project. N27 looks only for immediate `.n27-migration-*` entries, without loading the package manager or executing project code.

~~~sh
node bin/n27.mjs backups ../web
node bin/n27.mjs backups --measure --redact --json ../web
node bin/n27.mjs backups --compare --redact ../web
~~~

New backups include a private `recovery.json` record. It preserves the original lockfile name (`package-lock.json` or `npm-shrinkwrap.json`) and SHA-256 digests of the saved `package.json` and `npm-lock.original`. The integrity column describes these two saved files only.

| Integrity | Meaning |
| --- | --- |
| `verified` | Both digests match the local record. |
| `unverified` | Both files exist without a record, as in older backups. Compare them with a trusted copy. |
| `changed` | At least one digest differs. Preserve all versions and investigate before recovery. |
| `unavailable` | A required file is missing or unreadable, a path is linked, or the record is invalid. |

These checks detect accidental edits. A person who can change both files and the record can replace the digests too. Verification does not cover package contents or guarantee that an install can be restored.

By default N27 skips the contents of dependency directories. With `--measure`, `originals` counts logical bytes and unique file bytes across the retained original `node_modules` directories. It excludes the active project, external store, saved manifests and locks, and partial installations in `failed-node_modules`. An unavailable backup makes the total `null`.

`--redact` replaces backup names with numbered labels and suppresses filesystem error details. Reports omit saved data and digests. A marker, changed files or unavailable records set `needsAttention` and exit code 1. A failed scan or invalid arguments also return 1. The command never restores files, removes markers or prunes backups.

### How much space do both installations use?

From alpha.10, `--compare` includes the original measurement and the active `node_modules`. Stop installers before comparing. N27 walks each tree once, skips directory links and counts each file ID once across the selection. Equal contents in separate files count separately.

| JSON field under `comparison` | Example | Meaning |
| --- | ---: | --- |
| `onlyActiveBytes` | 8 | Found in the active installation only |
| `sharedBytes` | 7 | Found in both the active installation and one or more backups |
| `onlyBackupBytes` | 13 | Found only in the retained originals, even if several backups share them |
| `combinedUniqueFileBytes` | 28 | Sum of the three rows above |

In this example the active installation accounts for 15 B and the originals account for 20 B. Adding them directly would count 7 B twice. Links elsewhere, filesystem compression and copy-on-write can all affect actual disk use. **Keep the backups intact.** These totals cannot predict free space after deletion.

If there is no retained original tree, `comparison` is `null`, `comparisonIssue` is `no-originals`, and the command succeeds without scanning the active install. An empty directory still counts as a tree. For other comparison issues, the command withholds size totals and exits with code 1.

| Issue | What to check |
| --- | --- |
| `operation-marker` | Look for a running operation or follow the recovery steps above. |
| `backup-changed`, `backup-unavailable` | Check the saved files and directories against a trusted copy. |
| `active-missing`, `active-unavailable` | Check whether the project has an accessible, physical `node_modules` directory. |
| `selection-changed`, `scan-failed` | Check access and retry after other programs stop modifying the trees. |

The directory checks detect common concurrent changes. They cannot provide an atomic filesystem snapshot. Older `unverified` backups can still be measured. Confirm their origin independently before relying on them.

## Limits

- Use a standalone project. Automatic migration excludes conflicting lockfiles, workspaces and linked dependency directories.
- A marker coordinates N27 commands. Other package managers and editors do not honor it.
- N27 disables install scripts and pnpmfile hooks. Packages with native builds or generated files may need a different installation workflow.
- Install only from trusted sources and configurations. N27 is not an isolation sandbox. Never run the installer as administrator just to work around a permission error.
- An offline install needs a populated store. Imports may need network access. Test `n27 install --offline --frozen-lockfile` in a second clean copy before relying on offline builds.

[中文迁移与恢复](adoption.zh-CN.md) · [Disk audit](audit.md) · [Back to N27](../README.md)
