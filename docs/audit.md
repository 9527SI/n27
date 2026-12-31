# Reading a disk audit

Run these commands from the N27 checkout. Only the selected projects need `node_modules`. The audit uses Node's built-in filesystem and hashing APIs and does not load the projects' packages or start pnpm.

~~~sh
node bin/n27.mjs audit --top 5 ../web ../api
node bin/n27.mjs audit --links-only ../web ../api
node bin/n27.mjs audit --json --redact ../web ../api
~~~

## Project file allocation

How much space does the filesystem allocate to the files in `node_modules`? In the [Inspect command builder](https://9527si.github.io/n27/#discover), select **Project file allocation**. With the N27 0.2.0 CLI installed, use `--allocation` with `audit`, `scan --measure` or `scan --duplicates`. The first two examples below use file metadata. The last also compares file contents.

~~~sh
n27 scan ./projects --measure --allocation --summary --json
n27 audit --links-only --allocation --redact ./web ./api
n27 scan ./projects --duplicates --allocation --html
~~~

Consider two installed projects. One has an 8,193-byte file. The other has a hard link to that file and an independent copy with identical contents. On Windows NTFS with Node.js 24.24.0 and the [published Inspect 0.1.0](inspect.md), the [test fixture](https://github.com/9527SI/n27/blob/main/scripts/verify-inspect.mjs) returned these totals.

| What you count | JSON field | Bytes |
| --- | --- | ---: |
| Three paths, including the hard link | `logicalBytes` | 24,579 |
| Two distinct file IDs | `uniqueFileBytes` | 16,386 |
| Filesystem blocks for those IDs | `allocation.bytes` | 24,576 |
| One extra copy confirmed by reading contents | `sameVolumeDuplicateBytes` | 8,193 |

Read these fields under `totals` for a folder scan and at the top level for an audit. The first two commands skip content comparison, so `sameVolumeDuplicateBytes` is `null`. Allocation counts each project file ID once. It excludes store-only files, recovery data and directories. With `--package`, only matching files count. Budgets still use file lengths. A missing block count gives `allocation: null`. Zero is a valid measurement.

Compare the same selection before and after [sharing](share.md). Check `partial` and exclusions before comparing scans. Compression and shared blocks can affect the measurements. Check volume free space and [recovery overhead](performance.md#existing-npm-installs) separately. To repeat the fixture from the source checkout, run `npm run test:inspect`. It checks both reports against the local filesystem's own block counts.

## Project and store allocation

**How much does a pnpm store add to the projects on disk?** In N27 0.2.0, replace `../store` with the [pnpm 10 store root or its `v10` directory](#include-a-shared-store) and the other paths with installed projects. Pause writes first. This read-only audit walks the store and skips content hashing.

~~~sh
n27 audit --links-only --allocation --include-store ../store --redact ../web ../api
~~~

Add `--json` to read these fields. Each distinct pair of volume and file ID counts once per selection.

| Field | What it counts |
| --- | --- |
| `allocation.bytes` | Allocated bytes in the selected project files. |
| `store.allocation.uniqueFiles` | Distinct file IDs in the store, including empty files. |
| `store.allocation.bytes` | Allocated bytes in the store, including packages outside the project selection. |
| `store.allocation.sharedBytes` | Allocated bytes for IDs seen in both places. |
| `store.allocation.combinedBytes` | Project allocation plus store allocation minus the shared allocation. |

In the [three-project NTFS benchmark](performance.md#allocated-file-blocks), the linked projects used 24,096,768 bytes and the store used 24,027,136 bytes. They shared 23,986,176 bytes. The combined allocation was **24,137,728 bytes**, so adding the store to that measurement increased the total by just **40,960 bytes**.

The byte counts are decimal strings. A missing file identity or block count on either side makes `store.allocation` null. Zero is a valid measurement. The [combined budget](#limit-projects-and-store-together) still checks file lengths in `store.combinedUniqueFileBytes`. Shared copy-on-write blocks, snapshots and filesystem overhead can affect actual free space.

To check for separate copies as well, replace `--links-only` with [`--compare-store`](#find-separate-copies-of-store-files). This reads file contents. A targeted [`--lookup-store`](#look-up-a-package-in-a-large-store) omits the full store walk and reports allocation for projects alone.

## Follow a long scan

Partial scans summarize unavailable entries by filesystem code. To investigate locally, run `n27 scan ./projects --paths --json` with the same exclusions and measurement options. It includes up to 1,000 relative paths. Do not publish this output. An unreadable folder may contain more projects.

From alpha.11, add `--progress` to the full CLI or Inspect. Keep the result on stdout for a script or report. Watch the file counts and content reads on stderr.

~~~sh
node bin/n27.mjs audit --progress --json --redact ../web ../api
~~~

N27 prints a line at each phase change and at most once per second during that phase. Lines show only the phase, number of selected project files, number of store files and bytes read for hashing. They omit names and paths. A scan can skip phases or check the store before comparing project files. The `complete` phase means the scan finished. A failed budget or folder check can still return exit code 2.

N27 rechecks the selected dependency and store directories after callbacks, before scanning the store and before accepting the final counts. A replacement, redirection or a change to their recorded timestamps can stop the scan. Pause concurrent installs. These checks cannot freeze an entire directory tree during traversal.

**Why can the read count be smaller or larger than the files?** Hard links and unmatched file lengths can avoid reads. A large file may need a [20 KiB sample](performance.md#large-files-of-equal-size) and a full comparison (16 KiB through alpha.18). Hashing the same buffer twice counts as one read. Store comparisons can read both sides. The counter excludes directory listings and metadata. It measures bytes requested and received by N27, even if the operating system served them from cache. With `--links-only` it stays at zero.

### Limit content reads

From alpha.19, use `--max-read-bytes` to put a ceiling on hashing during one content comparison. For example, to allow up to 64 MiB, choose **one** of these commands.

~~~sh
n27 scan ./projects --duplicates --max-read-bytes 67108864 --progress --summary --json
n27 audit --package typescript --lookup-store ./store --max-read-bytes 67108864 --progress --redact ./web ./api
~~~

All workers share the limit. N27 reserves enough bytes for the next sample or complete file before reading it. It charges each read of a sample, project file or store candidate, including repeated reads. Reusing an already verified hash costs no extra bytes. Directory listings, metadata, filesystem caching and read-ahead are outside this counter.

If the next operation would exceed the allowance, N27 stops with **exit code 1**, a path-free diagnostic on stderr and empty stdout. There is no partial report to interpret as zero duplicates. Narrow the selection for a future run. Each new command starts its own allowance, so do not automatically retry when a limit covers the whole task.

The value is a decimal byte count of up to 30 digits. Zero allows comparisons that require no content reads. For a metadata-only inventory, use `scan --measure` or `audit --links-only` without the flag. The `--max-duplicate-bytes` option checks a result after hashing and cannot cap the work needed to compute it.

## Offline HTML report

The `--html` option prints a self-contained report to stdout. Use a new filename. Both examples refuse to overwrite an existing file.

**Bash or zsh**

~~~sh
(set -C; node bin/n27.mjs audit --html --top 10 ../web ../api > n27-audit.html)
~~~

**PowerShell**

~~~powershell
node .\bin\n27.mjs audit --html --top 10 ../web ../api |
  Out-File -FilePath .\n27-audit.html -Encoding utf8 -NoClobber
~~~

Open the result locally. Switch between readable sizes and exact bytes with the unit selector. Set `N27_LANG` to `en`, `zh-CN`, `zh-TW`, `ja`, `de`, `es`, `fr` or `ru` before scanning. The page uses no JavaScript, tracking or external assets.

- The chart splits logical bytes into the first copy of each distinct content per volume, bytes reused by hard links and extra identical copies. Independent rounding can shift the displayed percentages slightly.
- Project numbers follow input order after removing repeated roots. Project bars show shares of logical bytes. The size ranking uses unique file bytes, and the duplicate rankings use extra bytes. Each ranking has its own row numbers.
- Add `--package typescript` for one package or `--links-only` to skip reading contents. In the latter case, the report shows file IDs and hard-link reuse only. Extra copies are unknown.
- HTML always omits paths, package names and examples. Counts, sizes and any budget remain visible. Review these before sharing. Use `--json` separately for automation.
- Check the exit code before opening the result. Redirection may create an empty file if the scan fails. A budget overrun still produces a complete report with exit code 2.

### Save a folder report

From alpha.17, use `scan --html` for projects under one folder. A first pass with `--measure` reads file metadata. Add `--summary` to omit individual projects. To compare file contents, replace `--measure` with `--duplicates`. For example, these commands show up to ten projects with independent copies and five package totals.

**Bash or zsh**

~~~sh
(set -C; n27 scan ../projects --duplicates --top-copies 10 --top-packages 5 --html > n27-folder.html)
~~~

**PowerShell**

~~~powershell
n27 scan ../projects --duplicates --top-copies 10 --top-packages 5 --html |
  Out-File -FilePath .\n27-folder.html -Encoding utf8 -NoClobber
~~~

Read **Coverage** first. Counts include all discovered projects, even when a ranking omits rows. If N27 reports a partial scan and exits with code 2, review the limits and inaccessible folders before comparing totals. Missing installations and skipped dependency folders have no measured size. A review flag is a prompt to investigate.

Project numbers follow discovery order. Bars show the share of each project's file-ID bytes in the last column. The default column counts files whose names are all in that project. [Extra copies](#rank-independent-copies) and [separate store matches](#find-project-copies-already-in-a-store) have different meanings. Assigned and unassigned bytes cover the full selection, including rows below the cutoff.

HTML omits paths and package names, including the argument to `--package`. It rejects `--paths`, `--package-names` and `--json`. Review sizes, counts and lockfile types before sharing. For a private inspection, repeat the same scan locally with `--paths` in place of `--html`. The numbers can change if the folder changes.

## Find the largest packages

One copy of a build tool can take more space than all your runtime dependencies combined. To spot it in a deployment copy, use this metadata-only scan in alpha.9 or newer. The command below runs from the source checkout.

~~~sh
node bin/n27.mjs audit --links-only --largest-packages 5 ../runtime
~~~

Three independent 4 MiB files under the same package name contribute 12 MiB. Three hard links to one 4 MiB file contribute 4 MiB. A package with no duplicates can still rank first. If a build tool is present, check who uses it and test a [fresh production install](migration.md#production-installs) before changing deployment settings.

| JSON field | What it counts |
| --- | --- |
| `largestPackages[].uniqueFileBytes` | File sizes grouped by the nearest physical package name across all versions. Each row includes `files` (distinct file IDs, including empty files) and, unless redacted, `name`. |
| `otherPackageUniqueFileBytes` | Bytes for named packages below the cutoff. |
| `unattributedUniqueFileBytes` | Files with no known package or with hard links across different package names in this selection. |

The rows plus both remaining amounts sum to project `uniqueFileBytes`. A store scan keeps its own totals. Sizes describe file lengths. Shared disk blocks and actual free space depend on the filesystem.

Choose 1–100 rows. Ties use ascending physical names. Use `--package` in a separate scan. To compare both rankings in one pass, omit `--links-only` and add `--top-packages`. The same bytes can appear in both rankings. Row numbers in an anonymous report only apply within that table.

~~~sh
node bin/n27.mjs audit --largest-packages 5 --top-packages 5 ../web ../api
~~~

To see **how much of each package already shares a file ID with your store**, add an explicit store path. This requires no content reads.

~~~sh
node bin/n27.mjs audit --links-only --largest-packages 5 --include-store ../store ../web ../api
~~~

Each row's `storeSharedBytes` is part of its `uniqueFileBytes`. Add the shared column, `otherPackageStoreSharedBytes` and `unattributedStoreSharedBytes` to recover `store.sharedBytes`. All three fields are absent without a store scan. A zero can also mean a different store or copy-on-write sharing. Check the [store scope](#include-a-shared-store) before interpreting the result.

## Rank packages

Starting with alpha.6, find which packages account for the most duplicate bytes. The alpha.5 downloads support individual package scans only.

~~~sh
node bin/n27.mjs audit --top-packages 5 ../web ../api
node bin/n27.mjs audit --top-packages 5 --top 10 --redact --json ../web ../api
~~~

Each row counts extra copies of identical content on one volume. For example, three independent 4 MiB copies in directories named `typescript` contribute 8 MiB, two extra files and one group. An additional hard link to one copy adds nothing. A license file whose copies appear under different package names counts toward the overall total and stays out of the package rows.

N27 uses the directory name below the nearest `node_modules`, including scopes. A content group needs the same valid name on every path, including hard-linked aliases. It can span several versions. No manifest or project code is loaded.

| JSON field | Bytes included |
| --- | --- |
| `topPackages[].duplicateBytes` | Extra bytes attributed to this name. Rows also include `duplicateGroups`, `extraFiles` and, unless redacted, `name`. |
| `otherPackageDuplicateBytes` | Attributed bytes below the requested cutoff. |
| `unattributedDuplicateBytes` | Groups spanning different names, generated files outside packages or unknown owners. |

These three amounts sum to `sameVolumeDuplicateBytes`. A `--top` file ranking describes the same data from another angle. Keep its totals separate. Budgets always use the complete scan.

Choose 1–100 rows. Ties use the physical name in ascending order. Combine with `--children`, `--top` or `--html`. HTML and `--redact` omit package names. Use `--package` separately to look at a single package, including files that have matching content in other packages. Both duplicate rankings require a full scan.

## Measure one package

Add `--package` to focus on one exact package directory name.

~~~sh
node bin/n27.mjs audit --package typescript --top 5 ../web ../api
node bin/n27.mjs audit --package @types/node --children ../projects --redact --json
~~~

The scanner counts files under matching physical package folders in npm trees and pnpm virtual stores. It crosses into nested `node_modules` to look for other instances, counting a nested dependency only if it also matches. Entry links do not add copies. The filter requires an exact, case-sensitive directory name. It accepts scopes and rejects version ranges, globs and paths.

The JSON result includes `matchedFolders` for each project and for the full scan. A zero means no matching physical directory was found. The totals, rankings and duplicate budget all use the filtered files. The report omits the input name, and `--redact` also removes example paths.

This measures directories, without reading manifests for identity. Three folders can hold three versions, three copies of one version or three views sharing hard-linked files. Aliases can appear under a different physical name. Use [refs](references.md) for installed pnpm version and dependency information.

## Check each project for a package folder

From alpha.11, use `--expect-folder` with `--package` to test each distinct project separately.

~~~sh
node bin/n27.mjs audit --links-only --package typescript --expect-folder present --redact ../web ../api
node bin/n27.mjs audit --links-only --package typescript --expect-folder absent --json --redact ../runtime
~~~

- **`present`** requires at least one matching physical directory in each selected project. Two matches in `web` cannot make up for a missing one in `api`.
- **`absent`** requires zero matching directories in every project. Even an empty directory fails this check. A [zero-byte limit](#limit-total-file-size) allows empty folders.

The command checks directory names. It skips symbolic links and junctions. It cannot establish whether Node can import a package, whether aliases exist or whether a specific version works. Verify the exact case of the name in a known development install before checking a deployment.

A mismatch returns 2. The diagnostic includes the count and up to ten numbered projects. JSON keeps the original scan, including each project's `matchedFolders`. Folder rules are independent of byte limits, so one run can report both failures.

## Compare sharing across projects

Use alpha.9 or newer to check which projects already share files. Give N27 two or more projects, or use [`--children`](#compare-a-folder-of-projects). Narrow the comparison to a single package when checking a migration.

~~~sh
node bin/n27.mjs audit --links-only --project-sharing ../web ../api ../worker
node bin/n27.mjs audit --links-only --project-sharing --package typescript --redact --json ../web ../api ../worker
~~~

If two projects hard-link the same compiler and the third has a separate copy, all three can report the same package size. The first two show the compiler under `sharedBytes`. The third shows it under `onlyHereBytes`. A full scan can also identify the extra copy by content.

| Field | What it counts |
| --- | --- |
| `sharedAcrossProjects.files`, `sharedAcrossProjects.bytes` | Files seen in two or more selected projects. Each device and file ID counts once, even across three projects or many paths. |
| `projects[].sharing.uniqueFileBytes` | File sizes after counting each ID once in this project. |
| `projects[].sharing.sharedBytes` | The part also present in other selected projects, by file ID. The HTML bars show this fraction. |
| `projects[].sharing.onlyHereBytes` | The rest of the project's bytes. Other hard links may exist outside the selection. |

Add the global shared bytes to the sum of all `onlyHereBytes` to recover `uniqueFileBytes`. Adding each project's `sharedBytes` would count the same file more than once. For example, three projects linking one 4 KiB file share 4 KiB, and avoid 8 KiB of extra file lengths across the three paths.

Only the chosen files participate. One project alone always reports zero bytes shared across projects, even with [a shared store](#include-a-shared-store). Files with an unknown identity are counted separately. Use [`--link-scope`](#check-for-links-outside-a-scan) to check for other links. None of these figures predict how much space deleting a project would free.

### Which files still have links elsewhere?

From alpha.14, combine `--project-sharing` with `--link-scope` to break down each project's **Only here** column. This is useful when an app has no files in common with the other selected apps but shares files with a store. You do not need the location of that store. The check uses file IDs and link counts, without searching for other paths.

~~~sh
n27 audit --links-only --project-sharing --link-scope --package typescript --redact ./web ./api
~~~

Read `projects[].sharing.onlyHereLinks` in audit JSON or `projects[].onlyHereLinks` in a measured folder scan. These three byte counts add up to `onlyHereBytes`.

| Field | Hard links recorded for each file ID |
| --- | --- |
| `withinScanBytes` | Every reported link was seen in this project. A file with three names inside the selection counts once. |
| `alsoOutsideBytes` | Another link exists outside the selected files. This can include a store, an unselected package or another checkout. |
| `unknownBytes` | The file ID or link count is unavailable. N27 counts each path separately. |

A file seen in two selected projects already contributes to `sharedAcrossProjects`, so it stays out of these three counts. Even if you also measure a store, the boundary is the selected project files. Do not add store matches to this breakdown.

For example, one 4 KiB file linked to a store and one independent 4 KiB file can both appear under **Only here**. The first contributes 4 KiB to `alsoOutsideBytes`. The second contributes 4 KiB to `withinScanBytes`. An application may still need both files. These are file lengths, and a copy-on-write clone can share underlying storage.

### Allocation within one project

From N27 0.3.0, compare the allocated blocks of files whose **every hard link** is in one project's selected files. Pause installers first. Both commands use metadata and skip content comparison.

~~~sh
n27 scan ./projects --measure --allocation
n27 audit --links-only --allocation --project-sharing --link-scope --redact ./web ./api
~~~

Add `--json` and read `projects[].withinProjectAllocatedBytes` for a folder scan or `projects[].sharing.withinProjectAllocatedBytes` for an audit. The text report shows allocation beside **all links here**. In the [NTFS example](performance.md#allocation-within-one-project), the files linked only inside one project had a combined length of 10,923 bytes and occupied 36,864 allocated bytes.

Each ID counts once even with multiple names. A link in a second project, in a store or outside a package filter excludes the ID from this figure. The scan never follows those names. `null` or a dash means the project lacks reliable metadata. Zero is a measured value. A partial scan covers only the observed files. `--summary` omits project rows and `--top` continues to rank by file length.

Use the project total for the whole selection. Summing the local rows leaves out shared files. Directory overhead, snapshots and copy-on-write sharing can all affect the free space after a deletion.

### Store matches by project

From alpha.12, add `--include-store PATH` to see which projects share file IDs with the store. Add `--compare-store` to see separate matches as well.

~~~sh
node bin/n27.mjs audit --project-sharing --include-store ../store --compare-store --redact ../web ../api ../worker
~~~

Suppose two projects link to the same 4 KiB store file. The third project has its own copy of those bytes. The store breakdown counts each project file ID in **one row**.

| Project file IDs | Total | Also in store by ID | Separate store copies |
| --- | ---: | ---: | ---: |
| Only in project-1 | 0 | 0 | 0 |
| Only in project-2 | 0 | 0 | 0 |
| Only in project-3 | 4 KiB | 0 | 4 KiB |
| Shared across projects | 4 KiB | 4 KiB | 0 |

The third project is the one to investigate. Compare import settings and volumes before trying a fresh install. Keep separate files for tools that modify dependencies.

- Each project's `onlyHereStoreSharedBytes` and `onlyHereStoreCopyBytes` are subsets of its `onlyHereBytes`. “Only here” refers to the selected projects. A file may still have a link in the store.
- `sharedAcrossProjects.storeSharedBytes` and `sharedAcrossProjects.storeCopyBytes` cover the IDs seen in multiple projects, including files shared by just two of the three.
- The columns add up to `uniqueFileBytes`, `store.sharedBytes` and `store.separateCopies.bytes`. Omit `--compare-store` and use `--links-only` to skip the final column and all file content reads.

[Open the numbered report](https://9527si.github.io/n27/copy.html#store-by-project) for the three-project benchmark.

## Check for links outside a scan

From alpha.8, N27 supports `--link-scope`. Use it when you have one checkout and want to know whether any of its files have other hard links. These examples read file metadata only.

~~~sh
node bin/n27.mjs audit --links-only --link-scope --redact ../web
node bin/n27.mjs audit --links-only --link-scope --package typescript --json ../web
~~~

Suppose a compiler file has three hard links. One is in the project, one is in a second project and one is in a store. A scan of the first project counts no hard-link reuse *within* the scan, because it sees just one path. The file's link count still tells N27 that another path exists. Its size appears once in `alsoOutside`. If you include both projects, it still appears there once, and now one extra path contributes to `hardlinkReuseBytes`.

Each row has a file count (`files`) and a decimal byte string (`bytes`). Together the three rows divide `uniqueFileBytes`. Do not add them to that total.

| Field | Interpretation |
| --- | --- |
| `linkScope.withinScan` | The observed paths account for every hard link reported by the filesystem, including ordinary files with a single name. |
| `linkScope.alsoOutside` | More hard links exist than paths observed. The other names may be in a store, an unselected project or a package excluded by your filter. |
| `linkScope.unknown` | No usable file ID or link count. Each affected path is counted individually. |

This flag alone never searches for the other names. The result cannot identify a particular store, certify a file is safe to change or predict free space. Even a single-link file can share blocks through copy-on-write. Pause installs before measuring. If two observations of a linked file disagree on size or link count, the check fails.

Combine the flag with a full audit for content comparison or use `--html` for a name-free report. The limits and package rankings still cover the original selection.

## Include a shared store

To check **which bytes are also in a particular pnpm store**, give N27 alpha.8 or newer a directory you control. Pass the store root or its `v10` directory. Relative paths start at the working directory.

~~~sh
node bin/n27.mjs audit --links-only --include-store ../store --redact ../web ../api
node bin/n27.mjs audit --links-only --package typescript --include-store ../store/v10 --redact --json ../web
~~~

Imagine your projects contain 10 bytes by file ID and the store contains 14. If 5 bytes belong to the same file in both places, the combined total is **10 + 14 − 5 = 19 bytes**. Adding more hard links to that file leaves the combined total unchanged. A separate file with identical contents still counts.

| Field | Meaning |
| --- | --- |
| `store.files`, `store.logicalBytes` | Regular file paths and their total length inside the selected store areas. |
| `store.uniqueFileBytes` | File lengths after counting each store file ID once. |
| `store.sharedFiles`, `store.sharedBytes` | Number and size of distinct files seen by device and file ID in both the selected project files and the store. |
| `store.combinedUniqueFileBytes` | Project `uniqueFileBytes` plus `store.uniqueFileBytes` minus `store.sharedBytes`. |

N27 reads metadata under `v10/files`, `v10/index` and, if present, `v10/projects`. It requires physical directories, skips nested links and junctions and reads no store contents by default. A missing store or required folder fails the scan. The audit never discovers a store from environment variables or package metadata. A large store can take time to walk.

**The store may contain unrelated packages.** Package filters, duplicate rankings and link scope apply only to the project files. Only the [combined limit](#limit-projects-and-store-together) includes the store. The second example measures overlap with TypeScript while counting the entire selected store. Review aggregate sizes and counts before sharing, even in a redacted or HTML report.

Pause installs and store maintenance during measurement. Files without a usable ID count separately. The numbers do not reveal who else uses the store or how much space a deletion would free. See the [controlled comparison](performance.md#including-the-store).

## Look up a package in a large store

From alpha.13, use `--lookup-store PATH` when you need matches for a few dependencies and do not need the size of the entire pnpm 10 store. Supply the store root or its `v10` directory on the same volume. Pause concurrent installs first.

~~~sh
n27 audit --lookup-store ../store --package typescript --project-sharing --redact ./web ./api
~~~

The scan hashes selected nonempty files with a usable file ID. It probes only the expected SHA-512 addresses in `v10/files`, including the executable variant. A shared file ID counts once. For a separate ID, N27 verifies file contents before counting a match. A stale filename alone is insufficient. Combine this mode with `--max-store-copy-bytes` for a budget or `--largest-packages` instead of a package filter to see the largest owners.

The JSON field `storeLookup` counts distinct addresses, regular files found at those addresses, shared file IDs and separate copies. This skips the store index, project records, empty files, nonstandard names and other devices. A zero result cannot prove that every file is shared. The store may be empty or use a different layout. No total store or combined size is reported.

For all links, metadata-only checks, or the cost of the whole store, use [`--include-store`](#include-a-shared-store) instead. The two modes are exclusive. Omit `--compare-store`, `--max-combined-bytes` and `--links-only` for a targeted lookup. With a small store or many large project files, the extra hashing can take longer than a full walk. [Reproduce the comparison](performance.md#targeted-store-lookup).

## Find separate copies of store files

A single checkout can have zero duplicate bytes in its own dependency tree and still contain a separate copy of every file in the store. From alpha.11, use the full comparison on one package first. Supply an explicit pnpm 10 store that you trust.

~~~sh
node bin/n27.mjs audit --include-store ../store --compare-store --package typescript --redact ../web
~~~

| Field | What it counts |
| --- | --- |
| `store.sharedBytes` | Project files already in the selected store under the same file ID |
| `store.separateCopies.bytes` | Project files with a different ID and verified matching contents in the store on the same volume |
| `store.separateCopies.files` | Distinct nonempty project files in that second group |

On Windows, a [single TypeScript install](performance.md#separate-copies-in-the-store) with `clone-or-copy` had 132 matching files totaling 23,625,066 bytes, with zero shared file IDs. A hard-linked install of the same package shared those 132 IDs and had zero separate matches.

**How to read this result.** Two independent copies of one 8 KiB file match 16 KiB in this comparison, while the project duplicate count is only 8 KiB. These numbers overlap. Do not add them. Reflinks may already share blocks. File modes, package identity and the need for independent writes all matter. Test a fresh installation before changing import methods. Never replace or delete files based on a match.

**What the check reads.** `--compare-store` requires `--include-store PATH` and cannot run with `--links-only`. N27 reuses the digests of same-size project files. For a length unique to one project file ID on its volume, the scan waits for an eligible store file of that length. If the ID is already known to be shared, it can skip that read. A SHA-512 content address selects possible matches under `v10/files`, including executable variants. A separate, full SHA-256 comparison checks the actual bytes. The check skips links during traversal and never opens index or project records in the store. Empty files, unknown file IDs and nonstandard store addresses are excluded from the match count. A missing match cannot establish that the content is absent everywhere.

This optional check leaves project totals and the file-ID measurement unchanged. The JSON field `store.separateCopies` is omitted unless requested. No hashes or store paths appear in the result.

### Store matches by package

From alpha.12, ask which large dependencies account for the separate copies found in the store comparison.

~~~sh
node bin/n27.mjs audit --include-store ../store --compare-store --largest-packages 5 ../web ../api
~~~

The list stays ordered by project file size, counting each ID once. For each package, `storeSharedBytes` counts IDs shared with the store. The new `storeCopyBytes` counts **different** IDs whose contents match the store. Both columns are subsets of `uniqueFileBytes`. Extra metadata, other volumes and content with no verified match can leave a remainder.

- Add `storeCopyBytes` from all rows, `otherPackageStoreCopyBytes` and `unattributedStoreCopyBytes` to recover `store.separateCopies.bytes`.
- If one ID appears under different package names, it belongs to the unattributed total. Two distinct IDs with identical contents can each count under their own package.
- Use `--redact` to hide package names. The HTML report always uses numbered rows. The breakdown reuses the comparison hashes.

In the [three-project benchmark](performance.md#separate-copies-in-the-store), TypeScript accounted for 70,875,198 of 70,950,453 matching bytes. Check the package's role before changing how it is installed.

### Count overlapping copies once

From alpha.18, when you compare contents with `--lookup-store` or `--include-store PATH --compare-store`, look for **Extra copies counted once**. A folder scan includes the same breakdown under `totals.copyBreakdown`. N27 uses the file IDs and hashes already collected.

Suppose two projects each keep an independent copy of an 8 KiB file. Both files match a third copy in the selected pnpm store. Within the projects one copy is a baseline, so the project duplicate count is 8 KiB. The store comparison counts both project copies, or 16 KiB. The overlap is 8 KiB, giving **16 KiB counted once**.

| Contents of the selected projects | Project duplicates | Separate store matches | Overlap | Counted once |
| --- | ---: | ---: | ---: | ---: |
| One independent file matching the store | 0 | 8 KiB | 0 | 8 KiB |
| Two independent files matching the store | 8 KiB | 16 KiB | 8 KiB | 16 KiB |
| One ID shared with the store and one independent copy | 8 KiB | 8 KiB | 8 KiB | 8 KiB |
| Two independent files with no verified store match | 8 KiB | 0 | 0 | 8 KiB |

Within a group of identical contents on one device, the project count reserves one baseline. A project file already linked to the store can serve as that baseline. The calculation keeps a single count per file ID, even if the store has both regular and executable entries for the same content.

In JSON, `copyBreakdown` has three disjoint byte strings. Sum `projectDuplicatesOnlyBytes`, `storeMatchesOnlyBytes` and `overlapBytes` to get `totalBytes`. The breakdown is absent without a store comparison and `null` when a nonempty project file lacks a reliable identity. A partial folder scan only covers verified matches. File lengths do not measure freeable space. Leave files in place and use a fresh installation to test sharing.

### Set a limit on separate copies

When a project should hard-link its TypeScript files to the store, use a zero limit to catch a switch to copies. [Try the limit on three measured projects](https://9527si.github.io/n27/#matches). The slider uses local sample data and converts MiB to a byte limit for the command.

~~~sh
node bin/n27.mjs audit --package typescript --expect-folder present --include-store ../store --compare-store --max-store-copy-bytes 0 --json --redact ../web
~~~

The check compares `store.separateCopies.bytes` with the limit. A match at the limit passes. Exceeding it returns code 2 with a complete report. N27 requires `--compare-store` explicitly, even when you supply a limit. Read `store.sharedBytes` as well. Selecting the wrong store or a different volume may yield zero matches and zero sharing. `--expect-folder present` can catch a missing package independently.

## Find projects under a folder

From alpha.13, `scan` looks for physical directories containing a regular `package.json`. Give it **one explicit directory**. Start with a folder you recognize. It prints project numbers, lockfile hints and installation status. This is a read-only inventory. It does not parse manifests, run package code or remove dependencies.

~~~sh
n27 scan ./projects --json
n27 scan ./projects --measure --progress
n27 scan ./projects --duplicates --max-depth 4 --json
~~~

- The default search does not enter dependency directories. Add `--measure` to count file IDs across the installed trees or `--duplicates` to also read and compare eligible file contents. The modes are exclusive. `totals` is absent when nothing was measured.
- `onlyHereBytes` counts file lengths seen in just one selected project. Other links may exist outside the selection. Shared IDs count once in `totals.uniqueFileBytes`. Neither that number nor `sameVolumeDuplicateBytes` predicts how much deleting anything would free.
- From alpha.14, [check for outside links by project](#which-files-still-have-links-elsewhere) in `onlyHereLinks` before ranking the results. The text report shows exact bytes and readable units.
- From alpha.14, `n27 scan ./projects --measure --top 10` shows up to ten installed projects. Use `--top N` (1–100) with either measurement mode. It ranks by `onlyHereLinks.withinScanBytes`, then by `uniqueFileBytes`, largest first. Ties keep discovery order. Files with external or unknown links add nothing to the first score. The total includes every measured project, even those outside the list.
- In JSON, `ranking.discovered` includes projects without an installed tree. `ranking.omitted` counts all hidden rows and `ranking.review` counts review flags across the inventory. The IDs stay in discovery order even in a ranked list. Omit both ranking options and `--summary` to see every row. Use `--max-projects` to bound discovery work. A display limit alone never makes a scan partial.
- `review` flags issues visible from metadata, including missing or mixed lockfiles, migration markers and linked dependency roots. A false value cannot prove that the project is standalone, safe to modify or reproducible. The scan finds package folders, including possible workspace members.
- Paths are hidden unless you request `--paths` for a local review. This reveals paths relative to the chosen root. Project numbers describe the current result only. Recheck the path, lockfile, local changes and backup before taking any action. Keep names, paths and logs out of shared reports.
- The search skips directory links, hidden folders starting with a dot, dependency and common output folders, system locations and other devices. For example, `node_modules`, `vendor`, `dist`, `build`, `coverage`, `out`, `target` and `AppData` are excluded during discovery. A volume scan also skips common system roots. Choose a specific project parent if its name would be skipped.
- From alpha.15, measurement also checks the selected device inside each dependency tree. A directory or file on another device is skipped before listing or hashing it. A repeated directory ID is skipped to avoid loops. If these checks prevent measurement, the report flags the project for review, sets `partial` and exits 2. Normal package symlinks remain excluded. Device IDs cannot distinguish every same-device bind mount.
- From alpha.15, an access denial or busy entry (`EACCES`, `EPERM`, `EBUSY`) while checking a dependency entry, opening a directory or opening a candidate file increments `skipped.unavailable`. Affected projects require review and the scan exits 2. Known file lengths still count when a content comparison could not open the file. Unread contents contribute nothing to verified matches. A zero score on a partial scan is inconclusive. Failed reads after opening, changed snapshots and other I/O errors still abort the measurement. Standalone `audit` and the GitHub Action always fail on these access errors.
- The starting directory has depth zero. The defaults for `--max-depth`, `--max-projects` and `--max-dirs` are 32, 500 and 100,000. The maximum values are 128, 5,000 and 1,000,000. Counts describe the selected scope only. When a limit cuts off discovery or a subdirectory is unavailable, `partial` is true and the exit status is 2. Check the skipped counts, narrow the scope and retry. Exit 1 means an error.

Only scan a whole volume when you intend to include it. Use a literal root and the separate `--volume` flag, for example `n27 scan D:\ --volume --progress` on Windows or `n27 scan / --volume --progress` on macOS or Linux. This can take a long time. Select other mounted filesystems separately by their physical mount directory. Pause concurrent file changes. Do not elevate permissions to enter restricted locations.

For a specific project, use [audit](#measure-one-package) to identify large dependencies and [doctor](migration.md#check-before-installing) to review install constraints. No scan result authorizes deletion. Keep development tools in the working tree and try an [offline runtime](migration.md#prepare-an-offline-runtime) in a new directory when you need a smaller deployment.

### Exclude project folders

From alpha.18, pass `--exclude` once per existing subfolder to leave it and all projects below it out of discovery and measurement. For example, to scan `./projects` but skip `./projects/archive` and `./projects/team/drafts`, run

~~~sh
n27 scan ./projects --exclude archive --exclude team/drafts --measure --summary --json
~~~

- Give up to 32 literal paths **relative to the selected root**. Quote names containing spaces. Use `/` on any system. Windows also accepts `\`. Absolute paths, parent steps, wildcard patterns and paths inside `node_modules` are invalid. Use the same options on every scan, including a follow-up with `--duplicates`.
- N27 checks directory metadata before listing any projects. A missing folder, link, junction, boundary with another device or overlap with another exclusion or the requested store stops the scan. If verification fails, check the paths or choose a narrower root. Keep the folders stationary while scanning.
- Excluded trees contribute no project rows. `skipped.excluded` combines explicit and built-in exclusions. Skipping one on purpose does not make the result partial. The report omits exclusion names. Paths you type can still appear in shell history.
- This controls project discovery. A file linked into an included project still counts there. Totals and rankings only cover the selected projects.

### Summarize a large folder

From alpha.16, add `--summary` to keep the report short when scanning many projects or using an agent.

~~~sh
n27 scan ./projects --summary --json
n27 scan ./projects --measure --summary --json
n27 scan ./projects --duplicates --package typescript --summary --json
~~~

- The JSON report leaves `projects` empty. Use `summary.discovered` for the number of projects found. It equals `installed` + `summary.missing` + `summary.skippedInstalls`. A missing dependency folder differs from an entry such as a link that N27 declines to measure.
- `summary.lockfiles` counts each project once by the lockfile names found. Multiple names for a single manager count once. Projects with more than one manager count as `mixed`. `none` means no known lockfile was found.
- `summary.review` counts projects flagged for review, including access issues found during measurement. Inspect `partial`, `skipped` and the exit code even if that count is zero.
- The scan does the same work. Project counts cover the full inventory, even with a package filter. Use `matchedProjects` and `totals` for the filtered measurements. To list projects, run again without `--summary` before adding `--paths`, `--top` or `--top-copies`.

### Rank packages across a folder

From alpha.16, scan an entire project folder before choosing a single package to investigate. The first command reads file metadata. The second also compares contents and ranks both packages and projects in one pass.

~~~sh
n27 scan ./projects --measure --largest-packages 5 --summary
n27 scan ./projects --duplicates --top-packages 5 --top-copies 5
~~~

- `--largest-packages N` ranks package directories by file length after counting hard links once. Use either measurement mode. A package can be large while contributing no extra copies.
- `--top-packages N` requires `--duplicates`. It assigns duplicate bytes to a package only when the names of the observed files agree. Hard links between packages and common files such as a license can prevent attribution.
- Use 1–100 for each list. You can combine both lists, including with `--summary` to omit individual project rows. Omit `--package` when ranking packages.
- Package names stay hidden. For local review add `--package-names` explicitly. `--paths` controls only project paths. A numbered package in one ranking need not be the same package at that position in another ranking.
- In JSON, read `totals.largestPackages` and `totals.topPackages`. The [size](#find-the-largest-packages) and [duplicate](#rank-packages) breakdowns include separate fields for other packages and unassigned bytes. These and the project ranking describe overlapping sets of files. Never add the rankings together.

For example, two apps might share all 132 TypeScript files while a third keeps a separate copy. In our [mixed install test](performance.md#separate-copies-in-the-store) TypeScript ranked first in both package lists. The copy ranking also identified the third app. Use a private local scan to check the names and paths before planning any change.

### Find one package across projects

From alpha.15, choose one folder and one exact name. Start with file IDs. To find a project with an independent copy, allow content comparison in the second command.

~~~sh
n27 scan ./projects --measure --package typescript
n27 scan ./projects --duplicates --package typescript --top-copies 5 --json
~~~

In the [TypeScript fixture](https://github.com/9527SI/n27/blob/main/scripts/check-typescript.mjs) all three projects have a physical compiler folder. Two share the same 23,625,066 bytes by file ID. The third holds an independent copy of those bytes. The second command ranks just that project. Three folders alone cannot tell you whether the files are shared.

- Use `--package` once with `--measure` or `--duplicates`. Exact, case-sensitive [physical names](#measure-one-package) such as `@types/node` work in npm's nested layout and pnpm's virtual store. The scan still visits directories to find nested packages. Files belonging to other packages stay out of size and content comparisons. A link to such a file counts as an outside link.
- `installed` includes every installed project in the inventory. `matchedProjects` counts the projects with at least one matching folder, including empty folders. Each measured row shows `matchedFolders`. `totals.matchedFolders` counts all matching folders, even multiple versions in one project. Without installed trees, `totals` remains absent.
- The report omits the filter name. The command itself may appear in shell history. `--top` omits projects without a matching folder. `--top-copies` also omits zero scores. Both keep the same totals. Check `partial` before interpreting an empty result. A package available through a link or workspace may have no physical folder in the selected trees.

### Rank independent copies

From alpha.15, find projects with extra copies of the same content even when the largest project contains only unique files.

~~~sh
n27 scan ./projects --duplicates --top-copies 10 --progress
~~~

This mode reads file contents. It reuses the duplicate scan's hashes. The scan groups distinct file IDs on the same device by size and SHA-256. For each group it reserves one known ID as a baseline. An ID shared across projects or linked outside its project takes priority as the baseline. Otherwise the first project in discovery order supplies it. This choice makes the count reproducible and does not identify an original file.

| Files with identical contents on one volume | Bytes attributed to projects |
| --- | --- |
| Three independent 8 MiB files in A, B and C | 8 MiB each to B and C when A comes first |
| A and B share an ID, C has an independent 8 MiB file | 8 MiB to C |
| Two different 8 MiB files each have links outside the selection | None. All 8 MiB of extra copies stay unassigned |

Only extra IDs with every link inside a single project add to its `extraCopyBytes`. Unknown IDs cannot act as a baseline or receive credit. Extra copies in the same project also count. The baseline and any additional hard links never count twice. If metadata is unavailable, inspect `totals.linkScope.unknown` before interpreting duplicate counts.

- Pass `--top-copies N` (1–100) with `--duplicates` only. Use `--top` separately to rank by file sizes. Copy ranking omits zero scores, breaks ties by larger unique file size and keeps discovery order for exact ties.
- `ranking.assignedBytes` includes results beyond the display limit. Add `ranking.unassignedBytes` to recover `totals.sameVolumeDuplicateBytes`. These fields require at least one measured project. Check `partial` and `ranking.review` even with an empty list.
- A high score is a reason to check which package could share a store on a fresh installation. Files with separate IDs might already share disk blocks. Keep the existing files intact.

### Find project copies already in a store

From alpha.17, use a folder and an explicit **local pnpm 10 store on the same volume**. The first example checks one dependency across projects. The second compares all installed packages and returns totals and a short package ranking.

~~~sh
n27 scan ./projects --duplicates --lookup-store ./store --package typescript --top-store-copies 5
n27 scan ./projects --duplicates --lookup-store ./store --largest-packages 5 --summary --json
~~~

Pass the store directory or its `v10` child. N27 skips the selected store during project discovery. It never selects a store from project configuration. The lookup checks [content addresses](#look-up-a-package-in-a-large-store) for the selected nonempty files. It reads candidate contents. It does not enumerate the store index or compute the entire store's size. A different volume, missing store layout, link in the selected store path or replacement of a checked directory stops verification.

| What you want to know | JSON field |
| --- | --- |
| How many project bytes already use the same file ID as the store? | `totals.storeLookup.sharedBytes` |
| How many use separate IDs with verified matching contents? | `totals.storeLookup.separateCopies.bytes` |
| Which separate IDs belong to only one project in this scan? | `projects[].onlyHereStoreCopyBytes` |
| How many of the separate bytes already span several projects? | `totals.sharedAcrossProjects.storeCopyBytes` |

`--top-store-copies N` ranks 1–100 projects by `onlyHereStoreCopyBytes` and omits zero scores. It requires `--lookup-store` and excludes `--summary`, `--top` and `--top-copies`. The ranking adds up all scored projects in `ranking.assignedBytes`, including those below the cutoff. The remaining `ranking.unassignedBytes` count matches shared by multiple projects once. Together they equal the separate store copies. Project duplicates can overlap these bytes. Never add both totals.

For example, if two apps link to the store and one app has a separate copy of the same compiler, only the third app scores. If two apps share one ID with each other but that ID is separate from the store, neither app receives that score. Use `--paths` only for local investigation. Check `partial` before using any result. Other hard links and copy-on-write can affect actual disk use. The scan changes no files.

## Compare a folder of projects

~~~sh
node bin/n27.mjs audit --children ../projects --top 5
node bin/n27.mjs doctor --children ../projects --redact
~~~

With `--children`, explicitly name one or more parent folders. N27 considers their immediate physical subdirectories with a regular `package.json`. It skips names starting with a dot, links, junctions and folders named `node_modules`. It never searches grandchildren for projects.

The audit includes children with a physical `node_modules` and scans each selected dependency tree as usual. Doctor also checks uninstalled projects and flags linked dependency directories. Pass individual project paths without `--children` to select a different set.

## One file, three paths

Suppose two projects contain the same 4 KiB file. Two paths are hard links to one file, and a third path is a separate copy. All three paths are on one volume. The report counts 12 KiB by path, 8 KiB by file ID, 4 KiB already shared and 4 KiB duplicated.

~~~json
{
  "projects": [
    { "root": "project-1", "files": 1, "logicalBytes": "4096" },
    { "root": "project-2", "files": 2, "logicalBytes": "8192" }
  ],
  "logicalBytes": "12288",
  "uniqueFileBytes": "8192",
  "hardlinkReuseBytes": "4096",
  "sameVolumeDuplicateBytes": "4096"
}
~~~

| Field | Meaning |
| --- | --- |
| `logicalBytes` | Sum of regular file lengths at every path visited. |
| `uniqueFileBytes` | Sum after counting a device and file ID once. If the filesystem supplies no usable ID, N27 counts the path separately. |
| `hardlinkReuseBytes` | Logical bytes minus unique file bytes. A link to a store outside the scan alone contributes zero. |
| `sameVolumeDuplicateBytes` | Sum of extra file lengths after grouping distinct files by device, size and SHA-256. A metadata-only scan returns `null` here. |
| `topDuplicates` | Optional list ordered by extra bytes, with `fileBytes`, `copies`, `duplicateBytes` and an example path unless redacted. |

JSON byte counts are decimal strings so scripts can convert them to `BigInt` without rounding. `--top N` accepts 1–100 and only limits the list. It never truncates the totals. `--links-only` skips the comparison and cannot be combined with `--top`.

## Limit individual packages

A 256 MiB deployment can meet its total budget even after one dependency grows from 8 to 40 MiB. From alpha.17, set separate limits for each installed package name. This example allows 32 MiB per name, at most 4 MiB of extra copies per name and 256 MiB in total.

~~~sh
n27 audit --max-package-bytes 33554432 --max-package-duplicate-bytes 4194304 --max-unique-file-bytes 268435456 --redact ../web ../api
~~~

N27 groups physical package names across all versions and selected projects. A file ID counts once per device. A group of same-volume duplicates counts toward a package only when every copy belongs to that one name. Unattributed bytes still count toward the corresponding overall limits. Add `--max-duplicate-bytes` to cap all extra copies together.

- For a quick size check, use `--links-only --max-package-bytes 33554432`. A duplicate limit needs content comparison.
- Each requested limit enables the first row of its ranking. Use `--largest-packages 5` or `--top-packages 5` to see more. Remove `--redact` only when you want to see local names and paths.
- For a single `--package NAME`, set [the total file size](#limit-total-file-size) or [the total duplicate limit](#set-a-duplicate-budget) instead.

Equality passes. A larger measurement exits with code 2 after writing the report. `--json` includes the measured rankings. `--html` shows each limit and its status without package names or paths. Use [the GitHub Action](github-action.md#set-a-per-package-limit) to check these limits after each install.

## Limit total file size

From alpha.7, N27 accepts `--max-unique-file-bytes`. N27 counts a file once per device and file ID, even when several paths hard-link it. A separate copy adds its full length. This measures selected file lengths and excludes the external store.

Suppose the built application runs without TypeScript. Even one 22 MiB copy of the compiler would pass a zero-duplicate check. Run the following from an N27 checkout to flag any nonempty files under physical TypeScript directories in the deployment copy.

~~~sh
node bin/n27.mjs audit --package typescript --links-only --max-unique-file-bytes 0 --redact --json ../runtime
~~~

The limit can also cover the entire dependency tree. Drop `--package typescript` and choose a limit based on a known deployment. Filters use exact directory names. A misspelled name or a package installed under an alias may yield zero matches. Check `matchedFolders` or [require a matching folder](#check-each-project-for-a-package-folder) when a package must exist. A missing `node_modules` directory is a scan error.

Combine the two project limits when comparing several projects. The next command allows 250 MiB by file ID and 25 MiB of separate duplicate content.

~~~sh
node bin/n27.mjs audit --max-unique-file-bytes 262144000 --max-duplicate-bytes 26214400 ../web ../api
~~~

Use `--links-only` with either file-ID limit to skip content comparison. Duplicate content remains unknown in that mode. With `--html`, each requested limit has its own status.

## Limit projects and store together

[Try a 32 MiB limit on the measured example](https://9527si.github.io/n27/#budget). Adjust the slider to see how three projects and a store compare with copies (90.28 MiB) and hard links (22.61 MiB). The page converts your limit to bytes and builds a command to run locally.

From alpha.10, `--max-combined-bytes` checks the total size of the selected project files and the [entire specified pnpm 10 store](#include-a-shared-store). For example, use a dedicated CI store to catch an increase in cached files even when the size of `node_modules` stays the same.

~~~sh
node bin/n27.mjs audit --links-only --include-store ../store --max-combined-bytes 262144000 --redact --json ../web ../api
~~~

The example allows 250 MiB. If the projects contain 150 MiB by file ID, the store contains 180 MiB, and they share 100 MiB of those files, N27 checks **230 MiB**. Each shared file ID counts once. Read `store.combinedUniqueFileBytes` in the JSON report.

- Always supply `--include-store PATH` explicitly. A missing or unreadable store fails the scan. N27 never guesses a store for this check.
- `--package` narrows only the project side. Even if no project folder matches, the entire selected store counts toward the limit. A shared developer store may contain unrelated packages.
- `--max-unique-file-bytes` and `--max-duplicate-bytes` still cover only project files. You can combine these limits with the [separate copy limit](#set-a-limit-on-separate-copies). Keep install settings, store contents and runner platform comparable when choosing thresholds.
- These byte totals exclude metadata caches outside the store. They measure file lengths. Disk allocation depends on the filesystem.

## Set a duplicate budget

~~~sh
node bin/n27.mjs audit --max-duplicate-bytes 104857600 --redact --json ../web ../api
~~~

This example allows 100 MiB of duplicate bytes. Choose a threshold based on comparable scans of your existing projects. Pass a nonnegative decimal integer in bytes, without units or leading zeros. A duplicate budget requires a full scan. You can still use `--top`.

| Exit code | Meaning |
| ---: | --- |
| 0 | The scan succeeded and all requested checks passed. |
| 1 | Invalid arguments or an incomplete scan. |
| 2 | The scan succeeded and a folder check failed or a byte limit was exceeded. |

When a limit is exceeded, stdout still contains the entire report. Each budget warning goes to stderr. A duplicate limit of zero permits existing hard links. The file-ID limit still counts one copy.

## Scope and privacy

- Use `--redact` for reports you plan to share. It replaces root paths with numbered labels and omits example paths. Review the counts too if the size or number of projects is confidential.
- N27 resolves explicit project paths, rejects linked `node_modules` roots, skips symlinks and junctions inside them, and rejects overlapping scans through `node_modules`. It does not follow links to external workspaces.
- From alpha.15, explicit audits stop before listing a repeated directory ID in the selected project and store trees. Each directory is identified by device and file ID when available. Hard-linked files remain eligible. A targeted store lookup stops if a content shard is mounted on a different device from the store files directory. [Folder scans](#find-projects-under-a-folder) can return partial results for repeated directories.
- Pause installs and editors before measuring. From alpha.15, observing the same hard-linked file ID with a different size, link count, modification time or change time stops the audit, even in `--links-only` mode. A change between observations can still go undetected, especially for files seen only once. Run against trusted local directories. A directory walk is not an atomic filesystem snapshot.
- By default, a full comparison streams candidates with matching device and size. From alpha.15, for files of at least 1 MiB, [different samples at either end](performance.md#large-files-of-equal-size) can rule out a match early. Earlier versions from alpha.10 read a prefix. Only matching whole-file SHA-256 digests count as duplicate content.
- Copy-on-write clones can have different IDs yet already share blocks. Compression and block sizes can affect [allocation](#project-file-allocation). Directory entries and backups are outside the counters. Only `--include-store` adds a separate store measurement.
- Never use a report as a deletion list. An independent copy may be mutable, built for another target or needed offline.

[Run the controlled comparison](performance.md#file-sharing) · [Back to N27](../README.md)
