# Contributing to N27

## Reporting and requests

Use the [bug report](.github/ISSUE_TEMPLATE/bug_report.yml) or [feature request](.github/ISSUE_TEMPLATE/feature_request.yml) form in GitHub Issues after the repository is public. Report your OS, Node and N27 versions, a minimal project and the exact output. Redact credentials, private registry URLs and paths that identify you or your team.

## Development

Requires Node.js 22+. Run the checks from the root:

~~~sh
npm ci --ignore-scripts
npm test
npm run smoke
~~~

Make changes in a disposable project, not a production checkout. Keep installation and migration behavior reproducible. If a command changes, update the root README and the seven translations in [docs/i18n](docs/i18n). For benchmark changes, record the OS, storage setup and whether the store was populated.

维护者：[9527SI](https://github.com/9527SI)。缺陷和建议请通过对应模板提交，避免贴出密钥与私有目录。
