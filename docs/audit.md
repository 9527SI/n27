# Reading a disk audit

Run these commands from the N27 checkout. Only the selected projects need `node_modules`. The audit uses Node's built-in filesystem and hashing APIs and does not load the projects' packages or start pnpm.

~~~sh
node bin/n27.mjs audit --top 5 ../web ../api
node bin/n27.mjs audit --links-only ../web ../api
node bin/n27.mjs audit --json --redact ../web ../api
~~~

## Offline HTML report

In the source checkout, `--html` prints a self-contained report to stdout. Use a new filename. Both examples refuse to overwrite an existing file.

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
- Project numbers follow input order after removing repeated roots. Rows are sorted by logical size. Each small bar shows that row’s share of all logical bytes, or of all extra copies in the duplicate table.
- Add `--package typescript` for one package or `--links-only` to skip reading contents. In the latter case, the report shows file IDs and hard-link reuse only. Extra copies are unknown.
- HTML always omits paths, package names and examples. Counts, sizes and any budget remain visible. Review these before sharing. Use `--json` separately for automation.
- Check the exit code before opening the result. Redirection may create an empty file if the scan fails. A budget overrun still produces a complete report with exit code 2.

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

Choose 1–100 rows. Ties use the physical name in ascending order. Combine with `--children`, `--top` or `--html`. HTML and `--redact` omit package names. Use `--package` separately to look at a single package, including files that have matching content in other packages. Both rankings require a full scan.

## Measure one package

In the source build, add `--package` to focus on one exact package directory name.

~~~sh
node bin/n27.mjs audit --package typescript --top 5 ../web ../api
node bin/n27.mjs audit --package @types/node --children ../projects --redact --json
~~~

The scanner counts files under matching physical package folders in npm trees and pnpm virtual stores. It crosses into nested `node_modules` to look for other instances, counting a nested dependency only if it also matches. Entry links do not add copies. The filter requires an exact, case-sensitive directory name. It accepts scopes and rejects version ranges, globs and paths.

The JSON result includes `matchedFolders` for each project and for the full scan. A zero means no matching physical directory was found. The totals, rankings and duplicate budget all use the filtered files. The report omits the input name, and `--redact` also removes example paths.

This measures directories, without reading manifests for identity. Three folders can hold three versions, three copies of one version or three views sharing hard-linked files. Aliases can appear under a different physical name. Use [refs](references.md) for installed pnpm version and dependency information.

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

## Limit total file size

The source build accepts `--max-unique-file-bytes`. N27 counts a file once per device and file ID, even when several paths hard-link it. A separate copy adds its full length. This measures selected file lengths and excludes the external store.

Suppose the built application runs without TypeScript. Even one 22 MiB copy of the compiler would pass a zero-duplicate check. Run the following from an N27 checkout to flag any nonempty files under physical TypeScript directories in the deployment copy.

~~~sh
node bin/n27.mjs audit --package typescript --links-only --max-unique-file-bytes 0 --redact --json ../runtime
~~~

The limit can also cover the entire dependency tree. Drop `--package typescript` and choose a limit based on a known deployment. Filters use exact directory names. A misspelled name or a package installed under an alias may yield zero matches. Check `matchedFolders` when a package must exist. A missing `node_modules` directory is a scan error.

Combine both limits when comparing several projects. The next command allows 250 MiB by file ID and 25 MiB of separate duplicate content.

~~~sh
node bin/n27.mjs audit --max-unique-file-bytes 262144000 --max-duplicate-bytes 26214400 ../web ../api
~~~

Only the file-ID limit works with `--links-only`. In that mode, duplicate content remains unknown. With `--html`, each requested limit has its own status.

## Set a duplicate budget

~~~sh
node bin/n27.mjs audit --max-duplicate-bytes 104857600 --redact --json ../web ../api
~~~

This example allows 100 MiB of duplicate bytes. Choose a threshold based on comparable scans of your existing projects. Pass a nonnegative decimal integer in bytes, without units or leading zeros. A budget requires a full scan. You can still use `--top`.

| Exit code | Meaning |
| ---: | --- |
| 0 | The scan succeeded and stayed within the budget, or no budget was set. |
| 1 | Invalid arguments or an incomplete scan. |
| 2 | The scan succeeded and `sameVolumeDuplicateBytes` or `uniqueFileBytes` was strictly greater than its configured limit. |

When a limit is exceeded, stdout still contains the entire report. Each budget warning goes to stderr. A duplicate limit of zero permits existing hard links. The file-ID limit still counts one copy.

## Scope and privacy

- Use `--redact` for reports you plan to share. It replaces root paths with numbered labels and omits example paths. Review the counts too if the size or number of projects is confidential.
- N27 resolves explicit project paths, rejects linked `node_modules` roots, skips symlinks and junctions inside them, and rejects overlapping scans through `node_modules`. It does not follow links to external workspaces.
- Pause installs and editors before measuring. A changed file may invalidate the scan. Run against trusted local directories. A directory walk is not an atomic filesystem snapshot.
- A full comparison streams candidates with matching device and size. Copy-on-write clones can have different IDs yet already share blocks. Compression, block sizes, directory entries, external stores and backups are outside the counters.
- Never use a report as a deletion list. An independent copy may be mutable, built for another target or needed offline.

[Run the controlled comparison](performance.md#file-sharing) · [Back to N27](../README.md)
