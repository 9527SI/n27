# Measure node_modules in GitHub Actions

Add N27 **after your existing dependency install**. It scans the runner's local files, writes counts to the job summary and exposes exact byte totals to later steps. It runs directly from the action repository with Node built-ins. No npm setup for N27, access token or project code execution is needed for this scan.

~~~yaml
- name: Measure dependency storage
  id: disk
  uses: 9527SI/n27@8d1f28ebc51059aac7954d8f120a60629105fa21
~~~

The default scans `./node_modules` in the checkout and reports the results without a size limit. To compare installed apps together, replace that step with the following.

~~~yaml
- name: Check dependency duplication
  id: disk
  uses: 9527SI/n27@8d1f28ebc51059aac7954d8f120a60629105fa21
  with:
    projects: |
      apps/web
      apps/api
    max-duplicate-bytes: '104857600'
~~~

Use this example when both projects have their own physical `node_modules` directories. For hoisted installations, select the directory containing the installed tree. Paths must stay within the checkout. Use forward slashes, one path per line. Links, junctions, parent traversal, absolute paths and overlapping scans through `node_modules` are rejected. N27 skips links inside each dependency tree.

## Keep a build tool out of a deployment

If you compile TypeScript during the build, your final deployment may need only the generated JavaScript and runtime dependencies. This step checks the installed `runtime/node_modules` tree for any nonempty TypeScript files. Even one compiler copy can trip the limit. No content hashing is required.

~~~yaml
- name: Check the runtime for compiler files
  id: compiler
  uses: 9527SI/n27@8d1f28ebc51059aac7954d8f120a60629105fa21
  with:
    projects: runtime
    package: typescript
    links-only: 'true'
    max-unique-file-bytes: '0'
~~~

Use `package` to select one exact physical name, including a scope such as `@types/node`. N27 inspects nested installations and pnpm virtual stores, skipping links. A missing `node_modules` directory is an error. A missing package gives zero matched folders and zero bytes. Check `matched-folders` if you require a package to exist. A different alias or a misspelling may also yield zero matches.

The two limits use different measurements. Set either or both in a full scan. With `links-only: 'true'` the summary marks duplicate bytes as unmeasured and the corresponding output is empty. Combining this option with a duplicate limit fails before scanning.

| Input | Meaning |
| --- | --- |
| `max-unique-file-bytes` | Limit the total length of distinct files by device and file ID, including one copy per hard-linked file. |
| `max-duplicate-bytes` | Limit extra copies with equal content on the same volume, after counting each file ID once. |

A limit is a decimal integer in bytes. Matching a limit is allowed. Both limits apply to the selected package only when a filter is present.

## Choose a limit

Start in report-only mode. Compare the same projects, lockfiles, package manager and runner platform before setting a budget. The example allows exactly 100 MiB of duplicate content on the same volume. Only extra copies with distinct file IDs count toward this limit. Filesystems with copy-on-write may already share disk blocks.

The action writes the summary and outputs before reporting a budget overrun. Invalid inputs and incomplete scans fail the step. Reproduce locally with [the equivalent CLI check](audit.md#set-a-duplicate-budget).

## Outputs

Read outputs with expressions such as `${{ steps.disk.outputs.duplicate-bytes }}`. Use `BigInt` for arithmetic on byte strings.

| Output | Value |
| --- | --- |
| `projects` | Distinct scanned projects |
| `files` | Regular file paths |
| `matched-folders` | Number of matched physical folders, empty without a `package` filter |
| `logical-bytes` | File lengths counted once per path |
| `unique-file-bytes` | File lengths counted once per device and file ID |
| `hardlink-reuse-bytes` | Bytes shared by hard links in the scan |
| `duplicate-bytes` | Same-volume duplicate bytes after hard-link accounting, empty in metadata-only mode |
| `over-budget` | `true` on an overrun, otherwise `false` |

## Scope and privacy

- The action needs no repository write permission. If your job checks out private source, grant the checkout step only the access it needs.
- The action prints counts and generic errors. GitHub may display workflow inputs, including `projects` and `package`. Avoid confidential names, secrets and personal paths. On public runs the totals are public too.
- Use trusted checkouts on isolated runners. Pause concurrent installers. The scan reads candidate file contents for SHA-256 comparison. It never uploads those contents or hashes.
- For a reproducible result, review the [pinned action](https://github.com/9527SI/n27/tree/8d1f28ebc51059aac7954d8f120a60629105fa21) before use. The [CI workflow](https://github.com/9527SI/n27/blob/main/.github/workflows/ci.yml) compares Action outputs with the CLI on all three operating systems.

[Counter definitions](audit.md) · [Node.js API](api.md) · [Back to N27](../README.md)
