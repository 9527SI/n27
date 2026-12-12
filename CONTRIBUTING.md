# Contributing to N27

## Reporting and requests

Use the [issue forms](https://github.com/9527SI/n27/issues/new/choose) for bugs or feature requests. Include your OS, filesystem, Node and N27 versions, a minimal project and the expected result. For disk measurements, use `n27 audit --redact --json`. Remove credentials, private registry URLs and paths that identify you or your team from all output.

## Development

Run the checks from a fresh checkout with Node.js 22+.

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

If a command changes, update the root README and the seven translations in [docs/i18n](docs/i18n). For benchmark changes, record the OS, storage setup and whether the store was populated.

维护者：[9527SI](https://github.com/9527SI)。缺陷和建议请通过对应模板提交，避免贴出密钥与私有目录。
