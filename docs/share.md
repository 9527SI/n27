# Share files in existing npm projects

[简体中文](zh-CN/share.md) · [Read a disk audit](audit.md)

Available in the full GitHub alpha.21 CLI. The npm alpha.19 release predates this command. For automatic discovery and an interactive preview, see [optimize](optimize.md). Replace `n27` below with `node bin/n27.mjs` when running from source. N27 Inspect stays read-only.

## Measure and preview

Try `n27 demo --share` first. It creates two temporary npm trees with synthetic lock metadata, shares an example file, verifies its bytes, restores the separate copies and removes the demo. It runs offline without npm, pnpm or directory junctions. The size of this generated example is independent of your project's savings.

~~~sh
n27 scan ./projects --measure --allocation --summary
n27 audit --links-only --allocation --project-sharing ./web ./api
n27 share ./web ./api
n27 share --package typescript --json ./web ./api
~~~

Select 2–64 trusted, physical npm project roots on one local volume. Use the same order each time. The preview reads package data and candidate bytes. It does not install packages, invoke pnpm or run dependency lifecycle scripts. Git is required for repositories. It must trust the checkout, report a clean working tree and ignore the dependency folder. Use trusted Git configurations, including configured filters. Keep other writers stopped throughout all checks and changes.

- Use standalone projects with `package-lock.json` v2 or v3 and an installed `node_modules/.package-lock.json`. Mixed locks, pnpm layouts, patch directories and workspaces are outside this workflow.
- N27 compares name, version, SHA-512 lock integrity, package-relative path, size, permissions and actual SHA-256 content. Lock metadata identifies a package. It does not authenticate locally installed bytes against the original tarball.
- Candidates are regular, previously unlinked files in at least two projects. The selection covers common JavaScript, declaration, source map, CSS, text, JSON and static asset extensions. It excludes package manifests, CLI entries, native binaries, hidden directories and packages with detected install hooks. Use this only for immutable registry packages. Review custom tools and postinstall patches yourself.
- The default size range is 4 KiB to 64 MiB. Set `--min-bytes 1024` for smaller candidates. That can increase processing time and recovery overhead. Add `--package-names` to identify the top packages locally. Names are hidden by default.
- Windows uses system PowerShell for owner, ACL and alternate stream checks. Files with a different owner from the current process default, explicit or protected permissions, nonstandard attributes and extra streams are skipped. POSIX checks use system Python 3 and skip extended attributes or different ownership. Do not elevate or change ownership to force a match.

## Apply and verify

**A hard link shares in-place edits, timestamps and permissions across projects.** Never run a tool that patches linked dependencies before undoing the links. Each project keeps its dependency tree and version selection. Reinstalling can replace its links with independent files.

~~~sh
n27 share --apply --backup ./recovery ./web ./api
n27 audit --links-only --allocation --link-scope --project-sharing ./web ./api
~~~

Choose a new directory under a private existing parent outside all projects. The CLI first writes and reads back compressed copies and an index. They include third-party file contents and local relative paths. Retain both files. N27 verifies each replacement using a temporary sibling and a rename. Concurrent programs do not honor N27's lock. A crash can leave a partial batch, temporary names or an operation marker. Inspect interrupted operations before removing any stale marker. Run your application checks afterwards.

The preview's `bytes` counts the lengths of copies selected for replacement. `allocatedBytes` uses filesystem blocks and can be null. `recoveryBytes` after applying counts the saved files' lengths. None of these counters can predict free space. Measure free space separately and include recovery storage in any published comparison.

## Undo

~~~sh
n27 share --undo ./recovery ./web ./api
n27 share --undo ./recovery --apply ./web ./api
~~~

The first command previews. The second creates independent copies of unchanged links. Provide the same projects and keep their manifests and lockfiles intact. N27 derives targets from eligible installed packages and checks the recorded file IDs, membership, metadata and contents. It keeps the recovery directory. A repeated undo leaves already separated files in place. Review changed or reinstalled files manually. The receipt cannot authorize writing to arbitrary paths.

If a shared file was edited later, preserve the current work first. `index.json` records zero-based project indices and paths relative to each node_modules directory. Each record identifies a raw DEFLATE slice in `contents.deflate` by byte offset and length, plus the SHA-256 of the uncompressed file. Use a separate directory for manual recovery. Do not apply paths from an untrusted index.
