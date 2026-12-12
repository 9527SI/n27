<p align="center"><img src="docs/assets/n27-wordmark.svg" alt="N27" width="300"></p>
<p align="center">
  <a href="CHANGELOG.md"><img alt="Version 0.1.0-alpha.2" src="docs/assets/badge-version.svg"></a>
  <a href="LICENSE"><img alt="MIT License" src="docs/assets/badge-license.svg"></a>
  <a href="#installation"><img alt="Node.js 22+" src="docs/assets/badge-node.svg"></a>
</p>

**English** · [简体中文](docs/i18n/zh-CN.md) · [繁體中文](docs/i18n/zh-TW.md) · [日本語](docs/i18n/ja.md) · [Deutsch](docs/i18n/de.md) · [Español](docs/i18n/es.md) · [Français](docs/i18n/fr.md) · [Русский](docs/i18n/ru.md)

[Install](#installation) · [Quick demo](#quick-demo) · [Commands](#commands) · [Contributing and feedback](#contributing-and-feedback)

# N27

**Share dependency files. Keep each project's versions.** N27 uses a same-volume store to avoid duplicate package files. Each project still has its own dependency tree, lockfile and `node_modules`.

## Installation

Requires Node.js 22+.

**Local preview (available now):** From the folder with the prebuilt npm archive, run:

~~~sh
npm install -g ./n27-0.1.0-alpha.2.tgz
n27 --version
~~~

**After publishing to the npm registry:** `npm install -g n27`. N27 is not published yet. The local archive includes the pinned pnpm engine; you do not need to install pnpm globally.

**Manual Windows install:** Unzip the Windows bundle and run `node .\\setup.mjs`. [Windows installation guide](docs/install-windows.zh-CN.md).

Enter the project folder and run **`n27 install`**. Eligible npm projects get a one-time migration prompt. No is the default; on approval, N27 retains the npm lockfile and backs up existing dependencies before attempting a frozen install.

## Quick demo

From the **source checkout**, run `npm ci --ignore-scripts` once and `npm run demo`. The demo installs the same dependency in two temporary projects and checks that the second project can install offline.

![Windows output from two temporary projects: the second reuses both packages and downloads zero](docs/assets/n27-terminal-demo.svg)

[Step-by-step guide](docs/quick-start.md) · [New and existing projects](docs/adoption.zh-CN.md)

## Commands

| Command | Action |
| --- | --- |
| `n27 install` | Install dependencies; offer migration if this is an eligible npm project. |
| `n27 add is-odd@3.0.1 -E` | Add a package and pin its version. |

<details>
<summary>Advanced: audit, package references and lockfiles</summary>

- `n27 audit [project ...]`: inspect file reuse without changing projects.
- `n27 refs --package is-number [project ...]`: show project references to each installed version.
- `n27 store path`: show the active store.
- `n27 install --offline --frozen-lockfile`: use a populated store and the existing lockfile.
- `n27 import`: import an npm lockfile manually. See the [migration guide](docs/quick-start.md#migrate-an-npm-project).

</details>

## How it works

N27 uses pnpm for installation. Matching files can share disk space on one volume, without forcing two projects to use the same versions. The read-only audit does not delete or reclaim anything.

![Design diagram](docs/assets/n27-shared-versions.svg)

## Before trying an existing project

Start with a clean copy and read the migration guide. Cross-volume installs may copy files; lifecycle scripts are disabled in this alpha. [Migration guide](docs/quick-start.md#migrate-an-npm-project)

## Contributing and feedback

Maintainer: [9527SI](https://github.com/9527SI). See the [contribution guide](CONTRIBUTING.md), [bug report template](.github/ISSUE_TEMPLATE/bug_report.yml) and [feature request template](.github/ISSUE_TEMPLATE/feature_request.yml).

## Release and license

[Changelog](CHANGELOG.md) · [MIT](LICENSE). This is a local alpha; npm downloads and GitHub stars will be shown after publication, when real data is available.

<!--
After the repository and package are public, verify these URLs before surfacing them:
[![npm version](https://img.shields.io/npm/v/n27)](https://www.npmjs.com/package/n27)
[![npm downloads](https://img.shields.io/npm/dm/n27)](https://www.npmjs.com/package/n27)
[![GitHub stars](https://img.shields.io/github/stars/9527SI/n27)](https://github.com/9527SI/n27/stargazers)
[![Star history](https://api.star-history.com/svg?repos=9527SI/n27&type=Date)](https://www.star-history.com/#9527SI/n27&Date)
[Releases](https://github.com/9527SI/n27/releases) · [Issues](https://github.com/9527SI/n27/issues) · [Contributors](https://github.com/9527SI/n27/graphs/contributors)
-->

<details>
<summary>Repository layout</summary>

```text
README.md           Start here
docs/
  i18n/             7 localized READMEs, plus English at the root
  assets/           Logo and diagrams
  quick-start.md    Usage and migration walkthrough
bin/                Public CLI entry point
src/                CLI, engine, migration, audit and reference tools
test/               Regression tests
scripts/            Demo, smoke tests and package builder
packaging/          Manual Windows installer source
bench/              Reproducible performance tests
.github/            CI and feedback templates
```

</details>
