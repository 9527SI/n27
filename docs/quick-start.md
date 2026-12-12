# Quick start · 快速开始

[中文项目首页](../i18n/zh-CN.md)提供最快方式：在 N27 目录执行 `npm ci --ignore-scripts` 和 `npm run demo`。下面是同一流程的手动版，可以一步一步看，也方便把命令用到自己的测试项目。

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
