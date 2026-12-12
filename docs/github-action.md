# Measure node_modules in GitHub Actions

Add N27 **after your existing dependency install**. It scans the runner's local files, writes counts to the job summary and exposes exact byte totals to later steps. It runs directly from the action repository with Node built-ins. No npm setup for N27, access token or project code execution is needed for this scan.

~~~yaml
- name: Measure dependency storage
  id: disk
  uses: 9527SI/n27@324f39fd0c6ff8805d1828745159afaa66efa08c
~~~

The default scans `./node_modules` in the checkout and reports the results without a size limit. To compare installed apps together, replace that step with the following.

~~~yaml
- name: Check dependency duplication
  id: disk
  uses: 9527SI/n27@324f39fd0c6ff8805d1828745159afaa66efa08c
  with:
    projects: |
      apps/web
      apps/api
    max-duplicate-bytes: '104857600'
~~~

Use this example when both projects have their own physical `node_modules` directories. For hoisted installations, select the directory containing the installed tree. Paths must stay within the checkout. Use forward slashes, one path per line. Links, junctions, parent traversal, absolute paths and overlapping scans through `node_modules` are rejected. N27 skips links inside each dependency tree.

## Choose a limit

Start in report-only mode. Compare the same projects, lockfiles, package manager and runner platform before setting a budget. The example allows exactly 100 MiB of duplicate content on the same volume. Only extra copies with distinct file IDs count toward this limit. Filesystems with copy-on-write may already share disk blocks.

The action writes the summary and outputs before reporting a budget overrun. Invalid inputs and incomplete scans fail the step. Reproduce locally with [the equivalent CLI check](audit.md#set-a-duplicate-budget).

## Outputs

Read outputs with expressions such as `${{ steps.disk.outputs.duplicate-bytes }}`. Use `BigInt` for arithmetic on byte strings.

| Output | Value |
| --- | --- |
| `projects` | Distinct scanned projects |
| `files` | Regular file paths |
| `logical-bytes` | File lengths counted once per path |
| `unique-file-bytes` | File lengths counted once per device and file ID |
| `hardlink-reuse-bytes` | Bytes shared by hard links in the scan |
| `duplicate-bytes` | Same-volume duplicate bytes after hard-link accounting |
| `over-budget` | `true` on an overrun, otherwise `false` |

## Scope and privacy

- The action needs no repository write permission. If your job checks out private source, grant the checkout step only the access it needs.
- N27 emits counts and generic errors. GitHub may display your workflow inputs, so keep secrets and personal paths out of `projects`. On public runs the totals are public too.
- Use trusted checkouts on isolated runners. Pause concurrent installers. The scan reads candidate file contents for SHA-256 comparison. It never uploads those contents or hashes.
- For a reproducible result, review the [pinned action](https://github.com/9527SI/n27/tree/324f39fd0c6ff8805d1828745159afaa66efa08c) before use. The [CI workflow](https://github.com/9527SI/n27/blob/main/.github/workflows/ci.yml) compares Action outputs with the CLI on all three operating systems.

[Counter definitions](audit.md) · [Node.js API](api.md) · [Back to N27](../README.md)
