# N27 Inspect

Inspect is a single JavaScript file for discovering Node.js projects and checking their dependencies.

| Question | Command |
| --- | --- |
| Which projects have dependencies installed? | [`scan` from alpha.13](audit.md#find-projects-under-a-folder) |
| Where are the duplicate files? | `audit` |
| What might block an installation? | `doctor` |
| How much old dependency data did migration retain? | `backups` |

It needs Node.js 22 or newer and runs offline. It includes no package manager, installation code or registry client. Use the [full CLI](../README.md#installation) to install dependencies or list installed package references.

## Run the file

Use the `n27-inspect-*.mjs` asset and `SHA256SUMS` from the **same** [release](https://github.com/9527SI/n27/releases). [Verify the digest](releases.md#verify-a-download) before running any downloaded code. Earlier previews through alpha.4 have no Inspect asset. The examples below use the 0.3.0 filename.

~~~sh
node n27-inspect-0.3.0.mjs --version
node n27-inspect-0.3.0.mjs scan ../projects --measure --allocation
node n27-inspect-0.3.0.mjs scan ../projects --measure --progress
node n27-inspect-0.3.0.mjs scan ../projects --measure --allocation --summary --json
node n27-inspect-0.3.0.mjs scan ../projects --measure --top 10
node n27-inspect-0.3.0.mjs scan ../projects --measure --largest-packages 5 --summary
node n27-inspect-0.3.0.mjs scan ../projects --duplicates --top-packages 5 --top-copies 5
node n27-inspect-0.3.0.mjs scan ../projects --duplicates --summary --json
node n27-inspect-0.3.0.mjs scan ../projects --measure --package typescript
node n27-inspect-0.3.0.mjs scan ../projects --duplicates --package typescript --top-copies 5
node n27-inspect-0.3.0.mjs doctor --redact ../web ../api
node n27-inspect-0.3.0.mjs doctor --installed --redact ../web ../api
node n27-inspect-0.3.0.mjs audit --links-only --project-sharing --redact ../web ../api
node n27-inspect-0.3.0.mjs audit --links-only --largest-packages 5 ../web ../api
node n27-inspect-0.3.0.mjs audit --top 5 --redact ../web ../api
node n27-inspect-0.3.0.mjs audit --links-only --link-scope --redact ../web
node n27-inspect-0.3.0.mjs audit --links-only --allocation --include-store ../store --redact ../web ../api
node n27-inspect-0.3.0.mjs audit --top-packages 5 --redact ../web ../api
node n27-inspect-0.3.0.mjs audit --include-store ../store --compare-store --progress --redact ../web
node n27-inspect-0.3.0.mjs audit --include-store ../store --compare-store --project-sharing --largest-packages 5 --redact ../web ../api
node n27-inspect-0.3.0.mjs audit --lookup-store ../store --package typescript --project-sharing --redact ../web ../api
node n27-inspect-0.3.0.mjs audit --package typescript --json --redact ../web ../api
node n27-inspect-0.3.0.mjs audit --links-only --package typescript --expect-folder absent ../runtime
node n27-inspect-0.3.0.mjs backups --compare --redact ../web
~~~

Select **Project file allocation** in the [command builder](https://9527si.github.io/n27/#discover) to add `--allocation` to a measured scan or audit. [Compare three paths, two file IDs and one duplicate](audit.md#project-file-allocation) to see how file lengths and allocated blocks differ.

From 0.3.0, a measured scan with `--allocation` shows the [allocated blocks of files linked only inside each project](audit.md#allocation-within-one-project). Read `projects[].withinProjectAllocatedBytes` in JSON. A project that shares a compiler with its store can have a small local allocation even when the compiler is large.

From 0.2.0, combine `--allocation` with `--include-store` to [count allocated blocks across projects and a pnpm 10 store](audit.md#project-and-store-allocation). The example above skips hashing. With `--json`, read `store.allocation.combinedBytes` for the total after subtracting the hard-link overlap. If `store.allocation` is `null`, the measurement is unavailable. A targeted `--lookup-store` measures project allocation only.

Replace the paths with your own projects. Only `audit` requires installed dependencies. Pass `--help` after a command for usage and examples. Choose a language with `N27_LANG` or run `help audit zh-CN`.

- From alpha.12, add `--installed` to `doctor` to [check required direct dependencies](migration.md#check-installed-dependencies) in pnpm projects. This requires an existing installation and skips external link targets.
- In a store comparison, [check the overlap](audit.md#count-overlapping-copies-once) between project duplicates and separate store matches before quoting a total (alpha.18+).
- From alpha.19, [limit hashing reads](audit.md#limit-content-reads) with `--max-read-bytes 67108864` for a 64 MiB allowance. The limit covers all selected projects and store reads together.
- From alpha.18, [exclude project folders](audit.md#exclude-project-folders) by adding `--exclude archive --exclude team/drafts` to a scan. Replace both examples with existing subfolders of the selected root.
- From alpha.17, [save a private folder report](audit.md#save-a-folder-report) with `scan ../projects --measure --top 10 --html`. Use a new UTF-8 file for stdout.
- From alpha.17, [set a limit per package](audit.md#limit-individual-packages). For a fast 32 MiB check, run `audit --links-only --max-package-bytes 33554432 --redact`.
- From alpha.17, [compare a folder with a pnpm 10 store](audit.md#find-project-copies-already-in-a-store) with `scan ./projects --duplicates --lookup-store ./store --top-store-copies 5`. Supply both paths explicitly.
- From alpha.16, [rank packages across a folder](audit.md#rank-packages-across-a-folder) with `scan ../projects --measure --largest-packages 5 --summary`. To compare contents, use `scan ../projects --duplicates --top-packages 5 --top-copies 5`. Keep package names private unless needed.
- From alpha.15, [measure a single package](audit.md#find-one-package-across-projects) with `scan ../projects --measure --package typescript` or [rank independent copies](audit.md#rank-independent-copies) with `scan ../projects --duplicates --top-copies 5`.
- From alpha.11, [follow a long scan](audit.md#follow-a-long-scan) with `--progress`. It writes only counts and scan phases to stderr.
- For a faster audit, use `--links-only`. It skips file contents and leaves duplicate bytes unknown.
- From alpha.11, use `--include-store ../store --compare-store` for a [content comparison](audit.md#find-separate-copies-of-store-files). This reads the selected project files and candidate store files. Omit `--links-only`. From alpha.12, add [`--largest-packages 5`](audit.md#store-matches-by-package) to break down those matches by package or [`--project-sharing`](audit.md#store-matches-by-project) to identify the affected projects. Add [`--max-store-copy-bytes 0`](audit.md#set-a-limit-on-separate-copies) to flag any separate match.
- From alpha.11, [require or exclude a matching directory in each project](audit.md#check-each-project-for-a-package-folder) with `--package NAME --expect-folder present` or `--expect-folder absent`.
- From alpha.10, [compare the current installation with migration backups](migration.md#how-much-space-do-both-installations-use) and [set a combined limit for projects and the store](audit.md#limit-projects-and-store-together).
- From alpha.9, [compare project sharing](audit.md#compare-sharing-across-projects) or [find large packages](audit.md#find-the-largest-packages) without hashing. Keep package names visible locally to identify them or add `--redact` before sharing.
- From alpha.8, add [`--link-scope`](audit.md#check-for-links-outside-a-scan) to learn whether files have other hard links. It works with a single project and needs no store path.
- Use [`--include-store PATH`](audit.md#include-a-shared-store) only when you want a specific pnpm 10 store measured. Replace `../store` with its actual location. The full CLI's `n27 store path` command can show the current engine selection. A store can include packages used by other projects.
- To create an [offline report](audit.md#offline-html-report), select `--html` and save stdout as UTF-8 to a new file. Names and paths are omitted. Counts, sizes and budgets remain visible.
- Keep installation tools and editors idle during measurement. Inspect reads project metadata, and a full audit reads selected file contents. Choose only directories you trust. See [scope and privacy](audit.md#scope-and-privacy).
- A partial discovery scan returns exit code 2 with the projects found so far. A budget overrun or folder mismatch also returns 2 with the completed report. Invalid arguments, incomplete checks and blocked projects return 1. See [backup status](migration.md#inspect-migration-backups) for migration-specific findings.

## Use the single file as a library

Starting with **alpha.16**, the same verified Inspect download works as an ES module. You can use it in a script without installing the CLI or pnpm. Keep Node.js 22+ available. Save the verified `.mjs` file as `n27-inspect.mjs` next to your script, or replace the import below with its actual filename. Earlier downloads start the CLI on import.

~~~js
import { scan } from './n27-inspect.mjs'

const report = await scan('./projects', { mode: 'measure', summary: true })
if (report.partial) {
  console.warn('Incomplete inventory', report.skipped)
} else {
  console.log('Projects found', report.summary.discovered)
  console.log('File bytes by ID', report.totals?.uniqueFileBytes ?? '0')
}
~~~

The four [read-only functions](api.md) are `scan`, `audit`, `doctor` and `backups`. They use the same options as the full package. The single file has no install commands. Importing it leaves the host's arguments, output and exit status alone. For private data, keep the default scan output or set `redact: true` on the other functions.

### Use TypeScript without the full package

Download the optional `n27-inspect-*.d.mts` declaration from the same alpha.16 or later release. [Verify both files](releases.md#verify-a-download) and put them in one folder with matching base names. For example, if you rename the JavaScript file to `n27-inspect.mjs`, rename the declaration to `n27-inspect.d.mts`. Keep importing from the `.mjs` path. The declaration has no runtime cost.

~~~ts
import { scan, type ScanReport } from './n27-inspect.mjs'

const inventory: ScanReport = await scan('./projects', { summary: true })
console.log(inventory.installed, inventory.partial)
~~~

The build checks these declarations with TypeScript's strict mode and NodeNext module resolution. The public download test compares the declaration with the one in the full package byte for byte.

## Reproduce the build

Maintainers can run this from the repository with Node.js and npm. The first run needs access to the npm registry or a populated cache for the locked build tools.

~~~sh
npm run test:inspect
~~~

The check installs the [build dependencies](https://github.com/9527SI/n27/blob/main/packaging/inspect/package-lock.json) in a temporary directory with install scripts and optional dependencies disabled. It bundles only the read-only entry and selected modules, validates imports, builds twice, compares the bytes and exercises the result without file-write or child-process grants under [Node's permission model](https://nodejs.org/api/permissions.html). These checks help catch regressions. They cannot establish the trustworthiness of an arbitrary file.

To keep a verified build, append `-- --export`. The script writes the module and declaration to `dist` and refuses to replace an existing file. Normal installs and source audits skip these build tools.

Inspect retains the MIT notice. Alpha.11 introduced [Terser](https://terser.org/docs/options/) for formatting. Alpha.12 added shorter local names while keeping top-level bindings, function names and class names. Alpha.14 introduced syntax and control-flow rewrites. In 0.3.0, local function names can also be shortened. Top-level names and class names stay intact. Property renaming and unsafe transformations remain disabled.

Alpha.15 stored shared HTML field names once. Alpha.16 introduced [Brotli](https://nodejs.org/api/zlib.html) compression for the help and report translations. Alpha.18 extended it to static report CSS and command examples. Since alpha.19 the examples and translations share one compressed block. In 0.2.0, that block also includes command usage strings. The CSS uses a separate block. Only static JSON data is packed. Each block decodes to less than 64 KiB. The builder verifies each source table after decoding and limits decompression to the exact original byte length.

The builder checks named imports and top-level bindings before and after compression. It compares exit codes, help translations, report output and deterministic diagnostics against the original bundle, and checks reports in all eight languages against the source renderer. It also imports the generated file under a host with its own CLI arguments and checks all four library functions. See the [readable source](https://github.com/9527SI/n27/tree/main/src) to review how the audit works.

[Audit guide](audit.md) · [Preflight checks](migration.md#check-before-installing) · [Back to N27](../README.md)
