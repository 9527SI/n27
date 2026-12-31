# Node.js API

N27 exports read-only functions for ESM consumers. `audit` and `doctor` are available from alpha.4, `backups` from alpha.10 and `scan` from alpha.16.

For a dependency-free scan from an N27 checkout, import from `./src/index.mjs`. Import from `@9527si/n27` for the full package from alpha.19 onward. GitHub archives through alpha.18 used `n27` as the module name. The command remains `n27`. Node.js 22 or newer is required.

## Make a duplicate budget visible in CI

~~~js
import { audit } from '@9527si/n27'

const report = await audit(['./web', './api'], { top: 5, redact: true })
console.log(JSON.stringify(report, null, 2))

const limit = 100n * 1024n * 1024n
if (report.sameVolumeDuplicateBytes !== null &&
    BigInt(report.sameVolumeDuplicateBytes) > limit) {
  console.error('Separate copies exceed our 100 MiB review threshold')
  process.exitCode = 1
}
~~~

The 100 MiB threshold is an example. Baseline the same projects and filesystem before setting a budget. Equal contents across different file IDs may already share blocks through copy-on-write. See [audit semantics](audit.md).

From alpha.16, [import N27 Inspect as a single file](inspect.md#use-the-single-file-as-a-library) for the same four functions without installing pnpm. For TypeScript, use the [matching declaration file](inspect.md#use-typescript-without-the-full-package) or the declarations included in the full package.

## Find projects from Node.js

Use `allocation: true` for `audit()` and for measured or duplicate scans. Read `report.allocation` or `report.totals?.allocation`. The result gives `uniqueFiles` and a decimal string `bytes` from project file blocks, counted once per volume and file ID. A null value means at least one required block count or identity was unavailable. The project total excludes store-only files, directory overhead and files omitted from a partial scan.

If an entry cannot be read, `unavailableByCode` groups failures by code. With `paths: true`, `unavailablePaths` includes up to 1,000 relative paths with `code` and `phase`. A failed dependency read can fall back to the project's node_modules path. These fields are absent when no such failures occurred.

Use `scan()` from alpha.16 to inventory one folder from an editor, a CI job or an agent. The result matches [`n27 scan --json`](audit.md#find-projects-under-a-folder). N27 leaves the project directories intact.

~~~js
import { scan } from '@9527si/n27'

const report = await scan('./projects', {
  mode: 'measure',
  package: 'typescript',
  summary: true,
  signal: AbortSignal.timeout(30_000)
})

const { installed, matchedProjects, partial, skipped, summary, totals } = report
console.log({ installed, matchedProjects, partial, skipped, summary })
if (totals) {
  console.log('Shared TypeScript bytes', totals.sharedAcrossProjects.bytes)
}
~~~

Use one explicit directory. Paths stay hidden unless you request `paths: true`. The default `scan(directory)` reads directory entries and project metadata. It does not enter dependency directories. It can discover possible workspace members. Lockfile names alone cannot establish whether an install can be reproduced.

| Option | Effect |
| --- | --- |
| `exclude` | From alpha.18, skip up to 32 existing [subfolders relative to the root](audit.md#exclude-project-folders). Pass a list such as `['archive', 'team/drafts']`. Invalid or overlapping selections reject the scan. |
| `mode: 'measure'` | Measure dependency files by file ID. Leaves `sameVolumeDuplicateBytes` at `null`. |
| `mode: 'duplicates'` | Also compare file contents. Required for `topCopies`, `topPackages` and `lookupStore`. |
| `package` | Measure one exact physical package name in either measurement mode. |
| `summary: true` | Return [aggregate project counts](audit.md#summarize-a-large-folder) and an empty `projects` array. Excludes paths and project rankings. |
| `top` or `topCopies` | Return 1–100 projects ranked by file bytes confined to a project or by [separate copies](audit.md#rank-independent-copies). Totals still cover the full selection. |
| `lookupStore` | From alpha.17, [verify matches](audit.md#find-project-copies-already-in-a-store) in an explicit same-volume pnpm 10 store. See `totals.storeLookup`. |
| `topStoreCopies` | From alpha.17, rank 1–100 projects by `onlyHereStoreCopyBytes`. Requires `lookupStore`. Excludes `summary`, `top` and `topCopies`. |
| `largestPackages`, `topPackages` | Return [package rankings](audit.md#rank-packages-across-a-folder) under `totals`. Each takes 1–100 and excludes `package`. `topPackages` requires `mode: 'duplicates'`. |
| `packageNames: true` | Include package names in the rankings. Project paths remain hidden unless `paths` is also set. |
| `maxDepth`, `maxProjects`, `maxDirs` | Bound discovery. Defaults are 32 levels, 500 projects and 100,000 directories. |
| `volume: true` | Required only when passing an explicit, literal drive root. |
| `signal` | Cancel via an AbortSignal. Cancellation rejects with an `AbortError`. |
| `maxReadBytes` | In `duplicates` mode, [limit hashing reads](audit.md#limit-content-reads) across projects and the store. Accepts a nonnegative safe integer or a `bigint` up to 30 decimal digits (alpha.19+). |
| `onProgress` | Receive frozen, anonymous counts. The `discovery` phase reports `directories` and `projects`. Measurement phases use `AuditProgress`. N27 awaits each callback. |

Check `partial` and `skipped` before comparing results. A discovery limit or recoverable access issue can produce a partial report. Exceeding `maxReadBytes` rejects with a `RangeError` whose `code` is `N27_READ_LIMIT`, without returning a report. `totals` is absent if no project was measured. Errors from the filesystem and progress handlers reject with a generic message to keep paths and private callback data out of logs. Unknown option names are rejected.

With alpha.18+, see [how project duplicates and store matches overlap](audit.md#count-overlapping-copies-once) in `report.copyBreakdown` for audits or `report.totals?.copyBreakdown` for folder scans. Check `partial` before comparing folder reports.

## API reference

### `await audit(paths, options?)`

Pass a nonempty array of project paths. Each project needs a physical `node_modules` directory. Duplicate roots count once. Overlapping roots through a dependency tree cause an error.

| Option | Effect |
| --- | --- |
| `redact: true` | Replace project paths with numbered labels, omit package names and file examples and hide paths in filesystem errors. |
| `linksOnly: true` | Skip content reads. The duplicate-byte field is `null`. |
| `projectSharing: true` | From alpha.9, [Measure sharing across projects](audit.md#compare-sharing-across-projects) with or without content comparison. |
| `linkScope: true` | From alpha.8, [check for other hard links](audit.md#check-for-links-outside-a-scan) using file metadata. Works with either audit mode. |
| `includeStore: '../store'` | From alpha.8, [measure a pnpm 10 store](audit.md#include-a-shared-store) and its overlap with selected project files. Accepts a store root or its `v10` directory. |
| `top: 5` | Include up to five duplicate groups. Use an integer from 1 to 100. Requires a full scan. |
| `lookupStore: path` | From alpha.13, [look up selected addresses](audit.md#look-up-a-package-in-a-large-store) without listing the store. Excludes `includeStore`, `compareStore` and `linksOnly`. |
| `compareStore: true` | From alpha.11, [verify separate copies](audit.md#find-separate-copies-of-store-files) against the specified store. Requires `includeStore` and a full scan. |
| `largestPackages: 5` | From alpha.9, [Rank packages by file ID bytes](audit.md#find-the-largest-packages). Use 1–100 without `package`. Works with `linksOnly`. |
| `topPackages: 5` | From alpha.6, [rank packages](audit.md#rank-packages) by duplicate bytes. Use 1–100 without `package` or `linksOnly`. |
| `maxReadBytes` | From alpha.19, [limit hashing reads](audit.md#limit-content-reads) across all phases. Pass a nonnegative safe integer or `bigint` up to 30 decimal digits. Omit with `linksOnly`. Exceeding the allowance rejects with `RangeError` and `code` equal to `N27_READ_LIMIT`. |
| `onProgress(event)` | From alpha.11, receive [anonymous scan progress](audit.md#follow-a-long-scan) without changing the returned report. |
| `signal: AbortSignal.timeout(30000)` | Stop the scan after 30 seconds or supply your own controller's signal. |
| `package: 'typescript'` | Limit project files to an exact [package folder name](audit.md#measure-one-package) and include `matchedFolders` per project and in the totals. |

Returns a Promise of `AuditReport`. JSON byte counts are decimal strings. Input and filesystem errors reject the Promise.

Use the optional callback to display progress separately from the report.

~~~js
const report = await audit(['../web', '../api'], {
  redact: true,
  onProgress({ phase, projectFiles, storeFiles, contentBytesRead }) {
    console.error(phase, projectFiles, storeFiles, BigInt(contentBytesRead))
  }
})
~~~

Each frozen `AuditProgress` snapshot contains cumulative counts and one phase (`projects`, `comparing`, `store`, `verifying` or `complete`). Only requested work runs. With no store selected, `storeFiles` stays at zero. File counts include hard-linked paths. The decimal byte string counts actual hashing reads, including prefixes and the store. Progress callbacks run one at a time. An asynchronous callback can slow the scan. Throwing or returning a rejected promise stops it. With `redact`, errors from the callback are also hidden.

For a quick review of an installed runtime directory, use alpha.9 or newer to list the largest packages. Each `PackageFootprint` includes a file count and the total bytes after counting each file ID once. Redacted reports omit the name.

~~~js
const sizes = await audit(['./runtime'], { linksOnly: true, largestPackages: 5 })
for (const pkg of sizes.largestPackages) {
  console.log(pkg.name, pkg.files, BigInt(pkg.uniqueFileBytes))
}
~~~

With `projectSharing: true`, the totals count each common file ID once. Project rows include those files in every project where they appear. This example prints each project's distinct bytes and the portion seen only there in this selection.

~~~js
const installs = await audit(['./web', './api'], {
  linksOnly: true, projectSharing: true, linkScope: true, allocation: true, redact: true,
})
console.log(installs.sharedAcrossProjects)
for (const { root, sharing } of installs.projects) {
  console.log(root, sharing.uniqueFileBytes, sharing.onlyHereBytes)
  console.log(sharing.withinProjectAllocatedBytes ?? 'unknown')
}
~~~

With `allocation`, `projectSharing` and `linkScope`, N27 0.3.0+ also reports [allocation within one project](audit.md#allocation-within-one-project) as a decimal byte string or `null` for unavailable metadata. A measured `scan()` with `allocation: true` returns it directly on each measured project row. The existing `onlyHereLinks` counters and rankings still use file lengths.

From alpha.12, use `projectSharing` with `includeStore` for a [breakdown by project](audit.md#store-matches-by-project). Each file ID counts in one group. For example, calculate how many bytes each project adds beyond the other selected projects and the store, counting by file ID.

~~~js
const withStore = await audit(['./web', './api'], {
  projectSharing: true, includeStore: '../store', linksOnly: true, redact: true
})
for (const { root, sharing } of withStore.projects) {
  console.log(root, BigInt(sharing.onlyHereBytes) - BigInt(sharing.onlyHereStoreSharedBytes))
}
~~~

For a full content comparison, replace `linksOnly: true` with `compareStore: true`. Add `projects[].sharing.onlyHereStoreCopyBytes` across projects to `sharedAcrossProjects.storeCopyBytes` to recover the separate-copy total. This measurement does not predict how much free space a change will create.

With `linkScope: true`, the report includes `linkScope.withinScan`, `linkScope.alsoOutside` and `linkScope.unknown`. Each row has `files` and `bytes`. The byte counts sum to `uniqueFileBytes`.

~~~js
const report = await audit(['./web'], { linksOnly: true, linkScope: true, redact: true })
console.log(report.linkScope.alsoOutside.bytes)
~~~

With `includeStore`, the optional `store` result includes bytes seen in both places and the combined size by file ID. When `largestPackages` is also set, each row includes the subset `storeSharedBytes`. The default content comparison covers project paths only. A package filter limits the project files, while the store scan still includes unrelated packages.

~~~js
const { store } = await audit(['./web', './api'], {
  includeStore: '../store', linksOnly: true, allocation: true, redact: true
})
console.log(store.sharedFiles, store.sharedBytes, store.combinedUniqueFileBytes)
if (store.allocation) {
  const { bytes, sharedBytes, combinedBytes } = store.allocation
  console.log('Allocated across projects and store', combinedBytes)
  console.log('Allocated in store only', BigInt(bytes) - BigInt(sharedBytes))
}
~~~

Starting in 0.2.0, `includeStore` with `allocation: true` adds [`store.allocation`](audit.md#project-and-store-allocation). Its `uniqueFiles` counts distinct store file IDs. The three byte fields are decimal strings for allocated blocks. A missing block count or identity on either side makes the whole field `null`. Omit `allocation` to skip this measurement. Byte budgets continue to use file lengths.

With `lookupStore` the result has `storeLookup` instead of `store`. It includes `addresses` (distinct hashes probed), `files` (paths found), `sharedFiles`, `sharedBytes` and `separateCopies`. It omits store and combined sizes. The same project and package breakdowns apply to these targeted matches.

When `compareStore` is enabled, `store.separateCopies` counts nonempty project file IDs with verified content matches in the store on the same device. It excludes files with an ID already shared with the store. This can overlap with `sameVolumeDuplicateBytes`.

~~~js
const scan = await audit(['./web'], {
  package: 'typescript', includeStore: '../store', compareStore: true, redact: true
})
const copies = scan.store.separateCopies
console.log(copies.files, BigInt(copies.bytes))
~~~

From alpha.12, combine `largestPackages` with `compareStore` to [account for separate matches by package](audit.md#store-matches-by-package). Each row includes `storeCopyBytes`. Add the totals below the cutoff and with no single owner to check the result.

~~~js
const ranked = await audit(['./web'], {
  largestPackages: 5, includeStore: '../store', compareStore: true, redact: true
})
const remaining = BigInt(ranked.otherPackageStoreCopyBytes) + BigInt(ranked.unattributedStoreCopyBytes)
const total = ranked.largestPackages.reduce((sum, row) => sum + BigInt(row.storeCopyBytes), remaining)
console.log(total === BigInt(ranked.store.separateCopies.bytes))
~~~

Cancellation stops scheduling work, lets pending filesystem calls finish and closes open files before rejecting. The caller receives the signal's reason unless `redact` is enabled, in which case a generic `AbortError` keeps any private text in the reason out of the error. A cancelled scan never returns partial totals.

### `doctor(paths, options?)`

~~~js
import { doctor } from '@9527si/n27'

const report = doctor(['./web', './api'], { redact: true })
for (const project of report.projects) {
  console.log(project.root, project.status, project.findings.map(f => f.code))
}
if (report.blocked) process.exitCode = 1
~~~

This synchronous function returns a `DoctorReport` with per-project checks and a count of filesystem volumes. Set `store` to an absolute directory to check it without changing the environment. Otherwise N27 uses `N27_STORE_DIR` if set. `redact` hides project paths. Unreadable projects are reported as blocked, allowing the remaining projects to be inspected. Invalid argument types throw.

Set `production: true` to check a [deployment copy](migration.md#production-installs). The result includes `production: true` and flags a missing pnpm lockfile or an existing full installation. From alpha.8, set `omitOptional: true` alone or with `production` to check a [selection without optional dependencies](migration.md#optional-dependencies). The result includes `omitOptional: true` and blocks an existing installation that includes optional dependencies. A recognized installation exposes only the three selection booleans in `project.included` for regular, development and optional dependencies.

From alpha.12, pass `{ installed: true }` to [check required direct pnpm packages](migration.md#check-installed-dependencies). The synchronous report includes `installed: true`. A project without a recognized installation is blocked. Projects blocked during preflight skip the direct check.

~~~js
const status = doctor(['./runtime'], { installed: true, production: true, redact: true })
const counts = status.projects[0].direct
if (counts) console.log(counts.verified, counts.external, counts.failed)
if (status.blocked) process.exitCode = 1
~~~

When available, `project.direct.required` equals `verified + external + failed`. External links require manual review. The first 12 failures are in `problems`, each with a `reason` and a package `name` when valid and unredacted. `omitted` counts additional failures. Check the report's `blocked` flag even if no direct counts are available.

### `backups(project, options?)`

~~~js
import { backups } from '@9527si/n27'

const report = await backups('./web', {
  redact: true, compare: true, signal: AbortSignal.timeout(30_000)
})
if (report.comparison) {
  const { onlyActiveBytes, sharedBytes, onlyBackupBytes } = report.comparison
  console.log(BigInt(onlyActiveBytes) + BigInt(sharedBytes) + BigInt(onlyBackupBytes))
} else {
  console.log(report.comparisonIssue)
}
if (report.needsAttention) process.exitCode = 1
~~~

Pass one explicit project path. The promise returns a `BackupReport`. By default it checks only the saved manifest, npm lockfile, recovery record and directory layout. `measure: true` counts retained original dependencies. `compare: true` also measures the active tree and counts shared file IDs once. See the [field definitions and issue codes](migration.md#how-much-space-do-both-installations-use). Redaction replaces backup names with numbered labels. Cancellation follows the same rules as `audit`.

None of the functions invoke a package manager or change the process exit code. See the [type declarations](../src/index.d.mts) for option, result and finding types.
