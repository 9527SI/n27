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

## Personal sharing on Windows · development build

Check `n27 optimize --help` in your local checkout. The published alpha.21 CLI lacks `--personal`. Choose a private development machine with a fixed, local NTFS drive, 4 KiB clusters and PowerShell. Use your ordinary Windows account. The process token must use your account as the default owner. Keep the installed package manager for CI and production.

~~~sh
n27 scan ./projects --measure --allocation --summary --json
n27 optimize ./projects --personal --backup ./personal-index --preview --json
n27 optimize ./projects --personal --backup ./personal-index --apply --confirm PLAN_ID --json
n27 scan ./projects --measure --allocation --summary --json
n27 optimize ./projects --personal --undo ./personal-index --preview --json
~~~

Review the exact plan, partial coverage and recovery location first. An interactive terminal can instead prompt for YES. As with standard sharing, keep writers stopped, verify each project and repeat trust and exclusion options. Use a new backup directory outside projects. A partial scripted operation requires `--accept-partial`. If the store cannot be created at the drive root, choose a new `--personal-store DIR` with a physical, writable parent on the same volume outside projects. Repeat this option on subsequent runs and undo.

**This changes access to the selected dependency files.** The default location is `.n27-store-<Windows SID>` at the volume root. The store is private to the current user. N27 reads installed bytes and creates each new SHA-256 object under this account. It never takes ownership of an original. Different original owners and access lists can qualify. The process needs permission to read the source, create a sibling link and replace the destination. Denied or busy entries are skipped. Review `stats.access`, `stats.metadata`, `stats.special`, `rejected` and `skippedWrites`. Do not elevate to force inclusion.

- Store objects allow reading, execution and replacement of individual names. The account cannot open the shared data for in-place writing under the new access rules. Changing object permissions later affects all links. Other accounts, services and tools that patch files can lose access. Exclude those projects or detach the links first.
- The scan checks installed package names and registry versions against local lock metadata. It can match static files across package paths, versions and projects. It skips tracked trees, links, compressed files, extra streams, protected or denying access lists, known mutable locations, manifests and most install hooks. `--native` also permits selected platform binaries. Small independent files qualify if they occupy allocated blocks and sharing is expected to save space after indexing. Existing personal objects can serve one new copy. Existing links are left alone.
- The preview counts a new object once. `allocationReduction` measures the change across affected file IDs, including their store objects. `netAllocationReduction` also subtracts the new index allocation. Do not add the size of those objects to a project scan again. Existing orphan objects outside a plan are excluded from these totals. The mode does not enable or remove compression.
- Keep the store **and** the private index. The index records identities and timestamps. The store provides the unchanged content for undo. There is no second backup of the bytes. Undo verifies a fresh selection and skips changed objects or replaced paths. It restores independent copies with current local ownership and inherited permissions. It removes a verified object created by this plan only after detaching its last project link. Undo later plans first. Preserve both directories if interrupted. Separately protect any local dependency edits before sharing.

### Consolidate existing hard links

Use `--consolidate` only when you want to replace older hard-link relationships. Plain `--personal` still skips existing links. Use a new recovery directory. Repeat the same store, exclusions and scoped repository trust options throughout.

~~~sh
n27 optimize ./projects --personal --consolidate --backup ./migration --preview --json
n27 optimize ./projects --personal --consolidate --backup ./migration --apply --confirm PLAN_ID --json
n27 optimize ./projects --personal --undo ./migration --preview --json
~~~

1. Each file ID costs space once. All its names must be verified within eligible dependency trees. External names, exclusions, inaccessible paths and existing store links prevent adoption of a partial group. Link limits apply to whole groups. An isolated group with one ID and no matching store object stays in place.
2. Review `linkedSources`, `linkedPaths` and `stats.outsideSelection`. The last count includes project paths already referencing the store. The planner reuses verified objects and requires expected savings above the estimated index cost. For selected static platform tools, add `--native` to both preview and apply.
3. Stop writers. N27 stages all names for each family and retains a temporary link to the original during replacement. It attempts to roll back that family on a failed rename. After an abrupt interruption keep the store, index and any temporary names for review. Check `consolidatedSources`, `consolidatedPaths` and `skippedWrites` after applying.
4. **Undo creates independent files with local permissions.** Original IDs and prior link relationships cannot be recreated. Older receipts cannot recognize migrated IDs. Keep all receipts and undo newest first. Allow additional free space for every detached path. Omit `--consolidate` and `--native` from undo. Never overwrite files based on paths in an old receipt.

## In development · deeper matching and Windows compression

These options are in the development checkout. Check `n27 optimize --help` on your installed full CLI. The alpha.21 download lacks them. Preview each stage **after** measuring the previous one. Keep the same scan root, trust settings and exclusions. Use a different new, private recovery directory per stage.

~~~sh
n27 optimize ./projects --deep --backup ./links --preview --json
n27 optimize ./projects --compress --backup ./copies --preview --json
n27 optimize ./projects --compress --unique-only --backup ./singletons --preview --json
n27 scan ./projects --measure --allocation --summary --json
~~~

- `--deep` extends hard-link matching within one project and to verified nested Yarn Classic packages. Identical maps, fonts, images and text assets with the same extension in the same package can match at different paths. Scripts still need the same relative path. Existing permission and package checks apply. Cross-version matching remains a separate choice.
- `--compress` selects eligible files with equal SHA-256 across at least two physical file IDs. It changes the NTFS compression attribute of each independent copy. Files may retain different permissions. A hard-linked file counts as one comparison witness and is never compressed. Add `--unique-only` for a separate pass on files seen once in this eligible set. Already compressed files stay in the comparison. These passes are alternatives to hard links for some files. Share first, as compressed files are excluded from subsequent linking.
- Use a local fixed Windows NTFS volume with 4 KiB clusters and PowerShell. Compression can increase CPU use. Test typical development tasks. This mode can include physical packages in workspace and pnpm layouts with a project lockfile. It checks installed package identity and limits writes to selected static file types. It skips links, extra data streams, manifests and lockfiles. The size range is 4,097 bytes to 128 MiB. Raise the minimum with `--min-bytes`. The optional `--native` includes selected SWC and Rollup platform libraries. GeoIP Lite data files qualify only for the duplicate pass.
- An in-memory LZNT1 estimate filters out gains below one allocation unit. On apply, N27 verifies the file ID and digest, measures allocation and undoes a compression that saves no blocks. Inspect `skippedWrites`, `skippedNoGain` and the measured `netAllocationReduction`. Compression preserves logical lengths and duplicate hashes. Compare allocated blocks over the same scope and subtract the new recovery index allocation once.
- The private compression index contains identity and content digests, with no copy of the file data. It can reverse the attribute on unchanged files. It cannot recover lost bytes. Reserve free space to decompress. Preview in reverse order with `--compress --undo ./singletons --preview`, then `--compress --undo ./copies --preview` and finally `--undo ./links --preview`. Keep all indexes and verify each result before continuing. Do not repeat file-selection flags on undo.

## Automation and undo

~~~sh
n27 optimize ./projects --backup ./recovery --preview --json
n27 optimize ./projects --backup ./recovery --apply --confirm PLAN_ID --json
n27 optimize ./projects --undo ./recovery --preview
n27 optimize ./projects --undo ./recovery
~~~

Use the exact `planId` from the preview and repeat your options. Review incomplete coverage before explicitly adding `--accept-partial` for a scripted apply. Keep the same discovery exclusions and repository trust on undo. For scripted undo, use its own preview ID. N27 checks file IDs, membership, timestamps, content, permissions and project input identities. It refuses changes to unexpected links or replaced lockfiles. Already independent files are left in place.

A stopped batch may leave some verified replacements, a recovery directory, temporary files or a stale marker. Stop all writers, preserve recovery data, inspect the state and use undo on the unchanged links. Only remove a stale operation marker after verifying ownership and that the operation stopped. If a file was edited in place, preserve the edits before [extracting a recovery copy](share.md#undo). Verify each application's normal checks afterwards.
