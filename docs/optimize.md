# Optimize existing dependency trees

[简体中文](zh-CN/optimize.md) · [Explicit npm pairs](share.md) · [Read an audit](audit.md)

Use the full **GitHub alpha.21 CLI** with Node.js 22 or newer. [Verify the archive](releases.md#verify-a-download) before installing it. The standalone Inspect download stays read-only. The npm alpha.19 build predates this command.

~~~sh
n27 demo --share
n27 optimize ./projects --preview
n27 optimize ./projects
~~~

Choose one trusted, local parent folder. N27 looks for installed projects, checks matching dependency files, compresses the prospective recovery data in memory and shows an estimate. It does not run npm, pnpm, package scripts or a build. In a terminal, review the numbers and recovery location. Enter **YES** to proceed. Enter or any other response cancels. Piped commands, `--preview` and `--json` never prompt. A script must confirm the exact plan as shown below.

## Before sharing

- Stop installers, watchers and programs that patch dependencies. **Writing through one hard link changes every linked file, including its permissions and timestamps.** Use this for trusted immutable dependencies on the same volume. Reinstalling may replace the links. Keep the normal npm or pnpm installation process in CI and production.
- Git projects may contain local source edits. N27 checks that Git ignores node_modules and tracks no files inside it. Use only repositories whose Git configuration you trust. A rejected Git check skips that project. Only for a known checkout, `--trust-repo team/app` gives Git that one exact safe directory for read-only checks within this command. No global Git configuration is written. Repeat for each such repository, including on undo.
- Project writes are limited to node_modules, including a temporary operation marker. N27 creates a separate private recovery directory. By default this is `.n27-recovery-<id>` under the scan folder. Supply `--backup ./private/new-recovery` under an existing private parent if needed. The directory must be new and outside projects and repositories. Its index contains local paths and the compressed data contains third-party source. Keep both private.
- Discovery uses the [scan limits and exclusions](audit.md). Use `--exclude archive` for an existing physical subdirectory. Repeated exclusions are allowed. Review skipped installs and unavailable directories. A partial discovery or changed undo selection can return exit code 2, including after successful replacements. Use smaller scopes for more than 64 eligible projects. Never operate across mutually untrusted projects.
- Independent npm installs need package-lock v2/v3 and matching installed metadata. Yarn Classic supports top-level registry packages with yarn.lock and installed URL evidence. Mixed installations require matching lock data. N27 skips pnpm trees, detected workspaces, patches, install hooks, links, generated outputs and unsupported metadata. Registry integrity labels identify versions. File equality is verified with SHA-256 of the installed bytes.
- Windows uses PowerShell for inherited permissions and stream checks. On Windows Arm64, N27 prefers PowerShell 7 in its standard Program Files location when available. POSIX requires system Python 3 to check extended attributes. Hard links require a supported filesystem. Select another folder when the metadata helper cannot verify a file.

## Tune a preview

~~~sh
n27 optimize ./projects --preview --paths --package-names --progress
n27 optimize ./projects --exclude archive --cross-version --min-bytes 1024 --preview
~~~

| Option | Effect |
| --- | --- |
| `--cross-version` | Also compare different versions of the same package at the same package-relative path. Require identical content and compatible metadata. |
| `--native` | Include matched .node files up to 128 MiB for SWC and Rollup platform packages. Exact version and integrity are still required. Close applications using them. |
| `--min-bytes N` | Default 4096. Lower values add more small files and recovery overhead. Most file types are capped at 64 MiB. |
| `--allow-foreign-owner` | Windows only. Compare inherited permissions, owner, group and attributes even for files owned by an older account. No ownership changes during sharing. Undo creates independent copies with the default owner of the current Windows process and checks that access rules still match. Repeat this flag for undo. |
| `--paths`, `--package-names` | Reveal relative project paths and local backup location, or package names. Keep output private. |
| `--progress` | Emit stages on stderr. The JSON report stays on stdout. |

The estimate subtracts compressed file and index lengths from the selected copies' allocated blocks. Metadata, shared blocks, other I/O and recovery allocation can change the result. Missing block counts produce null. The final report measures the affected file IDs before and after sharing and accounts for the two new recovery files separately. Volume free space is a separate observation. Undo keeps the recovery data.

## Automation and undo

~~~sh
n27 optimize ./projects --backup ./recovery --preview --json
n27 optimize ./projects --backup ./recovery --apply --confirm PLAN_ID --json
n27 optimize ./projects --undo ./recovery --preview
n27 optimize ./projects --undo ./recovery
~~~

Use the exact `planId` from the preview and repeat your options. Review incomplete coverage before explicitly adding `--accept-partial` for a scripted apply. Keep the same discovery exclusions and repository trust on undo. For scripted undo, use its own preview ID. N27 checks file IDs, membership, timestamps, content, permissions and project input identities. It refuses changes to unexpected links or replaced lockfiles. Already independent files are left in place.

A stopped batch may leave some verified replacements, a recovery directory, temporary files or a stale marker. Stop all writers, preserve recovery data, inspect the state and use undo on the unchanged links. Only remove a stale operation marker after verifying ownership and that the operation stopped. If a file was edited in place, preserve the edits before [extracting a recovery copy](share.md#undo). Verify each application's normal checks afterwards.
