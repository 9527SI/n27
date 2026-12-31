# Changelog

## 0.3.0

- See how much disk space is allocated to files whose hard links are [all in one project](docs/audit.md#allocation-within-one-project). Run `n27 scan ./projects --measure --allocation` or add `--project-sharing --link-scope --allocation` to an audit. Both work in the CLI and standalone Inspect. No content hashing is needed.
- Read `withinProjectAllocatedBytes` in project rows from JSON or the [Node.js API](docs/api.md). The measurement counts local aliases once and excludes links to stores and other projects. Missing allocation metadata gives an unavailable value. Changing block counts on hard links stop the measurement.
- Compare [copies and hard links](docs/performance.md#allocation-within-one-project) on three installations of the same lockfile. The offline reports show per-project allocation in eight languages. The Codex and Claude Code instructions explain the limits of this measurement.

## 0.2.0

- Measure [allocated file blocks for projects and a pnpm 10 store](docs/audit.md#project-and-store-allocation) in one read-only audit. Combine `--allocation` with `--include-store` in the CLI or Inspect. The combined total counts shared file IDs once. Use `--links-only` to skip hashing. Existing byte limits still check file lengths.
- Read the store, overlap and combined allocation in `store.allocation` from JSON or the [Node.js API](docs/api.md). An unavailable measurement returns `null`. A targeted `--lookup-store` still reports allocation for projects alone.
- Reproduce the [cost of adding a second project](docs/performance.md#adding-a-second-project) with the same or a different TypeScript version. A separate [npm installation benchmark](docs/performance.md#existing-npm-installs) includes recovery costs and verifies undo.
- Try the [one-command demo](docs/quick-start.md) without a global install. The [Codex and Claude Code guides](docs/agents.md) now include an offline trial and read-only scans with exclusions and a hashing limit. Registry checks exercise both launchers after upgrading the skill.

## 0.1.0

- First stable release of `@9527si/n27` on the npm `latest` channel. Node.js 22 or newer is required. Use `n27 optimize ./projects --preview` to inspect existing installs before sharing.

- Consolidate complete in-scope hard-link groups into the personal NTFS store with `optimize --personal --consolidate`. Count distinct IDs, skip incomplete groups and keep a new index for detaching to independent files.

- Add opt-in `optimize --personal` for single-user Windows NTFS development. Create private uncompressed content-addressed objects, reuse them across projects, block in-place edits and detach unchanged paths with a verified index. Review the [account and access implications](docs/optimize.md) before sharing.

- Preview nested and within-project sharing with `optimize --deep`. Undo reads the matching rules from the recovery index.
- Estimate and verify Windows NTFS compression for remaining duplicate groups with `optimize --compress`. Use a separate `--unique-only` pass for independent static dependencies. Keep a separate [recovery index](docs/optimize.md) for each pass.
- Update the agent skill to check installed capabilities, measure each pass separately and distinguish allocated blocks from duplicate file lengths.

## 0.1.0-alpha.21

- Run `n27 optimize ./projects --preview` to discover trusted npm and Yarn Classic installs, compare files and estimate recovery costs. In an interactive terminal, review the selection and confirm with YES. Scripts must supply the preview's plan ID.
- Keep source edits and production installs intact. Only ignored, untracked dependency trees qualify in Git repositories. Cross-version matches, supported native modules and older Windows owners have separate opt-ins. Hard links share edits. Review the [safety and recovery guide](docs/optimize.md).
- Guide agents through new local projects and existing folder optimization. Preserve customized skill instructions on update.
- Check the default owner for the current Windows process, prefer system PowerShell 7 on Windows Arm64 and use native macOS metadata checks. The alpha.20 tag did not pass platform verification and has no release assets.
- Run `n27 demo --share` to measure a temporary file sharing and undo example offline without directory junctions.
- Preview file-level hard links in existing standalone npm installations with `n27 share`. An explicit apply creates a verified recovery directory. Use the same project selection to preview or apply an undo.
- Add `--allocation` to measured scans and audits. Report filesystem block counts separately from file lengths.
- Group unreadable entries by error code. With `scan --paths`, show up to 1,000 relative paths for local follow-up.

## 0.1.0-alpha.19

- Import the full package as `@9527si/n27`. The `n27` command, the single-file Inspect module and GitHub asset names are unchanged.
- Preview an offline production install with `runtime --check` without creating a destination or invoking pnpm. Add `--json` to this check or to a requested `runtime --report-size` install for anonymous counts. Check the store files volume before requesting hard links.

- Check a 4 KiB middle sample along with both 8 KiB ends of large files. Full digests still decide every duplicate match.
- Reduce repeated markup in offline reports while keeping the compact and exact byte views. The public examples now show overlapping copy counts for both installation methods.
- Compress help and report translations together in the Inspect download. The builder verifies both tables in all eight languages.
- Bound hashing across all projects and a selected store with `--max-read-bytes` or `maxReadBytes`. Stop without emitting an incomplete duplicate report if the next read would exceed the limit.
- Keep user-specified read limits in the agent skill. The updater recognizes original alpha.18 instructions and preserves edited copies.

## 0.1.0-alpha.18

- Count overlapping project duplicates and separate store matches once. Compare three disjoint amounts in text, JSON or offline reports without hashing files again.
- Carry requested folder exclusions through every agent scan. The skill updater recognizes unmodified alpha.17 instructions.
- Reduce the Inspect download by compressing static report styles and help examples. Executable code stays directly inspectable.
- Skip specific project folders with `scan --exclude archive --exclude team/drafts` or `scan(root, { exclude: ['archive', 'team/drafts'] })`. Missing, overlapping, linked or replaced exclusions stop the scan. Names stay out of reports.

## 0.1.0-alpha.17

- Guide Codex and Claude Code through folder reports and explicitly selected store comparisons. The skill updater also recognizes unchanged alpha.16 instructions.
- Open an offline folder report with `scan --html` in eight languages. Check scan coverage, partial results and project or package rankings without disclosing paths or package names.
- Reuse a complete project digest when the matching pnpm store entry is a verified hard link. Both store comparison modes read one third fewer bytes in the mixed TypeScript example.
- Set per-package limits on file size and duplicate bytes in CLI audits, Inspect and the GitHub Action. Keep totals for ambiguous ownership separate, and apply global budgets independently.
- Find separate project files that match an explicit local pnpm 10 store with `scan --duplicates --lookup-store PATH`. Rank projects by verified matching bytes with `--top-store-copies N`. The folder scan skips the store during discovery and looks up content addresses without listing the full store.

## 0.1.0-alpha.16

- Help agents start with compact disk reports, verify install reuse and preview instruction updates. `n27 skill update --apply` preserves a recognized original outside discovery and declines edited skills.

- Rank dependency packages across a folder by size or duplicate bytes. Combine package and project rankings in one content pass. Keep package names hidden unless explicitly requested with `--package-names`.

- Check all release filenames before exporting files, reject linked destinations and verify the exported bytes.

- Offer a matching TypeScript declaration for the standalone module. Check it against the full package and include it in the release checksums.

- Import `scan`, `audit`, `doctor` and `backups` directly from the verified Inspect download without a package installation. Compress only static translations and check decoded messages against all eight source languages.

- Discover projects from Node.js with the typed `scan()` API. Support anonymous progress, cancellation, package filters and ranked or summary reports. Check the selected root after awaiting a discovery callback.

- Add `scan --summary` for inventories without project rows. Report counts by lockfile, possible installation issues and review flags alongside the original measurement totals.

## 0.1.0-alpha.15

- Check size, link count and timestamps when an audit observes the same hard-linked file ID again, including in metadata-only reports and the store.

- Stop explicit audits on repeated directory IDs and guard store lookups against a change of device inside a content shard. Keep post-install reports on the original dependency volumes.

- Sample both ends of large same-size files to skip full reads when only the suffix differs. Confirm every duplicate with a whole-file digest.

- Check an installed Codex or Claude Code skill against the current CLI with `skill status`. Identify launcher and template differences without running the installed code or revealing local paths.

- Limit project measurements and duplicate rankings to one physical package with `scan --package`. Count matching projects separately from matching folders and keep package names out of the report.

- Add `runtime --report-size` to compare build and production dependency trees by file ID after an offline installation. Keep the verified runtime intact if measurement fails.

- Preserve partial folder scan results when individual dependency entries cannot be opened. Mark impacted projects for review, exit 2 and keep explicit audits strict.

- Keep dependency scans on the selected device. Stop at repeated directory IDs and mark incomplete measurements for review. Release visited discovery paths as the inventory advances.

- Rank projects by independent duplicate bytes with `scan --duplicates --top-copies 10`. Preserve the full inventory totals and report unassigned bytes from shared or uncertain file IDs separately.

## 0.1.0-alpha.14

- Add `--report-reuse` to `install` and `add` to measure verified file sharing with the selected pnpm store. A reporting error leaves the installation intact.

- Rank installed projects with `scan --measure --top 10` or `scan --duplicates --top 10`. Keep all measured projects in the totals and exclude files linked elsewhere from the primary ranking.

- Let the GitHub Action check selected pnpm content addresses with `lookup-store`. Report the number of addresses and matching store files, and keep whole-store size outputs empty in this mode. Combine `link-scope` with `project-sharing` for a per-project breakdown.

- Break down each project’s unshared file IDs by hard-link count in `scan --measure`, `scan --duplicates` and `audit --project-sharing --link-scope`. Identify files that still have links outside the selection without searching other folders.

## 0.1.0-alpha.13

- Set up a dependency-sharing skill for Codex or Claude Code with `n27 skill install`. Preview by default. Use `--apply` to create a private launcher for the current full CLI. Preserve existing skills and the package manager chosen for each project.

- Discover Node.js projects with `scan` in the CLI and Inspect. Hide paths by default, require explicit whole-volume selection and distinguish quick inventories from file measurements and content comparisons.

- Look up pnpm 10 content addresses for selected dependencies with `audit --lookup-store`. Report shared file IDs and verified separate matches without traversing the entire store.

## 0.1.0-alpha.12

- Let the optional Windows installer reuse a verified pnpm engine across application versions. Preserve previous installations, check file contents and avoid copying the engine when only the app changes.

- Identify which projects have separate copies of store files. Combine `--project-sharing` with `--include-store` for file ID matches and add `--compare-store` for content matches. Count files shared across projects in a single row.

- Reduce the standalone Inspect download by shortening local names. Check the emitted module imports and compare its JSON, HTML and help output with the unminified build.

- Show verified separate store copies for each entry in `audit --largest-packages` when used with `--include-store` and `--compare-store`. Reuse file hashes and report the totals below the cutoff and with ambiguous names.

- Recheck the manifest, lockfiles, project settings, dependency layout and operation marker before writing. Stop npm migration if inputs change while copying the backup. Preserve another writer's edits to an operation marker.

- Check required direct pnpm dependencies with `doctor --installed`. Diagnose missing links, unexpected targets, mismatched version pins and invalid manifests without running package code or reading external link targets.

## 0.1.0-alpha.11

- Prepare production dependencies offline with `n27 runtime <new-directory>` in the full CLI. Use a populated store and a standalone registry project. Preserve the build checkout, refuse existing destinations and keep incomplete installs for inspection.
- Compare the extra file sizes of offline runtimes against a shared build and store with `npm run bench:runtime -- --stage`.
- Recheck selected dependency and store directories before returning an audit. Stop if a root changes identity, redirects through a link or changes timestamps during the scan.
- Follow long audits with `--progress` or the Node.js `onProgress` callback. Progress includes only scan phases, file counts and bytes read for hashing. JSON and HTML output stay unchanged.
- Skip reading project files of unique lengths for store comparisons when no store blob could match or a shared file ID rules out a separate copy.
- Check local dependency paths, including named additions and explicit archives, before starting a fresh install or moving npm files. A missing relative directory could previously leave a changed manifest and lockfile.
- Find project files that match the selected pnpm store by content but use separate file IDs. Use `audit --include-store PATH --compare-store` or the `compareStore` API option. The offline demo also reports this count in bytes.
- Catch a switch to separate copies with `--max-store-copy-bytes`. The GitHub Action supports the same optional content check and limit. Reports remain available when the limit is exceeded.
- Reduce the size of the single-file Inspect download while preserving identifiers and the license. Check both the original bundle and the reformatted program during the reproducible build.
- Check each project for required or forbidden physical package directories with `audit --package NAME --expect-folder present|absent`. Report failing projects separately from byte limits in the CLI, Inspect, HTML and GitHub Actions.
- Show direct references in recognized link-only pnpm projects. Mark the targets unverified without opening them, even when inspecting child projects or tracing one package.

## 0.1.0-alpha.10

- Reinstall projects that have only local `link:` dependencies and matching pnpm state. Stop on missing local package directories or unexplained files in these layouts. Check required direct package directories and manifests after installation without running package code.
- Validate the store selected through pnpm settings before writing, including before an npm migration creates a backup. Reject stores in `node_modules`, Git metadata or recovery directories. Earlier previews checked explicit `N27_STORE_DIR` values only.
- Set `audit --max-combined-bytes` with `--include-store` to cap selected project files and the entire pnpm store together. Hard links count once. The limit works with `--links-only`, HTML and N27 Inspect.
- Run `n27 demo` in the full CLI to compare copies and hard links offline. Two temporary apps per method use the same generated local package. N27 counts each file ID once across the apps and omits local paths.
- Check temporary directory identity before cleaning up demos, tests and benchmarks. Use temporary settings and caches for example packages and verify that lockfile timing excludes installation.
- Reduce reads during full audits of same-sized files of at least 1 MiB. A different first 16 KiB rules out a match. Every duplicate still requires a full SHA-256 comparison.
- Create the first pnpm lockfile in a new standalone project with `n27 lock`. Review the resolved versions before installing only runtime dependencies with `n27 install --prod`. Existing lockfiles and dependency trees block the command.
- Run `backups --compare` to measure the active dependency tree and all retained npm originals together. The report counts shared file IDs once and separates partial installs.
- Inspect a single project with the read-only `backups(project, options)` API, including cancellation, redaction and TypeScript declarations.
- Reject invalid UTF-8 in migration recovery records. Withhold comparisons when the saved files, selected directories or operation marker indicate an incomplete check.

## 0.1.0-alpha.9

- Compare the files each project shares with the others using `audit --project-sharing` or the API's `projectSharing` option. See the totals in text, JSON and offline HTML, even without reading file contents.
- Check the physical Windows path when protecting migration backups, validating a store and deduplicating `doctor` inputs. Use long paths with older previews.
- Verify installed packages on Windows even when pnpm lists the project by its 8.3 short name. Continue to reject links outside the project tree.
- Block reinstalls and additions before launching pnpm if an existing installation record has invalid UTF-8, a missing layout version or an incompatible layout. `doctor` now reports the same conditions.
- Find large packages even when there are no duplicates. `audit --largest-packages N` and the API's `largestPackages` count each project file ID once across the selection. Available in metadata-only audits, full audits and offline HTML.
- Combine the size ranking with `--include-store PATH` to see the bytes each package already shares with a specific store.
- Check up to four installed manifests at a time in `refs`. Resolve local aliases once per project. Accept UTF-8 BOMs and mark invalid UTF-8, changed files and manifests over 8 MiB as unverified.
- Include path-free reason codes for unverified references in text and JSON.
- Trace a package back to direct dependencies with `refs --why NAME`. See the top-level section and aliases on bounded example paths, including a warning when pnpm collapses shared branches.

## 0.1.0-alpha.8

- Check for hard links beyond the selected paths with `audit --link-scope`. Break down bytes by unique file ID without searching other directories. Use the same option in the API, JSON and offline HTML reports.
- Measure the overlap between projects and an explicit pnpm 10 store with `audit --include-store PATH` or the API's `includeStore` option. Count shared files once in the combined total. Project budgets, package rankings and default scan boundaries stay unchanged.
- Skip optional dependencies in a fresh copy with `install --no-optional`, alone or alongside `--prod`. Require a frozen lockfile and refuse to trim an existing selection. Check eligibility with `doctor --no-optional` or `omitOptional: true` in the API.
- Show external hard-link counts and the size of a checkout-local pnpm store in GitHub Actions. Both inputs are opt-in and the action emits aggregate numbers only.

## 0.1.0-alpha.7

- Preserve the original formatting, escaping and numeric literals of `package.json` when pinning the package manager. Reject ambiguous manager fields before migration.
- Stream npm lockfiles during migration and verify the saved copy before moving dependencies. Keep preflight checks independent of lockfile size. Reject malformed, non-object or oversized project manifests without printing their contents.
- Make installed dependencies available to Node even with conflicting `lockfile-only`, `enable-modules-dir` or `symlink` settings. Check selected direct dependencies after migration and start rollback if any required directory is missing.
- Keep up to four directory scans busy as new folders appear. Stop sibling work on errors and drop unique file sizes before hashing.
- Set a size limit by unique file ID with `audit --max-unique-file-bytes`. Use the metadata-only mode for fast checks or combine both budgets in a full scan.
- Filter the GitHub Action by one physical package name, skip content comparisons or cap the total length of unique files. Job summaries mark unmeasured duplicate bytes explicitly.

## 0.1.0-alpha.6

- Preserve installed dependency categories across changes to pnpm settings. Block writes when the previous selection cannot be verified. Earlier previews can remove development packages if production mode is enabled on an existing installation.
- Check a fresh deployment copy with `doctor --prod` and skip development dependencies with `install --prod`. Production installs require a frozen pnpm lockfile and refuse to trim a development tree.
- Rank packages by duplicate bytes with `audit --top-packages N` or `audit(paths, { topPackages: N })`. Keep shared and ambiguous groups separate. Hide names in redacted and HTML reports.

## 0.1.0-alpha.5

- Run `audit`, `doctor` and `backups` offline from a single N27 Inspect file with Node.js 22 or newer.
- Verify saved manifests and npm locks and measure original dependency directories with the read-only `n27 backups` command.
- Choose the file import method for a single install, add or approved migration. Verify hard-link reuse and independent copies with the same TypeScript lockfile.
- Check the installed pnpm layout and explicit store before calling the engine. Protect migration backups, dependency trees and Git data from misplaced stores.
- Generate a script-free offline storage report in eight languages with `audit --html`. Paths and package names are always omitted.
- Show usage and examples for each command in eight languages, including outside a project directory.
- Retry interrupted release verification in bounded HTTPS ranges and check the full file digest before installation.
- Measure one package with `audit --package` or the Node.js API. Count physical package folders across npm and pnpm trees, including nested dependencies and scoped names.

## 0.1.0-alpha.4

- Block automatic pnpm directory recreation on store or layout changes, including in CI. Upgrade from alpha.3 before using a different store with an existing checkout.
- Run the Windows ZIP directly with `node n27.mjs`. The optional setup now writes a Node entry point instead of an executable and leaves PATH alone. Extract to a fresh folder when upgrading from alpha.3.
- Find packages with multiple confirmed versions across pnpm projects and hide names, versions and paths in shared reference reports.
- Check duplicate-byte budgets with the CLI or the read-only N27 GitHub Action.
- Scan up to four directories concurrently, support cancellation in the audit API and add an offline throughput benchmark.
- Reuse verified Windows application files on repeat installs and block concurrent setup in the same directory.
- Export the read-only audit and project preflight as an ESM API with TypeScript declarations.
- Compare immediate child projects with `audit --children` and `doctor --children`.
- Exclude new migration backups from ordinary Git staging and npm package archives.
- Verify public downloads and offline reinstalls on Linux, macOS and Windows after each preview release.

## 0.1.0-alpha.3

- Rank duplicate file groups with `audit --top`, hide paths with `--redact` and skip content reads with `--links-only`.
- Check installation blockers, npm migration and same-volume storage with `n27 doctor`.
- Add a reproducible three-project TypeScript benchmark for hard links and copies.
- Coordinate N27 writers, protect existing dependency directories and preserve unexpected edits during npm migration.
- Pin pnpm 10.34.10 and disable pnpmfile hooks across engine commands.
- Preserve Unicode paths in Windows builds and portable installations.
- Verify the offline CLI package and Windows ZIP before publishing GitHub previews with SHA-256 checksums.
- Test Node.js 22, 24 and 26 on Windows, macOS and Linux, including a Windows portable installer check.

## 0.1.0-alpha.2

- Move localized READMEs to docs/i18n and give the root one project entry point.
- Ship a local npm install archive with the pinned engine bundled; retain manual Windows setup.
- Add real version and license metadata and issue forms.

- Add eight localized README pages and CLI help in all eight languages.
- Temporarily select UTF-8 in the Windows launcher and restore the original console code page.
- Add a repository cover, locale/link checks and a two-project quick-start demo.

## 0.1.0-alpha.1

- Rename the prototype from ModRoost to N27 and add a local Windows launcher.
- Separate CLI, installer adapter and audit; add Chinese CLI help.
- Add repeatable lockfile, cold-store, offline warm-store and audit timings.

## 0.1.0-alpha.0

- Initial private prototype: pnpm-backed shared install and read-only disk audit.
