# Quick start · 快速开始

## One run without a global install · 无需全局安装，先试一次

Use Node.js 22+ and npm in a new empty directory outside any project. [Copy the demo command](https://9527si.github.io/n27/#try) or use the line below. If npm asks to download a package, check the name and version against the command. The first download needs a connection.

使用 Node.js 22 或更高版本和 npm。在项目之外新建一个空目录，进入后[从官网复制演示命令](https://9527si.github.io/n27/zh-CN/#try)或执行下方命令。首次下载需要联网。如果 npm 提示下载，请核对包名和版本。

~~~sh
npm exec --ignore-scripts -- @9527si/n27@0.3.0 demo
~~~

[npm exec](https://docs.npmjs.com/cli/v11/commands/npm-exec/) caches the CLI. The demo itself runs offline and removes its temporary apps and store. Check for **42** and compare **By file ID** in the table below. To use `n27` directly or set up an [agent skill](agents.md), keep a [full CLI installation](../README.md#installation) in place.

npm 会缓存 CLI。演示本身离线运行，结束后会清理演示应用和临时仓库。确认所有应用都返回 **42**，再对照下方的示例查看 **By file ID**（按文件 ID 去重）一行。要直接使用 `n27` 命令或配置 [AI 助手技能](zh-CN/agents.md)，请保留一份[长期使用的 CLI 安装](i18n/zh-CN.md#安装与演示)。

## Tested platforms

The table shows which Node.js versions run in [source CI](https://github.com/9527SI/n27/actions/workflows/ci.yml). To find your column, run `node -p "process.arch"`.

**已测试的平台**　下表列出[源码测试](https://github.com/9527SI/n27/actions/workflows/ci.yml)使用的 Node.js 版本。执行 `node -p "process.arch"` 查看当前 Node.js 的架构，再对照相应列。

| System · 系统 | x64 · Node.js | ARM64 · Node.js |
| --- | --- | --- |
| Windows | 22, 24, 26 | 24 |
| macOS | 24 | 22, 24, 26 |
| Linux | 22, 24, 26 | 24 |

Node.js 24 covers all six combinations. [Download checks](https://github.com/9527SI/n27/actions/workflows/downloads.yml) also verify the published GitHub and npm packages on all six with Node.js 24, including the portable ZIP on both Windows architectures.

Node.js 24 覆盖全部六种组合。[下载验证](https://github.com/9527SI/n27/actions/workflows/downloads.yml)还会在这六种环境中用 Node.js 24 核验 GitHub 和 npm 的公开安装包，并在两种 Windows 架构上测试便携 ZIP 包。

## Try it offline · 离线体验

With the full CLI from alpha.10, run `n27 demo` from any directory. If you have the source checkout, install the pinned engine with `npm ci --ignore-scripts` first, then use `node bin/n27.mjs demo`. The single-file N27 Inspect download has no installation engine.

从 alpha.10 起，在任意目录执行完整版的 `n27 demo`。使用源码时，先运行 `npm ci --ignore-scripts` 安装固定版本的引擎，再运行 `node bin/n27.mjs demo`。单文件 N27 Inspect 不含安装引擎。用 PowerShell 可以切换中文界面。

~~~powershell
$env:N27_LANG = "zh-CN"
n27 demo
n27 demo --json
~~~

The demo packs a local dependency in a temporary folder, creates a lockfile and installs it offline in two apps per method. All apps run the same function and must return `42`. Compare the **By file ID** row. The hard-linked pair can share the same bytes with each other and the temporary store. Those two sharing rows overlap. The totals cover only this package and actual disk allocation varies. If hard links are unavailable on the temporary volume, the report shows only the copy group and the JSON difference is `null`.

演示会在临时目录创建一个本地依赖及锁文件。每组两个应用，离线安装后都必须返回 `42`。先看**按文件 ID 去重**一行。应用之间共用的文件也可能与临时仓库共用，所以两行共享字节数不能相加。只统计演示包，磁盘实际分配空间可能不同。临时卷不支持硬链接时只显示副本组，JSON 里的差值为 `null`。

### Example on Windows NTFS · Windows NTFS 演示结果

| Two apps using `n27-demo-lib` · 两个应用使用同一演示包 | Copies · 独立副本 | Hard links · 硬链接 |
| --- | ---: | ---: |
| By file ID · 按文件 ID 去重 | 131,314 B | 65,657 B |
| Shared between apps · 应用之间共享 | 0 B | 65,657 B |
| Shared with the store · 与仓库共享 | 0 B | 65,657 B |
| Extra copies · 额外副本 | 65,657 B | 0 B |
| Separate copies matching the store (alpha.11+) · 与仓库同内容的独立副本 | 131,314 B | 0 B |

Two copies match the store. Only one of them is extra across the two apps. [Read the counters](audit.md#find-separate-copies-of-store-files).

两份独立副本都与仓库内容一致。只比较两个应用时，其中一份算额外副本。

For a larger example with TypeScript, [try a 32 MiB limit on three projects and their store](https://9527si.github.io/n27/#budget). [在包含 TypeScript 的三个项目上试算 32 MiB 的合计上限](https://9527si.github.io/n27/zh-CN/#budget)。

The demo uses its own store and configuration. It removes the temporary directory after the check. For a real registry package, use `npm run demo` in the source checkout or walk through the commands below. That example needs network access for the first install.

演示使用独立仓库和配置，结束后会清理临时目录。想换成真实的公共包，可参考[中文项目首页](i18n/zh-CN.md)，在源码目录执行 `npm run demo`，或按下面的步骤手动尝试。这个例子首次安装需要联网。

## Install one package · 在第一个项目里试

需要 Node.js 22+。先在 PowerShell 打开 N27 源码目录，再运行：

~~~powershell
npm ci --ignore-scripts
if ($LASTEXITCODE -ne 0) { throw "N27 setup failed" }

$n27 = (Resolve-Path .\bin\n27.mjs).Path
$node = (node -p "process.execPath").Trim()
$demo = Join-Path $env:TEMP ("n27-demo-" + [guid]::NewGuid().ToString("N"))
$app = Join-Path $demo "app-a"
New-Item -ItemType Directory -Path $app -Force | Out-Null
Set-Content -LiteralPath (Join-Path $app "package.json") -Encoding ASCII -Value '{"name":"n27-demo","version":"1.0.0","private":true}'
$previousStore = $env:N27_STORE_DIR
$env:N27_STORE_DIR = Join-Path $demo "store"
Push-Location $app
try {
  & $node $n27 add is-odd@3.0.1 -E
  if ($LASTEXITCODE -ne 0) { throw "N27 install failed" }
  & $node -p "require('is-odd')(3)"
  & $node $n27 audit
} finally {
  Pop-Location
  $env:N27_STORE_DIR = $previousStore
}
~~~

看到 `true` 后是审计结果。第一步只扫一个项目，即使 `Already hard-linked` 是 `0 B` 也正常：下一步再创建第二个项目。使用同一个 PowerShell 窗口。

## Compare two projects · 双项目演示

~~~powershell
$second = Join-Path $demo "app-b"
New-Item -ItemType Directory -Path $second -Force | Out-Null
Copy-Item -LiteralPath (Join-Path $app "package.json"), (Join-Path $app "pnpm-lock.yaml") -Destination $second
$previousStore = $env:N27_STORE_DIR
$env:N27_STORE_DIR = Join-Path $demo "store"
Push-Location $second
try {
  & $node $n27 install --offline --frozen-lockfile
  if ($LASTEXITCODE -ne 0) { throw "Offline install failed" }
  & $node -p "require('is-odd')(3)"
  & $node $n27 audit $app $second
} finally {
  Pop-Location
  $env:N27_STORE_DIR = $previousStore
}
~~~

The second app prints `true` without downloading packages, since it reuses the first app's lockfile and populated store.

第二个项目不下载包，也能输出 `true`。看这几行：

| 输出 | 怎么读 |
| --- | --- |
| `Logical` | 按文件路径累计，硬链接的多个路径也会各计一次。 |
| `unique file IDs` | 扫描范围内，同一个实体文件只计一次。 |
| `Already hard-linked` | 扫描范围内已经用硬链接共享的逻辑字节，不是待清理空间。 |
| `Identical content in separate files` | 同卷、内容相同但不是同一个文件。不是可回收空间承诺。 |

![实际运行结果](assets/n27-terminal-demo.svg)

图来自 Windows 两个独立测试目录，省略了进度行并缩短路径。大小会因系统路径、项目和仓库配置变化。教程没有扫外部仓库，也不会替你删除文件。

## Migrate an npm project

**安装好 N27 后，首选直接运行 `n27 install`。** 遇到单一 npm 锁文件会询问是否迁移；确认才备份、导入和冻结安装。见 [Windows 安装与自动迁移](install-windows.zh-CN.md)。下面是手动流程，主要供特殊项目审阅。

[新项目、旧项目迁移与恢复](adoption.zh-CN.md) · [Adoption and recovery (中文)](adoption.zh-CN.md)

先新建 Git 分支或干净副本，优先选不依赖安装脚本的纯 JS 项目。保留原 `package-lock.json`。在目标项目根目录运行（`$node` 和 `$n27` 仍指向上面准备好的工具）：

1. `& $node $n27 import` 生成 `pnpm-lock.yaml`；如果已有该文件，不会覆盖。
2. 检查清单的 `packageManager`。如果指定 npm，先查看项目的 CI 和团队约定，再在测试分支显式改为 `pnpm@10.34.10`。N27 不会替你改该字段。
3. `& $node $n27 install --frozen-lockfile`，确认原来项目的构建和测试能跑。若旧的 `node_modules` 提示会被替换，不要在原目录继续，换一个没有旧安装的干净副本。
4. 如果不适合迁移，回到原分支，用原锁文件按 npm 流程安装。

In short: use a clean branch or copy, run `import`, review the new lockfile and `packageManager`, then install frozen and run the original project's build and tests. Scripts are disabled in this alpha; keep the original npm workflow as a fallback.

## Put the store on the right volume

项目和共享仓库放在同一卷，才有机会硬链接。例如 D 盘项目可设置 `$env:N27_STORE_DIR = 'D:\N27Store'`，然后从项目根目录用 `& $node $n27 store path` 核实实际路径。多个盘都放项目时，通常留空让 pnpm 自动选卷，比强制跨盘更适合。

如果 Windows 批处理调用报 junction 权限错误，先用上面的 `node …\bin\n27.mjs` 直接入口；本页示例已用直接入口验证。不要为试用修改系统安全设置。

## See who uses a dependency · 查依赖被谁使用

`n27 refs --package is-number ./project-a ./project-b` lists direct and transitive uses in the selected installed projects. Use `--json` for scripts. The report is not a disk-wide inventory and cannot tell you which store entries are safe to delete.

`n27 refs --package is-number ./project-a ./project-b` 查看这两个指定项目里的直接和传递依赖关系。它不扫描全盘、不删除内容，也不是待清理清单。详见 [安装布局、共享仓库与清理](shared-store.zh-CN.md)。
