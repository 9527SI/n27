<p align="center"><img src="docs/assets/n27-wordmark.svg" alt="N27" width="220"></p>
<h1 align="center">How many copies of TypeScript are on your disk?</h1>
<p align="center">Measure duplicate files in <code>node_modules</code>. Share identical files across projects. Keep each project's versions.</p>
<p align="center">
  <a href="https://github.com/9527SI/n27/actions/workflows/ci.yml"><img src="https://github.com/9527SI/n27/actions/workflows/ci.yml/badge.svg?branch=main" alt="Windows, macOS and Linux CI"></a>
  <a href="CHANGELOG.md"><img alt="Source version 0.3.0" src="docs/assets/badge-version.svg"></a>
  <a href="#installation"><img alt="Node.js 22+" src="docs/assets/badge-node.svg"></a>
  <a href="LICENSE"><img alt="MIT license" src="docs/assets/badge-license.svg"></a>
</p>

**English** · [简体中文](docs/i18n/zh-CN.md) · [繁體中文](docs/i18n/zh-TW.md) · [日本語](docs/i18n/ja.md) · [Deutsch](docs/i18n/de.md) · [Español](docs/i18n/es.md) · [Français](docs/i18n/fr.md) · [Русский](docs/i18n/ru.md)

[**Install from npm**](https://www.npmjs.com/package/@9527si/n27/v/0.3.0) · [Download 0.3.0](https://github.com/9527SI/n27/releases/tag/v0.3.0) · [Try it offline](#try-it-without-a-project) · [AI agents](#build-your-next-app-with-an-agent) · [Audit your projects](#audit-your-projects) · [Interactive comparison](https://9527si.github.io/n27/) · [Migrate from npm](#migrate-from-npm) · [CLI](#commands) · [GitHub Marketplace](https://github.com/marketplace/actions/n27-dependency-disk-audit)

In [three npm projects using TypeScript](docs/performance.md#existing-npm-installs), sharing identical files reduced NTFS allocation by **40.77 MiB** after counting recovery data. Start with a [read-only scan](#audit-your-projects) or [preview sharing in existing projects](#optimize-existing-projects). For new installs, N27 uses [pnpm](https://pnpm.io/) to share files on the same volume. Each app keeps its own `node_modules`.

**Try it without a global install.** With Node.js 22+ and npm, open a new empty folder outside your projects. npm downloads the pinned CLI into its cache if needed.

~~~sh
npm exec --ignore-scripts -- @9527si/n27@0.3.0 demo
~~~

Look for **42** from each temporary app. On a volume with hard links, compare the two **By file ID** totals. N27 removes the demo apps and their store. [See example output](docs/quick-start.md) or [compare real TypeScript installs](#three-projects-one-lockfile).

**Keep the CLI for projects or AI agents.** If the `n27` command is free, install the [npm package](https://www.npmjs.com/package/@9527si/n27/v/0.3.0) from a trusted folder. [Other installation options](#installation)

~~~sh
npm install -g --ignore-scripts @9527si/n27@0.3.0
~~~

## Build your next app with an agent

> Create a TypeScript app in a new folder. Use N27 to share dependencies and show me which files are shared.

The [N27 skill](docs/agents.md) guides new projects toward shared installs and respects existing lockfiles and package manager choices. [Choose Codex or Claude Code](https://9527si.github.io/n27/#agents) to copy the setup commands and try the skill on temporary apps before opening a project.

[Compare two projects](https://9527si.github.io/n27/#agent-projects) to see how much space their unshared files occupy without scanning the pnpm store. You can also [measure the store separately](docs/agents.md#how-much-space-does-the-pnpm-store-add) without counting shared files twice.

With the full CLI, preview the Codex installation first. For Claude Code, add `--agent claude` to both commands.

~~~sh
n27 skill install
~~~

Check the destination. If it looks right, install once and start a new agent session.

~~~sh
n27 skill install --apply
~~~

The [offline trial](docs/agents.md#try-the-skill-without-a-project) runs the same dependency in two apps. Look for `runtimeResult: 42` and compare the bytes counted by file ID. After an upgrade, [check the installed files](docs/agents.md#check-the-installation) with `n27 skill status` (alpha.15+). If an update is available, [preview it](docs/agents.md#update-the-instructions) with `n27 skill update`.

Prefer to start with an inventory? `n27 scan ./projects --measure` [finds projects and measures installed files](docs/audit.md#find-projects-under-a-folder) without exposing paths by default. Use `--duplicates` in place of `--measure` to compare contents. To skip an existing `./projects/archive` folder, add [`--exclude archive`](docs/audit.md#exclude-project-folders) to either command. Both scans leave your files in place.

To limit hashing to 64 MiB across the projects and store, select **Limit hashing to 64 MiB** in the [duplicate scan example](https://9527si.github.io/n27/#duplicates) or add [`--max-read-bytes 67108864`](docs/audit.md#limit-content-reads). If the next read would exceed the limit, N27 stops without printing a report.

## Audit your projects

**Which files are linked only inside one project?** Run `n27 scan ./projects --measure --allocation`. In our [three-project TypeScript test](docs/performance.md#allocation-within-one-project), those files occupied **36 KiB per project** with hard links. Shared files still count toward the combined total. The read-only scan shows both file lengths and allocated blocks.

**Just checking disk usage?** [Download N27 Inspect](https://github.com/9527SI/n27/releases/download/v0.3.0/n27-inspect-0.3.0.mjs) (127.9 KiB) and [verify its SHA-256](docs/releases.md#verify-a-download). The [single file](docs/inspect.md) runs offline with Node.js 22+. No global install or package manager required.

~~~sh
node n27-inspect-0.3.0.mjs scan ../projects --measure --package typescript
node n27-inspect-0.3.0.mjs scan ../projects --duplicates --top-packages 5 --top-copies 5
node n27-inspect-0.3.0.mjs audit --top-packages 5 --redact ../web ../api
~~~

**Why does size on disk differ from file size?** Select **Project file allocation** in the [command builder](https://9527si.github.io/n27/#discover) or add `--allocation`. [Compare three paths, two file IDs and their allocated blocks](docs/audit.md#project-file-allocation).

**How much does the pnpm store add?** In N27 0.2.0, [measure the projects and store together](docs/audit.md#project-and-store-allocation). Replace the paths with your pnpm 10 store and installed projects. This read-only check skips hashing and counts files shared by hard links once.

~~~sh
n27 audit --links-only --allocation --include-store ../store --redact ../web ../api
~~~

Add `--json` for `store.allocation.combinedBytes`. This measures allocated file blocks. Free space also depends on snapshots, other links and filesystem overhead.

Want a report you can open offline? Add `--html` to either scan and [save the output to a new file](docs/audit.md#save-a-folder-report). Check coverage at the top of the page. Names and paths stay hidden.

The first scan finds TypeScript. The next [ranks packages and projects](docs/audit.md#rank-packages-across-a-folder) in one pass. Keep names private or add `--package-names` to the second scan for local review. Writing a script? [Import the same file](docs/inspect.md#use-the-single-file-as-a-library) and request a summary with no individual project rows.

Prefer the source? The scanner runs on **Node.js 22+** with zero installed dependencies. Replace the two paths below with projects that already have `node_modules`. Pause installs while you scan.

~~~sh
git clone https://github.com/9527SI/n27.git
cd n27
node bin/n27.mjs audit --top 5 ../web ../api
node bin/n27.mjs audit --links-only --largest-packages 5 ../web ../api
node bin/n27.mjs audit --top-packages 5 ../web ../api
node bin/n27.mjs audit --links-only --project-sharing --package typescript ../web ../api
~~~

**Where did the space go?** A single large compiler can pass a zero-duplicate check. [`--links-only --largest-packages 5`](docs/audit.md#find-the-largest-packages) ranks packages by size without reading their contents. [`--top-packages 5`](docs/audit.md#rank-packages) ranks extra copies. Add `--redact` to hide names.

- **Where are the extra copies?** [Rank projects by duplicate bytes](docs/audit.md#rank-independent-copies) with `n27 scan ./projects --duplicates --top-copies 10` (alpha.15+). Already shared file IDs add nothing to the project score.
- **Does the store match the same copies?** If you compare a folder with a [local pnpm store](docs/audit.md#find-project-copies-already-in-a-store), check [Extra copies counted once](docs/audit.md#count-overlapping-copies-once). One independent file can count toward both project duplicates and store matches.
- **Large pnpm store?** [Look up just one package](docs/audit.md#look-up-a-package-in-a-large-store) with `n27 audit --lookup-store ../store --package typescript --redact ./web` (alpha.13+).
- **Which projects share TypeScript?** [Search a folder](docs/audit.md#find-one-package-across-projects) with `n27 scan ./projects --measure --package typescript` (alpha.15+). For known projects, use [`audit --project-sharing`](docs/audit.md#compare-sharing-across-projects) or [compare them with their store](docs/audit.md#store-matches-by-project).
- **Identical content** counts extra copies with different file IDs on the same volume. `--top 5` shows the largest groups and one example from each.
- **Zero duplicates in a single project?** From alpha.11, [compare a package with the store](docs/audit.md#find-separate-copies-of-store-files). One TypeScript install had 132 files matching the store by content and none by file ID. [Try a copy limit](https://9527si.github.io/n27/#matches).
- **One package at a time** — [Count](docs/audit.md#measure-one-package) matching physical folders and compare just their files. Try `--package typescript` or `--package @types/node`.
- **[Preview an offline report](https://9527si.github.io/n27/hardlink.html)** — use [`--html`](docs/audit.md#offline-html-report) to see a storage breakdown and ranked duplicate groups. It omits names and paths, runs without scripts and lets you switch to exact bytes.
- **Want a faster check?** Add `--links-only` in place of `--top 5` to skip reading file contents. Add `--redact` to hide project and file paths in text or JSON.

On large projects, [follow the scan](docs/audit.md#follow-a-long-scan) with `--progress` (alpha.11+). The scan never installs, rewrites or deletes dependencies. Two files with equal contents can still need independent writes. [How the counters work](docs/audit.md)

### Catch duplication in a pull request

Run the [N27 GitHub Action](docs/github-action.md) after your existing install. It writes a storage summary without an extra installation or a write token.

~~~yaml
- name: Measure node_modules
  uses: 9527SI/n27-action@7cb1e8982299b61ccabf892bd045160a1c09f107
~~~

Start with the report, then set `max-duplicate-bytes` based on a typical run. GitHub may log inputs. Use non-sensitive, checkout-relative paths.

- [Compare sharing between apps](docs/github-action.md#compare-projects) and [find the checkout storing its own copy](docs/github-action.md#find-the-checkout-with-a-separate-copy).
- [Keep build tools out of a deployment](docs/github-action.md#keep-a-build-tool-out-of-a-deployment) or [require a package in every checkout](docs/github-action.md#check-each-project) with `expect-folder: present`.

## Optimize existing projects

Preview the files and recovery costs with `n27 optimize ./projects --preview`. To try sharing and undo on temporary apps, run `n27 demo --share`. In-place edits affect all hard links. [Review the sharing and undo guide](docs/optimize.md) before changing files.

On a personal Windows NTFS drive, preview moving existing hard-link groups into a private store with `n27 optimize ./projects --personal --consolidate --preview`. Incomplete groups stay in place. Other accounts may lose access. [Check the limits and how to undo](docs/optimize.md) before sharing.

## Three projects, one lockfile

**45.11 MiB fewer unique file bytes** in three small TypeScript projects on Windows. The same frozen lockfile was installed offline in each project, with only the file import method changed.

| File import method | Files across three projects | Logical size | Size by unique file ID |
| --- | ---: | ---: | ---: |
| Copy | 459 | 67.69 MiB | 67.69 MiB |
| Hard link | 459 | 67.69 MiB | **22.59 MiB** |

**What about the store?** Including the same pnpm store in both groups brings the lengths by file ID to **90.28 MiB vs 22.61 MiB**. On NTFS, the corresponding [allocated space](docs/performance.md#allocated-file-blocks) was **91.61 MiB for copies and 23.02 MiB for hard links**. The store added only 40 KiB to the linked projects because they already shared 144 files with it.

[Compare both scopes](https://9527si.github.io/n27/#benchmark) · [Inspect the hard-link report](https://9527si.github.io/n27/hardlink.html#store-summary) · [Repeat the test](docs/performance.md#allocated-file-blocks). Compression, copy-on-write and links outside the selection can affect how much space you could reclaim.

**How much does a second project add?** With TypeScript 5.9.2 already installed, [another 5.9.2 project](docs/performance.md#adding-a-second-project) added **32 KiB** with hard links or **22.85 MiB** with copies on NTFS, including the pnpm store. With [5.9.3 in the second project](docs/performance.md#two-typescript-versions), 127 of 132 files still matched, but the hard-linked install added **15.27 MiB**. [Scan your own folder](docs/audit.md#save-a-folder-report).

## Installation

Check the [tested Node.js versions for Windows, macOS and Linux](docs/quick-start.md#tested-platforms) on x64 and ARM64.

### Install from GitHub Releases

> [!WARNING]
> **Before migrating**, keep the original checkout intact and test in a fresh copy. Use alpha.10 or newer, with long directory names on Windows. Some older previews can leave dependencies unavailable or remove development packages when settings change. [Read the migration notice](docs/migration.md#preview-then-decide).

Download the [CLI archive](https://github.com/9527SI/n27/releases/download/v0.3.0/n27-0.3.0.tgz) and [SHA256SUMS](https://github.com/9527SI/n27/releases/download/v0.3.0/SHA256SUMS) for Windows, macOS or Linux. [Verify the file](docs/releases.md#verify-a-download), then run the commands below from your download folder if the `n27` command is free. The package includes pnpm.

~~~sh
npm install -g --ignore-scripts ./n27-0.3.0.tgz
n27 --version
n27 demo
~~~

[Install in a local folder](docs/releases.md#try-the-package-without-changing-global-commands) · [Windows ZIP](https://github.com/9527SI/n27/releases/download/v0.3.0/n27-windows-0.3.0.zip) · [Release notes](https://github.com/9527SI/n27/releases/tag/v0.3.0)

**Windows without setup** — Verify the ZIP, extract it into a fresh folder and run `node n27.mjs demo` there. Keep the folder together. No PATH changes required. [Windows guide](docs/install-windows.zh-CN.md#windows-quick-start)

**Keeping several Windows versions?** From alpha.12, [optional setup](docs/install-windows.zh-CN.md#engine-reuse) can reuse the current installation’s verified pnpm files. A second application in our Windows test reused 19.09 MiB of engine files.

### Try it without a project

With the full CLI, run [`n27 demo`](docs/quick-start.md) offline. N27 creates one local package, then runs it in pairs of temporary apps. Every app must return `42`. Compare **By file ID** to see what changed when the apps shared files. The demo uses a separate store and cleans up afterward.

### Run from source

From the N27 checkout, install the pinned engine and try it in two temporary apps. No global pnpm installation is required. The first app downloads a dependency. The second installs from the store offline. Both run the same code.

~~~sh
npm ci --ignore-scripts
npm run demo
~~~

![The second demo app installs two packages offline and downloads zero](docs/assets/n27-terminal-demo.svg)

Use `node /path/to/n27/bin/n27.mjs` from a target project. For the short `n27` command, optionally run `npm link --ignore-scripts` in the N27 checkout if that command name is free. [Windows portable build](docs/install-windows.zh-CN.md) · [PowerShell walkthrough](docs/quick-start.md)

## Commands

Select individual npm projects with `n27 share ./web ./api` and measure them with `n27 audit --links-only --allocation ./web ./api`. In-place writes affect every hard link. [Check requirements and recovery](docs/share.md).

**Building a tool?** Import from `@9527si/n27` in alpha.19 and later. Use the [typed Node.js API](docs/api.md) for `audit()`, `doctor()` and `backups()`. With alpha.16 or newer, [`scan()`](docs/api.md#find-projects-from-nodejs) discovers projects in a selected folder. You can also [import all four functions from one Inspect file](docs/inspect.md#use-the-single-file-as-a-library) without installing pnpm.

| Goal | Command |
| --- | --- |
| Compare projects one level below a folder | `n27 audit --children ../projects --top 5` |
| [Limit each package to 32 MiB](docs/audit.md#limit-individual-packages) in CI (alpha.17+) | `n27 audit --links-only --max-package-bytes 33554432 --redact` |
| Limit duplicates to 100 MiB in CI | `n27 audit --max-duplicate-bytes 104857600 --redact` |
| Check the project layout and store volume before installing | `n27 doctor --redact ./web ./api` |
| [Check required direct packages](docs/migration.md#check-installed-dependencies) in installed pnpm projects (alpha.12+). | `n27 doctor --installed --redact ./web ./api` |
| Find the largest duplicate groups | `n27 audit --top 10 ./web ./api` |
| Export a path-free summary | `n27 audit ./web ./api --json --redact` |
| Check hard links without hashing | `n27 audit --links-only ./web ./api` |
| Check for [other hard links outside a single project](docs/audit.md#check-for-links-outside-a-scan) | `n27 audit --links-only --link-scope ./web` |
| Measure [projects and a pnpm store together](docs/audit.md#include-a-shared-store) | `n27 audit --links-only --include-store ./store ./web` |
| Find [separate copies of store files](docs/audit.md#find-separate-copies-of-store-files) on the same volume (alpha.11+). | `n27 audit --include-store ./store --compare-store --progress ./web` |
| [How much of each large package matches a separate store file?](docs/audit.md#store-matches-by-package) (alpha.12+) | `n27 audit --include-store ./store --compare-store --largest-packages 5 ./web` |
| Limit the [combined project and store size](docs/audit.md#limit-projects-and-store-together) to 250 MiB | `n27 audit --links-only --include-store ./store --max-combined-bytes 262144000 ./web` |
| [Find projects with separate store copies](docs/audit.md#find-project-copies-already-in-a-store) in a folder (alpha.17+) | `n27 scan ./projects --duplicates --lookup-store ./store --top-store-copies 5` |
| Compare one installed package | `n27 audit --package typescript ./web ./api` |
| Print a shareable offline report | `n27 audit --html --top 5 ./web ./api` |
| [Review a folder in your browser](docs/audit.md#save-a-folder-report) without names or paths (alpha.17+) | `n27 scan ./projects --measure --top 10 --html` |
| Measure the retained npm dependencies | `n27 backups --measure --redact` |
| Count active and saved dependencies together, with shared files counted once | `n27 backups --compare --redact` |
| Add a pinned dependency | `n27 add is-odd@3.0.1 -E` |
| Develop against a [local package](docs/migration.md#local-package-links) and reinstall offline | `n27 add ./lib --offline` |
| Install a standalone project | `n27 install` |
| [Check store reuse immediately after installation](docs/migration.md#verify-reuse-after-installing) (alpha.14+) | `n27 install --report-reuse` |
| [Prepare runtime dependencies offline](docs/migration.md#prepare-an-offline-runtime) beside a build project (full CLI, alpha.11+). | `n27 runtime ../runtime` |
| Check a deployment copy and omit development dependencies using its frozen pnpm lockfile. | `n27 doctor --prod` → `n27 install --prod` |
| [Skip optional packages](docs/migration.md#optional-dependencies) in a fresh deployment copy. Test the application before shipping. | `n27 doctor --prod --no-optional` → `n27 install --prod --no-optional` |
| Use a [file-ID budget](docs/audit.md#limit-total-file-size) to catch even one unexpected compiler in a deployment. | `n27 audit --links-only --package typescript --max-unique-file-bytes 0 ./runtime` |
| Reinstall from a warm store | `n27 install --offline --frozen-lockfile` |
| Find [direct and transitive users](docs/references.md) of a package | `n27 refs --package is-number ./web ./api` |
| See [which direct dependencies brought it in](docs/references.md#trace-a-package) | `n27 refs --why is-number ./web` |
| Find packages with multiple verified versions | `n27 refs --multiple-versions --children ./projects` |
| Locate the project's store | `n27 store path` |
| Compare copies and hard links offline, without choosing a project | `n27 demo` |
| Create a [first pnpm lockfile](docs/migration.md#create-the-first-lockfile) without installing dependencies | `n27 lock` |
| Import an npm lockfile for review | `n27 import` |
| Read CLI help in another language | `n27 help zh-CN` |
| See examples for one command | `n27 help audit en` |

Each command has its own `--help`. Run `n27 install --help` anywhere, even outside a project. Choose a language with `n27 help install zh-CN` or set `N27_LANG` to one of the eight supported locales.

## Leave build tools in the build checkout

**Already built your app?** With the full CLI from alpha.11, run this in a trusted standalone project with registry dependencies, a pnpm 10 lockfile and a populated store.

~~~sh
n27 runtime ../runtime
n27 audit --links-only --package typescript --expect-folder absent ../runtime
~~~

N27 creates a new folder, copies just the manifest and lockfile from your project, then installs production dependencies offline. Your build keeps its tools. The second command checks for an unexpected compiler anywhere in the new tree. Add your compiled files and test the app there. [Measure the extra bytes](docs/performance.md#add-a-runtime-to-a-warm-build) · [Requirements and recovery](docs/migration.md#prepare-an-offline-runtime)

**Want to check first?** Run [`n27 runtime ../runtime --check --json`](docs/migration.md#check-a-runtime-before-installing) before either command above. It checks the inputs without creating the directory. The actual offline install verifies package availability.

**How much does the runtime add?** In alpha.15+, add [`--report-size`](docs/migration.md#compare-runtime-and-build-sizes) to the first command. The report shows how many dependency bytes the two trees share and counts each shared file once in the combined size.

**Starting with just a manifest?** In a fresh standalone project without a lockfile or `node_modules`, use `n27 lock` (alpha.10+) to resolve all versions. Review the lockfile, then install only the runtime dependencies with `n27 install --prod`. [See which downloads this can avoid](docs/migration.md#create-the-first-lockfile).

If your deployed app runs compiled JavaScript, it may no longer need the TypeScript compiler. In a separate deployment directory, put the built files, matching `package.json`, `pnpm-lock.yaml` and any required local dependencies. Use the full CLI from alpha.6 or newer.

~~~sh
n27 doctor --prod
n27 install --prod
~~~

The install freezes the lockfile and skips development dependencies. It stops on an existing development tree. Our [TypeScript test](https://github.com/9527SI/n27/blob/main/scripts/check-typescript.mjs) runs the same compiled program with zero compiler files in the deployment copy. [Production installs](docs/migration.md#production-installs)

## What gets shared?

One app can require `is-number@7` while another requires `is-number@6`. If both also need version 6 through a dependency, eligible files can be shared. Moving one app away leaves the other app's ordinary registry dependencies intact.

![Two projects keep separate lockfiles and share files for is-number version 6](docs/assets/n27-shared-versions.svg)

pnpm handles resolution and storage. N27 adds cross-project disk measurements, package references, guarded npm migration and a consistent install policy. If you already use pnpm, start with `audit` and `refs`. You can keep your install workflow.

For hard links, keep the store and projects on the same volume. Choose a dedicated absolute `N27_STORE_DIR` when testing earlier previews. From alpha.10, [write commands also check the store selected by pnpm](docs/migration.md#changing-a-store-or-layout) when this variable is unset. The default import method may clone or copy files. Avoid editing files inside `node_modules` because a hard-linked file can have other users.

In a **fresh checkout**, the [CLI](docs/migration.md#choose-how-dependencies-are-shared) lets you try `n27 install --import-method hardlink` for read-only dependencies. If your tools patch installed files, use `--import-method clone-or-copy`. The choice applies to one command and leaves your configuration intact.

## Migrate from npm

Run `n27 doctor` first. It flags conflicting lockfiles, existing dependency directories, workspaces, install scripts and unfinished operations. With `N27_STORE_DIR` set, it also checks whether the store and project are on the same volume. It runs without an installed engine. [Preflight results](docs/migration.md#check-before-installing)

1. Use a clean copy of a trusted standalone project. Keep the original npm lockfile and a tested way back.
2. Run `n27 install` and review the prompt. The default is **No**. Approval backs up the manifest, npm lockfile and existing dependency directory before importing and installing frozen.
3. Run your build and tests. Review `package.json` and `pnpm-lock.yaml`. Keep the backup private and out of Git. The backup can temporarily increase disk use.

**Why did disk use go up?** Migration keeps the old installation so you can recover it. Run [`n27 backups --measure --redact`](docs/migration.md#inspect-migration-backups) to check the saved npm files and measure those dependencies. From alpha.10, [`--compare`](docs/migration.md#how-much-space-do-both-installations-use) also shows what the current install shares with the backups. Both checks leave your files intact.

Noninteractive migration needs explicit `n27 install --migrate`. A frozen installation requires an existing pnpm lockfile. N27 disables lifecycle scripts and pnpmfile hooks. Projects that need build scripts, workspace installs or custom layouts need separate review. [Migration and recovery](docs/migration.md)

## Help improve N27

Does a single project show zero reuse? [Try the comparison and share what you found](https://github.com/9527SI/n27/discussions/1). Rounded totals and your filesystem are enough. For a reproducible problem, [file an issue](https://github.com/9527SI/n27/issues/new/choose). Keep private names, paths, configuration and raw logs out of public posts.

[Contributing](CONTRIBUTING.md) · [CI matrix](https://github.com/9527SI/n27/actions/workflows/ci.yml) · [Security](SECURITY.md) · [Architecture](docs/architecture.md) · [Changelog](CHANGELOG.md) · [MIT](LICENSE) · [9527SI](https://github.com/9527SI)
