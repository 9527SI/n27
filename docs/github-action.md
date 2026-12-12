# Measure node_modules in GitHub Actions

[GitHub Marketplace](https://github.com/marketplace/actions/n27-dependency-disk-audit) · [v1.1.0 release](https://github.com/9527SI/n27-action/releases/tag/v1.1.0) · [Copy a workflow step](https://9527si.github.io/n27/#ci)

Add N27 **after your existing dependency install**. It scans the runner's local files, writes counts to the job summary and exposes exact byte totals to later steps. It runs directly from the action repository with Node built-ins. No npm setup for N27, access token or project code execution is needed for this scan.

~~~yaml
- name: Measure dependency storage
  id: disk
  uses: 9527SI/n27-action@7cb1e8982299b61ccabf892bd045160a1c09f107
~~~

The [standalone action](https://github.com/9527SI/n27-action/tree/7cb1e8982299b61ccabf892bd045160a1c09f107) ships only the audit code. The examples below also show the equivalent step from the [N27 CLI repository](https://github.com/9527SI/n27/tree/b3b1df9fac18d92e553afc8bb6c776cb61048e5f). The earlier CLI repository revision supports the original limits. Use the standalone v1.1.0 commit for per-package limits.

The default scans `./node_modules` in the checkout and reports the results without a size limit. To compare installed apps together, replace that step with the following.

~~~yaml
- name: Check dependency duplication
  id: disk
  uses: 9527SI/n27@b3b1df9fac18d92e553afc8bb6c776cb61048e5f
  with:
    projects: |
      apps/web
      apps/api
    max-duplicate-bytes: '104857600'
~~~

Use this example when both projects have their own physical `node_modules` directories. For hoisted installations, select the directory containing the installed tree. Paths must stay within the checkout. Use forward slashes, one path per line. Links, junctions, parent traversal, absolute paths and overlapping scans through `node_modules` are rejected. N27 skips links inside each dependency tree.

## Compare projects

Use `project-sharing` when your workflow installs two or more apps. This example compares their TypeScript files using only metadata.

~~~yaml
- name: Check sharing between projects
  id: sharing
  uses: 9527SI/n27@b3b1df9fac18d92e553afc8bb6c776cb61048e5f
  with:
    projects: |
      apps/web
      apps/api
    package: typescript
    links-only: 'true'
    project-sharing: 'true'
~~~

Each shared file ID contributes once to `project-shared-bytes`, even across three or more apps. A hard link within one app or to an external store alone contributes zero. The summary shows the first 50 distinct projects in input order by number. Totals include the entire selection. “Only here” means only within that selection. Files may still have links elsewhere.

In the current source, add `link-scope` to `project-sharing` to split each project’s **Only here** bytes into files with all links here, files with links elsewhere and unknown counts. [See what the three values mean](audit.md#which-files-still-have-links-elsewhere).

Omit `package` to compare all installed files. For a full comparison including duplicate contents, omit `links-only`. [Reproduce the measurements locally](audit.md#compare-sharing-across-projects) before changing your install settings.

## Include a local pnpm store

If your install already uses a store **inside the checkout**, pass its relative path to the action. This example assumes the store is in `.pnpm-store`. Change the example to match the installed layout. The action does not create the store or modify an installation.

~~~yaml
- name: Measure project and store together
  id: shared
  uses: 9527SI/n27@b3b1df9fac18d92e553afc8bb6c776cb61048e5f
  with:
    projects: apps/web
    links-only: 'true'
    link-scope: 'true'
    include-store: .pnpm-store
    max-combined-bytes: '262144000'
~~~

- `link-scope` counts project file IDs with [additional hard links](audit.md#check-for-links-outside-a-scan) outside the selected project files. This works even when the store is outside the checkout. It never searches for other paths.
- `include-store` measures [the selected pnpm 10 store](audit.md#include-a-shared-store) and subtracts files observed on both sides from the combined total. It accepts one physical subdirectory of the checkout. If your store lives elsewhere, omit this input. Never copy a store into the checkout for this test.
- The example caps the [combined total](audit.md#limit-projects-and-store-together) at 250 MiB. Use a dedicated store for a repeatable check. Omit `max-combined-bytes` for a report without a limit.
- A package filter narrows the project side only. Even if the filter matches nothing, the entire selected store counts toward the combined limit. It can include other projects’ packages, so review whether those totals can be public.

## Look up a package without walking the store

`lookup-store` accepts a checkout-relative pnpm 10 store or its `v10` directory. Combine it with `package` and `expect-folder: present` to check a specific installed dependency. It can also be used with `project-sharing` and `max-store-copy-bytes`. Omit `include-store`, `compare-store`, `max-combined-bytes` and `links-only`.

If your checkout uses `.pnpm-store` and expects TypeScript files to share the same file IDs as the store, start with this check. Remove the limit for a report without enforcement.

~~~yaml
- name: Check TypeScript for separate copies
  uses: 9527SI/n27-action@7cb1e8982299b61ccabf892bd045160a1c09f107
  with:
    package: typescript
    expect-folder: present
    lookup-store: .pnpm-store
    max-store-copy-bytes: '0'
~~~

A targeted lookup reads eligible project files, checks only the expected same-volume content addresses and verifies matches. It skips other store paths, empty files and metadata. A missing match cannot prove sharing. No store size is reported in this mode. [Compare with a full scan](audit.md#look-up-a-package-in-a-large-store).

## Detect a switch from hard links to copies

Set `compare-store` to `'true'` to [check contents](audit.md#find-separate-copies-of-store-files). This input requires `include-store` and a full scan. Omit `links-only`.

~~~yaml
- name: Flag separate copies of TypeScript in a hard-link install
  uses: 9527SI/n27@b3b1df9fac18d92e553afc8bb6c776cb61048e5f
  with:
    projects: apps/web
    package: typescript
    expect-folder: present
    include-store: .pnpm-store
    compare-store: 'true'
    max-store-copy-bytes: '0'
~~~

A single project can have zero internal duplicates and still store its own copy of every dependency. For an install expected to use hard links, first check that the selected store is populated and `store-shared-bytes` is positive. Set `max-store-copy-bytes` to `'0'` to fail when any separately stored nonempty project file matches a file in that store on the same volume. Zero matches alone cannot prove sharing. Files in a different store or volume may go unmatched, and copy-on-write clones can share disk blocks even when file IDs differ.

## Find the checkout with a separate copy

If one job installs multiple projects against the same store, combine `project-sharing` and `compare-store`. For example, the job below checks two projects that both require TypeScript. Use a store inside the checkout and replace the example paths. Start without a byte limit.

~~~yaml
- name: Find separate compiler copies
  uses: 9527SI/n27@b3b1df9fac18d92e553afc8bb6c776cb61048e5f
  with:
    projects: |
      apps/web
      apps/api
    package: typescript
    expect-folder: present
    project-sharing: 'true'
    include-store: .pnpm-store
    compare-store: 'true'
~~~

Read **Store matches by project** in the job summary. If only `project-2 · Only here` has a positive value under **Separate matches**, check how `apps/api` imports files. Files seen in both projects appear once in **Shared across projects**. When more than 50 projects are selected, one row groups the remaining project-specific files. Add each column down the table to recover its total for the entire selection.

For a faster, metadata-only check, replace `compare-store` with `links-only: 'true'`. The summary keeps **Linked to store** and omits the unmeasured copy column. [See how the file IDs are counted](audit.md#store-matches-by-project).

## Keep a build tool out of a deployment

If you compile TypeScript during the build, your final deployment may need only the generated JavaScript and runtime dependencies. This step checks the installed `runtime/node_modules` tree for any nonempty TypeScript files. Even one compiler copy can trip the limit. No content hashing is required.

~~~yaml
- name: Check the runtime for compiler files
  id: compiler
  uses: 9527SI/n27@b3b1df9fac18d92e553afc8bb6c776cb61048e5f
  with:
    projects: runtime
    package: typescript
    links-only: 'true'
    max-unique-file-bytes: '0'
~~~

Use `package` to select one exact physical name, including a scope such as `@types/node`. N27 inspects nested installations and pnpm virtual stores, skipping links. A missing `node_modules` directory is an error. A missing package gives zero matched folders and zero bytes. Inspect `matched-folders` for a single project or [check every project](#check-each-project). A different alias or a misspelling may also yield zero matches.

You can combine these limits in a full scan. With `links-only: 'true'` the summary marks duplicate bytes as unmeasured and the corresponding output is empty. Combining this option with a duplicate limit fails before scanning.

| Input | Meaning |
| --- | --- |
| `max-unique-file-bytes` | Limit the total length of distinct files by device and file ID, including one copy per hard-linked file. |
| `max-combined-bytes` | Limit project and store bytes after subtracting shared file IDs. Requires `include-store`. |
| `max-store-copy-bytes` | Limit separate project copies with matching content in the store. Requires `compare-store` or `lookup-store`. |
| `max-package-bytes` | File bytes per package name, counting each file ID once. Supports `links-only`. Omit `package`. |
| `max-package-duplicate-bytes` | Extra bytes per package name on the same volume. Requires a full scan. Omit `package`. |
| `max-duplicate-bytes` | Limit extra copies with equal content on the same volume, after counting each file ID once. |

A limit is a decimal integer in bytes. Matching a limit is allowed. Only `max-combined-bytes` adds store file lengths. The other limits apply to selected project files. A project file can count toward both content limits, so do not add those totals together.

## Check each project

Set `expect-folder` together with `package`. Use `present` to require a matching physical directory in each project. Use `absent` to catch even an empty directory in a deployment. The [CLI guide](audit.md#check-each-project-for-a-package-folder) covers links, aliases and exact names. This check is independent of byte limits.

For example, two copies of the compiler in `web` should not conceal a missing compiler in `api`. Check each build directory before running the compiler.

~~~yaml
- name: Require TypeScript in both build projects
  uses: 9527SI/n27@b3b1df9fac18d92e553afc8bb6c776cb61048e5f
  with:
    projects: |
      apps/web
      apps/api
    package: typescript
    links-only: 'true'
    expect-folder: present
~~~

On a mismatch the step fails after writing the outputs and summary. `folder-mismatches` counts affected projects and the summary lists up to ten numbered examples. `over-budget` still describes only byte limits.

## Set a per-package limit

Large packages can stay hidden under a generous overall budget. With v1.1.0 or later, choose a maximum per package name. For example, allow 32 MiB per package and at most 4 MiB in extra copies of any one package.

~~~yaml
- name: Check individual dependencies
  uses: 9527SI/n27-action@7cb1e8982299b61ccabf892bd045160a1c09f107
  with:
    max-package-bytes: '33554432'
    max-package-duplicate-bytes: '4194304'
~~~

N27 groups all versions of each installed package name across the selected projects. It counts each file ID once. Duplicate contents count against a package only if the entire group belongs to that name. The largest package and the package with the most extra bytes can differ. Neither name appears in the job summary.

For a local check, use [the per-package CLI limits](audit.md#limit-individual-packages) in alpha.17 or later. Keep a total budget too. For example, a shared license file with two package owners counts toward the overall limit but neither individual limit. The summary shows bytes that could not be attributed to one owner.

## Choose a limit

Start in report-only mode. Compare the same projects, lockfiles, package manager and runner platform before setting a budget. The example allows exactly 100 MiB of duplicate content on the same volume. Only extra copies with distinct file IDs count toward this limit. Filesystems with copy-on-write may already share disk blocks.

The action writes the summary and outputs before reporting a budget overrun. Invalid inputs and incomplete scans fail the step. Reproduce locally with [the equivalent CLI check](audit.md#set-a-duplicate-budget).

## Outputs

Read outputs with expressions such as `${{ steps.disk.outputs.duplicate-bytes }}`. Use `BigInt` for arithmetic on byte strings.

| Output | Value |
| --- | --- |
| `projects` | Distinct scanned projects |
| `files` | Regular file paths |
| `folder-mismatches` | Number of projects failing `expect-folder`. Empty with no folder rule. |
| `matched-folders` | Number of matched physical folders, empty without a `package` filter |
| `logical-bytes` | File lengths counted once per path |
| `unique-file-bytes` | File lengths counted once per device and file ID |
| `hardlink-reuse-bytes` | Bytes shared by hard links in the scan |
| `duplicate-bytes` | Same-volume duplicate bytes after hard-link accounting, empty in metadata-only mode |
| `project-shared-files` | File IDs observed in at least two projects, with `project-sharing` |
| `project-shared-bytes` | Bytes of those IDs counted once across the selection, with `project-sharing` |
| `within-scan-bytes` | Bytes whose links are all accounted for in the project scan, with `link-scope` |
| `also-outside-bytes` | Bytes also linked elsewhere, with `link-scope` |
| `unknown-link-bytes` | Bytes without a usable link count or ID, with `link-scope` |
| `store-unique-file-bytes` | Store size by file ID, with `include-store` |
| `store-shared-bytes` | Bytes also observed in the project files, with `include-store` or `lookup-store` |
| `combined-unique-file-bytes` | Project and store file lengths minus shared bytes, with `include-store` |
| `store-lookup-addresses` | Distinct addresses probed with `lookup-store` |
| `store-lookup-files` | Regular files found at these addresses, with `lookup-store` |
| `store-copy-files` | Nonempty project file IDs with separate store matches, with `compare-store` or `lookup-store` |
| `store-copy-bytes` | Sum of those project file lengths, empty unless `compare-store` or `lookup-store` is enabled |
| `largest-package-bytes` | Highest file-ID total across individual package names, with `max-package-bytes` |
| `unattributed-file-bytes` | File bytes without one package owner, with `max-package-bytes` |
| `largest-package-duplicate-bytes` | Highest duplicate total across individual package names, with `max-package-duplicate-bytes` |
| `unattributed-duplicate-bytes` | Extra bytes without one package owner, with `max-package-duplicate-bytes` |
| `over-budget` | `true` when a byte limit is exceeded, otherwise `false` |

## Scope and privacy

- The action needs no repository write permission. If your job checks out private source, grant the checkout step only the access it needs.
- The action prints counts and generic errors. GitHub may display workflow inputs, including `projects`, `package`, `include-store` and `lookup-store`. Avoid confidential names, secrets and personal paths. On public runs the totals are public too.
- Use trusted checkouts on isolated runners. Pause concurrent installers. Content checks use SHA-256. With `compare-store` or `lookup-store`, N27 may also read files with no same-size peer in the project to look up SHA-512 addresses in the store. It never uploads those contents or hashes.
- For a reproducible result, review the [pinned action](https://github.com/9527SI/n27/tree/b3b1df9fac18d92e553afc8bb6c776cb61048e5f) before use. The [CI workflow](https://github.com/9527SI/n27/blob/main/.github/workflows/ci.yml) compares Action outputs with the CLI on all three operating systems.

[Counter definitions](audit.md) · [Node.js API](api.md) · [Back to N27](../README.md)
