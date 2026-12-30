# Contributing to N27

## Reporting and requests

Use the [issue forms](https://github.com/9527SI/n27/issues/new/choose) for bugs or feature requests. Include your OS, filesystem, Node and N27 versions, a minimal project and the expected result. For disk measurements, use `n27 audit --redact --json`. Remove credentials, private registry URLs and paths that identify you or your team from all output.

## Development

Run the checks from a fresh checkout with Node.js 22+.

The [CI workflow](https://github.com/9527SI/n27/actions/workflows/ci.yml) and [public download checks](https://github.com/9527SI/n27/actions/workflows/downloads.yml) verify the operating system, runner and Node.js architectures, and Node.js major version before testing. Keep the [tested platforms](docs/quick-start.md#tested-platforms) and `scripts/check-platform.mjs` in sync with both workflows.

Apple silicon jobs for the same commit run one at a time across both workflows to limit simultaneous requests for hosted Macs. A pending job can be waiting for the other workflow. Intel Mac, Windows and Linux jobs run independently.

~~~sh
npm ci --ignore-scripts
npm test
npm run test:inspect
npm run test:package
npm run smoke
npm run test:typescript
~~~

Use disposable projects for installation and migration tests. The smoke test packs three small fixtures offline, then serves them from a temporary loopback registry. It checks hard links, version isolation, aliases and zero registry requests during a frozen offline install. The separate TypeScript integration test downloads the real compiler from npm and compares the generated JavaScript before and after migration.

On Windows, run `npm run test:windows` to exercise a temporary portable installation without changing PATH. On a volume with hard links, use `npm run bench:sharing` to compare separate copies with linked files.

Run `npm run --silent bench:versions` to [compare two pinned TypeScript versions](docs/performance.md#two-typescript-versions). The initial downloads need the public npm registry. The comparison runs offline in temporary projects and verifies file contents, version resolution and store overlap.

If a command changes, update the root README and the seven translations in [docs/i18n](docs/i18n). For benchmark changes, record the OS, storage setup and whether the store was populated.

## Project site

Run `node --test test/unit/site.test.mjs test/unit/pages.test.mjs` to check both languages and simulate deployment failures offline. Use `node site/build.mjs` in a fresh checkout to render the site. The build creates `_site` and refuses to replace an existing directory.

Run `node scripts/check-site.mjs /absolute/path/to/chrome` with a recent Chromium browser. It checks both languages at 320, 390, 768 and 1280 CSS pixels, including the unit switch in both example reports. The test uses temporary browser profiles and a simulated clipboard to check Codex and Claude Code commands, prompts and manual selection when copying is blocked.

The [Pages workflow](https://github.com/9527SI/n27/blob/main/.github/workflows/pages.yml) publishes only the rendered files. Use the [redacted sharing benchmark](docs/performance.md#file-sharing) for examples. Keep personal paths, analytics, third-party scripts and project data out of the site.

After deployment, run `node site/verify.mjs` from the deployed commit to repeat the read-only check. It compares the public homepages, example reports, sitemap and assets byte for byte with a fresh render. It also checks response types and flags indexing restrictions in homepage headers. Cache propagation can take about ten minutes. Retry only the `verify` job if needed. A passing check confirms delivery. Search engines decide when to index the pages.

维护者：[9527SI](https://github.com/9527SI)。缺陷和建议请通过对应模板提交，避免贴出密钥与私有目录。
