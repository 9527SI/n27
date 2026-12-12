# Reading a disk audit

Run these commands from the N27 checkout. Only the selected projects need `node_modules`. The audit uses Node's built-in filesystem and hashing APIs and does not load the projects' packages or start pnpm.

~~~sh
node bin/n27.mjs audit --top 5 ../web ../api
node bin/n27.mjs audit --links-only ../web ../api
node bin/n27.mjs audit --json --redact ../web ../api
~~~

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

## Scope and privacy

- Use `--redact` for reports you plan to share. It replaces root paths with numbered labels and omits example paths. Review the counts too if the size or number of projects is confidential.
- N27 resolves explicit project paths, rejects linked `node_modules` roots, skips symlinks and junctions inside them, and rejects overlapping scans through `node_modules`. It does not follow links to external workspaces.
- Pause installs and editors before measuring. A changed file may invalidate the scan. Run against trusted local directories. A directory walk is not an atomic filesystem snapshot.
- A full comparison streams candidates with matching device and size. Copy-on-write clones can have different IDs yet already share blocks. Compression, block sizes, directory entries, external stores and backups are outside the counters.
- Never use a report as a deletion list. An independent copy may be mutable, built for another target or needed offline.

[Run the controlled comparison](performance.md#file-sharing) · [Back to N27](../README.md)
