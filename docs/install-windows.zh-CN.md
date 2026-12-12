# 在 Windows 使用 N27

从 alpha.4 开始，Windows ZIP 解压后可直接用 Node.js 运行。启动器使用普通 `.mjs` 文件，不再需要单独的 `.exe`。默认不复制应用，任何模式都不会写入 PATH。请使用 Node.js 22 或更新版本。

## 推荐直接解压使用

1. 从 [GitHub Releases](https://github.com/9527SI/n27/releases) 下载同一版本的 `n27-windows-*.zip` 和 `SHA256SUMS`，按[校验说明](releases.md#verify-a-download)核对 ZIP 的 SHA-256。
2. 将整个包解压到一个新的空目录，保留 `app` 子目录。用 PowerShell 在解压目录中执行以下命令。

~~~powershell
node --version
$N27 = (Resolve-Path -LiteralPath '.\n27.mjs').Path
node $N27 --version
~~~

3. 保持这个终端打开，切换到需要检查的项目，执行 `node $N27 doctor --redact`。项目已安装依赖时，还可以执行 `node $N27 audit --top 5`。仅在已备份的可信独立项目里执行 `node $N27 install`。

`$N27` 仅保留在当前 PowerShell 会话中。下次可以直接使用完整路径，例如 `node "D:\Tools\N27\n27.mjs" --version`。需要全局 `n27` 命令时，可以选择[通用 npm 安装包](../README.md#installation)。

## 可选的独立安装目录

如果要把下载目录与日常运行目录分开，可以选择复制一份到单独的目标目录。建议先确认该路径空闲。请保留原有版本与备份。

~~~powershell
$target = Join-Path $env:LOCALAPPDATA 'N27-Portable'
node .\setup.mjs --dir $target --no-path
if ($LASTEXITCODE -ne 0) { throw "Portable installation failed" }
$N27 = Join-Path $target 'bin\n27.mjs'
node $N27 --version
~~~

省略 `--dir` 时使用当前用户的 `LocalAppData\N27`。为兼容旧命令保留 `--no-path`。安装器会比较上次安装与新包的文件名、目录和内容，完全一致时复用。内容有变化时另建版本目录，保留旧文件。安装器会拒绝目录联接、被改动的入口文件、旧版启动器及并发操作。若发现 `.n27-setup.lock`，先确认没有安装任务正在运行，并检查已有文件。

从 alpha.3 升级时，请直接解压到新位置或选择空的 `--dir`，确认 `node $N27 --version` 返回新版本。已有的 `n27.exe` 仍会启动旧版本。不要在旧版中切换已有项目的仓库。

### 升级时复用引擎

从 alpha.12 起，可选安装器会把 N27 程序和 pnpm 引擎分开放置。解压并校验新版本后，再次运行上面的安装命令，指定同一个目标目录。安装器只检查当前入口指向的版本和它使用的引擎。

- **全部一致**时，保留原入口和版本目录。若只有 N27 程序变化，会创建新的程序目录，继续使用逐文件核对通过的 pnpm。
- **引擎有差异**时，即使版本号相同，也会创建独立的引擎目录。安装器不会修补或删除旧版本。
- **首次从早期版本升级**时，旧版内置的引擎会保留在原处。新布局从这次安装开始复用。要试用早期安装器，请另选空目录。
- 每个引擎目录中的 `node_modules` 可能供多份程序使用。不要拆分、直接编辑或清理该目录。请使用安装目标下的 `bin\n27.mjs` 启动当前版本。

Windows 测试中，第二份程序复用了 20,020,974 字节的 pnpm 文件。此计数按普通文件长度计算，不包含 ZIP、解压目录或文件系统开销。直接在解压目录中运行仍是只使用一个版本时最简单的选择。

## 迁移和故障排查

- 先运行 `doctor` 并检查[迁移说明](adoption.zh-CN.md)。自动迁移需要明确同意。保留 npm 锁文件和备份。依赖安装脚本与 pnpmfile 钩子默认禁用。
- 如果 pnpm 请求重建整个依赖目录，N27 会中止操作。保留现有文件，在干净副本中测试新仓库或新布局。
- 如果遇到 `EPERM`，检查当前用户对项目和仓库的写权限，并确认所在文件系统支持目录联接。不要关闭系统防护。先用只读扫描检查项目，必要时联系系统管理员。

## 在源码目录构建

只需在 Windows 上准备 Node.js 和 npm。构建输出目录必须尚不存在。

~~~powershell
npm ci --ignore-scripts
if ($LASTEXITCODE -ne 0) { throw "Engine setup failed" }
npm run build:windows
if ($LASTEXITCODE -ne 0) { throw "Windows build failed" }
$version = node -p "require('./package.json').version"
node ".\dist\n27-windows-$version\n27.mjs" --version
~~~

`npm run test:windows -- --archive` 在临时目录测试打包、解压、直接启动、可选安装、重复安装和切换仓库保护。

## Windows quick start

With Node.js 22 or newer, verify the ZIP and extract it into a fresh folder. Run `node .\n27.mjs --version` there. Keep the entire folder together. From your project, run `node "D:\Tools\N27\n27.mjs" doctor --redact` with your actual path. This portable mode needs no setup, npm, global pnpm or PATH changes.

For a separate installation, run `node .\setup.mjs --dir "D:\Tools\N27-Portable" --no-path` and use `node "D:\Tools\N27-Portable\bin\n27.mjs" --version`. Setup reuses an identical installation and preserves old versions. Starting with alpha.4, use the Node.js entry point. If you have the old alpha.3 executable, install in a different folder and verify the new version before using it.

### Engine reuse

From alpha.12, run optional setup again with the same destination to keep the active pnpm engine when every file matches. Node resolves it from a physical parent directory shared by the applications in that group. An identical app needs no new directory. A changed app gets an independent folder. A changed engine gets a new group even if its version string is identical.

Keep the entire installation together. Leave the managed `node_modules` intact because several applications may use it. The first upgrade from an older, self-contained version preserves that installation and creates the new layout. Use a separate empty destination for older installers. The [Windows checks](performance.md#windows-setup) explain how to measure the difference.

[Releases](releases.md) · [N27](../README.md)
