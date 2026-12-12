# GitHub preview packages

N27 previews target trusted standalone Node.js projects. Each GitHub preview includes an npm-compatible package, a Windows ZIP and `SHA256SUMS`. Both installation packages include pnpm. Install Node.js 22 or newer separately.

## Verify a download

Download the asset and `SHA256SUMS` from the same [GitHub release](https://github.com/9527SI/n27/releases). Match the filename and the entire digest before installing. For example, for the CLI package run one command for your system.

| System | Command |
| --- | --- |
| Windows PowerShell | `Get-FileHash -Algorithm SHA256 .\n27-0.1.0-alpha.4.tgz` |
| macOS | `shasum -a 256 n27-0.1.0-alpha.4.tgz` |
| Linux | `sha256sum n27-0.1.0-alpha.4.tgz` |

For portable use, verify the Windows ZIP, extract it into a fresh folder and run `node n27.mjs --version` there. The [Windows guide](install-windows.zh-CN.md) also covers optional setup.

## Try the package without changing global commands

In an empty directory containing the verified CLI package, run the following. The installation reads the bundled engine and works without a registry connection.

~~~sh
npm install --prefix ./tools --offline --ignore-scripts --no-audit --no-fund ./n27-0.1.0-alpha.4.tgz
node ./tools/node_modules/n27/bin/n27.mjs --version
node ./tools/node_modules/n27/bin/n27.mjs audit --redact ../web ../api
~~~

Change the last two paths to your own installed projects. To use a global command instead, first check for an existing `n27` command and then use `npm install -g --ignore-scripts ./n27-0.1.0-alpha.4.tgz`.

## Maintainer checks

- Update the package version, lockfile, documentation examples, issue form, badges and changelog together. Keep the npm package private until a separate registry release is intended.
- Run `npm test`, `npm run test:package` and `npm run smoke`. On Windows, `npm run test:windows -- --archive` verifies a temporary ZIP. Only the explicit `--export` option writes verified packages to `dist`.
- Run **Preview release** manually on the intended commit for a rehearsal. It calls the CI matrix and uploads the verified npm and Windows packages as short-lived workflow artifacts. A manual run cannot publish a release.
- Pushing a matching `vX.Y.Z-alpha.N` tag runs verification again. The publish job checks both artifacts and computes SHA-256 checksums. Only the publish job has write permission. It creates a GitHub prerelease for the existing tag. It never runs `npm publish`.
- After publication the workflow passes the version and SHA-256 digest of `SHA256SUMS` to the [download checks](../.github/workflows/downloads.yml). The checks fetch the public files on all three operating systems and exercise offline installation, including the store change guard. A failed public check requires investigation even if the release is already visible.
- Confirm the release page shows the expected checksum digest. Update the fallback version and digest in the download workflow for later manual checks. You can also run `npm run test:downloads -- VERSION SHA256_OF_SHA256SUMS` locally.
- Check the published files before announcing a preview. Use a new version for any replacement build.

[Contributing](../CONTRIBUTING.md) · [Changelog](../CHANGELOG.md)
