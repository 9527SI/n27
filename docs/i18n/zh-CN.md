<p align="center"><img src="../assets/n27-wordmark.svg" alt="N27" width="220"></p>
<h1 align="center">你的硬盘上，有几份 TypeScript？</h1>
<p align="center">先查清 node_modules 里哪些文件重复，再让多个项目共用相同文件。各项目照常使用自己的依赖版本。</p>
<p align="center"><a href="https://github.com/9527SI/n27/actions/workflows/ci.yml"><img alt="Windows、macOS 和 Linux 测试" src="https://github.com/9527SI/n27/actions/workflows/ci.yml/badge.svg?branch=main"></a> <img src="../assets/badge-version.svg" alt="0.3.0"> <img src="../assets/badge-node.svg" alt="Node.js 22+"> <a href="../../LICENSE"><img src="../assets/badge-license.svg" alt="MIT"></a></p>

[English](../../README.md) · **简体中文** · [繁體中文](zh-TW.md) · [日本語](ja.md) · [Deutsch](de.md) · [Español](es.md) · [Français](fr.md) · [Русский](ru.md)

[**交互演示**](https://9527si.github.io/n27/zh-CN/) · [浏览示例报告](https://9527si.github.io/n27/zh-CN/hardlink.html) · [npm 安装](https://www.npmjs.com/package/@9527si/n27/v/0.3.0) · [下载 0.3.0](https://github.com/9527SI/n27/releases/tag/v0.3.0) · [AI 助手](#让-ai-创建项目时就复用依赖) · [离线体验](#没有现成项目也能试) · [复现实测](../zh-CN/performance.md) · [GitHub Marketplace](https://github.com/marketplace/actions/n27-dependency-disk-audit)

在[三个用 npm 安装了 TypeScript 的项目](../zh-CN/performance.md#已有-npm-项目的净节省)中，共享相同文件后，算上恢复数据，NTFS 分配量仍**净减少 40.77 MiB**。你可以先[只读扫描](#查找重复依赖无需安装)，或[预览已有项目能共享哪些文件](#优化已有项目)。新项目通过内置的 pnpm 在同一磁盘卷上复用文件，各自保留独立的 `node_modules`。

**先试一次，无需全局安装。** 准备好 Node.js 22 或更高版本和 npm，在项目之外新建一个空目录，进入后运行下面的命令。npm 会按需下载指定版本的 CLI 并保留缓存。

~~~sh
npm exec --ignore-scripts -- @9527si/n27@0.3.0 demo
~~~

每个临时应用都应该返回 **42**。如果临时目录所在的卷支持硬链接，比较 **By file ID**（按文件 ID 去重）这一行的两列数字。结束后，N27 会清理演示应用和临时仓库。[查看示例输出](../quick-start.md) · [对比真实的 TypeScript 项目](#三个项目同一份锁文件)

**准备在项目或 AI 助手中长期使用？** 确认 `n27` 命令名未被占用后，在可信目录从 [npm](https://www.npmjs.com/package/@9527si/n27/v/0.3.0) 安装。[其他安装方式](#安装与演示)

~~~sh
npm install -g --ignore-scripts @9527si/n27@0.3.0
~~~

## 让 AI 创建项目时就复用依赖

> 新建一个 TypeScript 小应用，用 N27 安装依赖。跑一下测试，再告诉我哪些文件已经共享。

助手选用 [N27 技能](../zh-CN/agents.md)后，会在没有指定包管理器的新项目中优先复用依赖，保留旧项目的锁文件和工具选择。[选择 Codex 或 Claude Code](https://9527si.github.io/n27/zh-CN/#agents)，复制安装命令和离线试用提示词，先用临时应用验证。

让助手[只比较两个项目](https://9527si.github.io/n27/zh-CN/#agent-projects)，看各自独有的文件占了多少空间。这个检查不会扫描 pnpm 仓库。也可以[单独测量仓库的额外占用](../zh-CN/agents.md#算上-pnpm-仓库额外占多少空间)，共享文件只算一次。

先用完整版 CLI 预览 Codex 安装计划。使用 Claude Code 时，给下面两条命令都加上 `--agent claude`。

~~~sh
n27 skill install
~~~

确认目标目录无误后，安装一次并打开新的助手会话。

~~~sh
n27 skill install --apply
~~~

[离线演示](../zh-CN/agents.md#先用临时项目验证技能)会让两个应用运行同一个依赖。先确认 `runtimeResult: 42`，再比较按文件 ID 统计的字节数。从 alpha.15 起，更新后可以用 `n27 skill status` [检查安装状态](../zh-CN/agents.md#检查安装状态)。如果有可用更新，执行 `n27 skill update` [预览变更](../zh-CN/agents.md#更新技能指令)。

想先了解现有项目占用多少空间？运行 `n27 scan ./projects --measure` [查找项目并统计依赖大小](../audit.md#find-projects-under-a-folder)，默认隐藏路径。将 `--measure` 换成 `--duplicates` 可以读取内容比对重复文件。如果想跳过已有的 `./projects/archive` 目录，给命令加上 [`--exclude archive`](../audit.md#exclude-project-folders)。两种扫描都不会删除文件。

想先限制读取量？在[项目重复排名示例](https://9527si.github.io/n27/zh-CN/#duplicates)中勾选**哈希读取上限 64 MiB**，或给内容比对命令加上 [`--max-read-bytes 67108864`](../audit.md#limit-content-reads)。每次运行时，项目和仓库共用这份额度。下一次读取会超限时，命令会停止，不输出报告。

## 查找重复依赖，无需安装

**只查占用，下载一个文件就够了。** [下载 N27 Inspect](https://github.com/9527SI/n27/releases/download/v0.3.0/n27-inspect-0.3.0.mjs)（127.9 KiB），先[核对 SHA-256](../releases.md#verify-a-download)。只需 Node.js 22 或以上版本，就可以离线检查已有项目，无需全局安装。

~~~sh
node n27-inspect-0.3.0.mjs scan ../projects --measure --package typescript
node n27-inspect-0.3.0.mjs scan ../projects --duplicates --top-packages 5 --top-copies 5
node n27-inspect-0.3.0.mjs audit --top-packages 5 --redact ../web ../api
~~~

第一条检查目录里有多少项目在用 TypeScript，第二条一次列出[哪些依赖和项目的重复量最大](../audit.md#rank-packages-across-a-folder)。默认隐藏包名，本机查看时可给第二条加上 `--package-names`。写脚本时还能[直接导入这个文件](../inspect.md#use-the-single-file-as-a-library)，只取汇总数据。

**文件大小和占用空间为什么不同？** 在[命令生成器](https://9527si.github.io/n27/zh-CN/#discover)勾选**项目文件分配量**，或给以上命令加上 `--allocation`。[查看三个路径、两个文件 ID 和一份独立副本的实测](../zh-CN/performance.md#项目文件分配量)。

**排除共享文件后，每个项目还占多少？** 运行 `n27 scan ./projects --measure --allocation`，逐个查看所有链接都在该项目内的文件长度和分配量。[三个 TypeScript 项目的实测](../zh-CN/performance.md#单个项目内的文件分配量)中，硬链接组这部分每个项目只占 **36 KiB**。共享文件仍计入整体占用。

**把 pnpm 仓库算进去，还要多占多少空间？** 从 N27 0.2.0 起，可以[一起测量项目和仓库](../zh-CN/performance.md#合计项目和仓库的分配量)。将路径换成自己的 pnpm 10 仓库和已安装依赖的项目。这条命令只读文件元数据，跳过内容哈希，硬链接指向的同一份文件只算一次。

~~~sh
n27 audit --links-only --allocation --include-store ../store --redact ../web ../api
~~~

加上 `--json` 后，`store.allocation.combinedBytes` 表示文件分配量合计。实际可用空间还受快照、其他硬链接和文件系统开销影响。

也可以从源码运行。将下面的两条路径换成已有 `node_modules` 的项目，扫描时请暂停安装任务。

~~~sh
git clone https://github.com/9527SI/n27.git
cd n27
node bin/n27.mjs audit --top 5 ../web ../api
node bin/n27.mjs audit --links-only --largest-packages 5 ../web ../api
node bin/n27.mjs audit --top-packages 5 ../web ../api
node bin/n27.mjs audit --links-only --project-sharing --package typescript ../web ../api
~~~

**没有重复，为什么依赖还是很大？** 一份编译器就可能占去几十 MiB。用 [`--links-only --largest-packages 5`](../audit.md#find-the-largest-packages) 按文件 ID 去重后给包排序，无需读取文件内容。想找相同内容的多份副本，用 [`--top-packages 5`](../audit.md#rank-packages)。加上 `--redact` 可隐藏包名。从 alpha.11 起，使用 [`--progress`](../audit.md#follow-a-long-scan) 可查看扫描进度和哈希读取量，不影响 JSON 或 HTML 输出。

- **一个项目的重复量为零，还能省空间吗？** 从 alpha.11 起，可[核对仓库中的相同内容](../zh-CN/performance.md#仓库里还有相同内容吗)。实测一个 TypeScript 项目，有 132 个文件与仓库内容相同，却没有共用文件 ID。[试算副本上限](https://9527si.github.io/n27/zh-CN/#matches)。
- **仓库太大，想只查一个包？** 从 alpha.13 起用 `n27 audit --lookup-store ../store --package typescript --redact ./web` [定向查找匹配文件](../zh-CN/performance.md#定向查询仓库)，无需遍历整个仓库。
- **哪些项目在共用 TypeScript？** 从 alpha.15 起，用 `n27 scan ./projects --measure --package typescript` [在指定目录里查找](../audit.md#find-one-package-across-projects)，无需读取依赖文件内容。已知项目路径时，可用 [`audit --project-sharing`](../audit.md#compare-sharing-across-projects) 查看共享字节数，或[和仓库一起比对](../zh-CN/performance.md#哪些项目有独立副本)。
- [`--package`](../audit.md#measure-one-package) 可只看指定包。例如 TypeScript 在三个项目里有三个实际目录，文件可能已通过硬链接复用。目录数和磁盘中的独立文件数需要分开看。
- `Identical content` 表示同一卷上，文件内容相同、文件 ID 不同的额外副本大小。`--top 5` 会列出重复字节最多的五组文件，每组给出一个路径示例。
- 可以生成[离线 HTML 报告](../audit.md#offline-html-report)。图表区分已复用和重复副本，能切换到精确字节。报告不包含路径、包名、脚本或外部资源。
- 只想快速查看硬链接时，把 `--top 5` 换成 `--links-only`，即可跳过文件内容读取。分享文本或 JSON 前加 `--redact` 可以隐藏项目路径和文件名。

在 PowerShell 中输出中文报告。以下命令会保留同名旧文件，已有报告时请换一个文件名。

~~~powershell
$env:N27_LANG = 'zh-CN'
node .\bin\n27.mjs audit --html --top 10 ..\web ..\api |
  Out-File -FilePath .\n27-audit.html -Encoding utf8 -NoClobber
~~~

从 alpha.17 起，也可以[给整个项目目录生成一份离线报告](../audit.md#save-a-folder-report)。下面只读取文件元数据，最多列出十个项目。换用 `--duplicates --top-copies 10` 可以比对内容，按独立重复副本排序。

~~~powershell
$env:N27_LANG = 'zh-CN'
n27 scan ..\projects --measure --top 10 --html |
  Out-File -FilePath .\n27-folder.html -Encoding utf8 -NoClobber
~~~

先看“扫描范围”。如果报告提示扫描不完整，命令会返回退出码 2。加 `--summary` 替代 `--top 10` 可省略项目明细。报告隐藏路径和包名，分享前仍要检查大小、数量和锁文件类型。

扫描只读，不会修改、移动或清理文件。重复内容也可能需要独立写入，不能据此删除。[审计字段与示例](../audit.md)

## 优化已有项目

用 `n27 optimize ./projects --preview` 预览可共享的文件和恢复数据占用，或用 `n27 demo --share` 在临时应用中体验共享和撤销。原地修改文件会影响所有指向它的硬链接。操作前请阅读[优化与恢复指南](../zh-CN/optimize.md)。

在个人 Windows 电脑的 NTFS 磁盘上，用 `n27 optimize ./projects --personal --consolidate --preview` 预览哪些已有硬链接可以整组迁入当前账户的共享仓库。链接不全的组会跳过。其他账户可能失去访问权限，共享前请先看[使用限制和撤销方法](../zh-CN/optimize.md)。

## 三个项目，同一份锁文件

我们在 Windows NTFS 上做了两组对照。每组有三个 TypeScript 项目，使用同一份锁文件，从同一仓库离线安装。只改变文件导入方式。

| 导入方式 | 文件路径总数 | 按路径统计 | 按文件 ID 去重 |
| --- | ---: | ---: | ---: |
| 复制 | 459 | 67.69 MiB | 67.69 MiB |
| 硬链接 | 459 | 67.69 MiB | **22.59 MiB** |

只看三个 `node_modules` 目录，按文件 ID 去重后，两组相差 **45.11 MiB**。把同一个 pnpm 仓库也算进去，按文件 ID 去重后的长度分别为 **90.28 MiB 和 22.61 MiB**。[NTFS 实际分配量](../zh-CN/performance.md#文件系统分配了多少空间)为**复制组 91.61 MiB，硬链接组 23.02 MiB**。硬链接组已有 144 个文件和仓库共用同一文件 ID，计入仓库后只多占了 40 KiB。

[切换两种统计范围](https://9527si.github.io/n27/zh-CN/#benchmark) · [查看硬链接报告](https://9527si.github.io/n27/zh-CN/hardlink.html#store-summary) · [在本机复现](../zh-CN/performance.md#文件系统分配了多少空间)。实际可释放的空间还受压缩、写时复制和统计范围外的硬链接影响。

**哪些副本已经在 pnpm 仓库里？** 从 alpha.17 起，可以用 [`n27 scan ./projects --duplicates --lookup-store ./store --top-store-copies 5`](../audit.md#find-project-copies-already-in-a-store) 在同一卷上核对。即使单个项目内部没有重复文件，也可能存有与仓库内容相同的独立副本。同一份文件可能同时计入项目重复量和仓库匹配量。查看[去重后的合计](../audit.md#count-overlapping-copies-once)就能知道两项重叠了多少。

**哪个项目有最多独立副本？** 从 alpha.15 起，`n27 scan ./projects --duplicates --top-copies 10` 可[按独立重复字节数排序](../audit.md#rank-independent-copies)。这项检查需要读取依赖内容，已经跨项目共享的文件不会算进单个项目的分数。

**第二个项目要多占多少空间？** 已安装 TypeScript 5.9.2 时，[第二个项目也装 5.9.2](../zh-CN/performance.md#新增第二个项目)，硬链接组新增 **32 KiB**，复制组新增 **22.85 MiB**。这是计入 pnpm 仓库的 NTFS 文件分配量。若[第二个项目用 5.9.3](../zh-CN/performance.md#两个-typescript-版本)，132 个文件中仍有 127 个可以共用，但硬链接组需要新增 **15.27 MiB**。[为自己的项目生成离线报告](../audit.md#save-a-folder-report)。

## 安装与演示

安装前可按系统和芯片架构查看 [Windows、macOS 和 Linux 上实测的 Node.js 版本](../quick-start.md#tested-platforms)。

### 直接安装 GitHub 正式版

> [!WARNING]
> **迁移前请保留原项目，在新副本上试用。** 请使用 alpha.10 或更新版本，Windows 上请使用完整长路径。部分早期版本在配置变化后可能缺少依赖或移除开发包。[查看迁移注意事项](../migration.md#preview-then-decide)。

下载 [Windows、macOS 和 Linux 通用安装包](https://github.com/9527SI/n27/releases/download/v0.3.0/n27-0.3.0.tgz) 和 [SHA256SUMS](https://github.com/9527SI/n27/releases/download/v0.3.0/SHA256SUMS)。[核对文件摘要](../releases.md#verify-a-download)并确认 `n27` 命令名未被占用后，在下载目录执行以下命令。安装包已包含 pnpm。

~~~sh
npm install -g --ignore-scripts ./n27-0.3.0.tgz
n27 --version
n27 demo
~~~

[Windows ZIP 下载](https://github.com/9527SI/n27/releases/download/v0.3.0/n27-windows-0.3.0.zip) · [局部安装](../releases.md) · [发布说明](https://github.com/9527SI/n27/releases/tag/v0.3.0)

**Windows 可直接解压使用。** 核对 ZIP 校验和，解压到空目录，进入解压目录运行 `node n27.mjs demo`。无需额外复制应用，也不会修改 PATH。[Windows 指南](../install-windows.zh-CN.md)

**需要在 Windows 保留多个版本？** 从 alpha.12 起，[可选安装器](../install-windows.zh-CN.md#升级时复用引擎)会核对当前安装的 pnpm 文件。本机测试中，第二份应用复用了 19.09 MiB 引擎文件。

### 没有现成项目也能试

从 alpha.10 起，在完整版中执行 [`n27 demo`](../quick-start.md) 即可离线体验。每组两个临时应用，安装同一个本地包，运行结果都必须是 `42`。看表格中「按文件 ID 去重」一行，就知道改用硬链接后少存了多少重复内容。演示使用独立仓库，结束后清理临时目录。

### 从源码运行

在 N27 源码目录运行以下命令。演示会临时创建两个项目，第一个联网安装，第二个离线复用。两个项目都实际加载依赖并输出 `true`。

~~~sh
npm ci --ignore-scripts
npm run demo
~~~

![Windows 上的两个临时项目，第二个项目离线安装时下载了零个包](../assets/n27-terminal-demo.svg)

日常使用时可以在目标项目里执行 `node "<N27 源码路径>/bin/n27.mjs"`。如果全局命令名空闲，也可在源码目录执行 `npm link --ignore-scripts`，之后就能用短命令 `n27`。

[PowerShell 分步演示](../quick-start.md) · [Windows 便携安装](../install-windows.zh-CN.md)

## 常用命令

使用 `n27 share ./web ./api` 单独选择两个 npm 项目。用 `n27 audit --links-only --allocation ./web ./api` 对比文件分配量。原地写入会影响所有硬链接。详见[共享条件和撤销流程](../zh-CN/share.md)。

**想集成到自己的工具里？** 从 alpha.19 起，完整版的模块导入名为 `@9527si/n27`，命令仍是 `n27`。[Node.js 接口](../api.md) 提供 `audit()`、`doctor()`、`backups()` 和 TypeScript 类型声明。自 alpha.16 起，[用 `scan()` 查找指定目录下的项目](../api.md#find-projects-from-nodejs)，也可以[从 Inspect 单文件直接导入四个函数](../inspect.md#use-the-single-file-as-a-library)，无需安装 pnpm。

可使用 `n27 help audit zh-CN` 或 `n27 install --help zh-CN` 查看单个命令的说明与示例。在项目外也可运行帮助命令。将 `N27_LANG` 设为 `zh-CN` 可以默认显示简体中文帮助。

在已有的依赖安装步骤之后加上 [N27 GitHub Action](../github-action.md)，就能在任务摘要中查看依赖大小、复用量和重复量。无需额外安装 N27 或授予仓库写权限。

~~~yaml
- name: 统计 node_modules 占用
  uses: 9527SI/n27-action@7cb1e8982299b61ccabf892bd045160a1c09f107
~~~

从 Action v1.1.0 起，可用 [`max-package-bytes`](../github-action.md#set-a-per-package-limit) 限制每个包的总大小，用 `max-package-duplicate-bytes` 限制单个包的重复量。多个项目、多个版本按安装目录中的同一个包名合计，摘要不显示包名。

先观察正常用量，再用 `max-duplicate-bytes` 设置上限。参数可能出现在 GitHub 日志里，请使用仓库内不含敏感信息的相对路径。

- 用 [`project-sharing`](../github-action.md#compare-projects) 查看各项目的共享量和独有量。同时启用 [`compare-store`](../github-action.md#find-the-checkout-with-a-separate-copy)，可以定位哪个项目单独存了一份。
- [检查部署目录是否多装了编译器](../github-action.md#keep-a-build-tool-out-of-a-deployment)，或用 [`expect-folder: present`](../github-action.md#check-each-project) 逐个核对必需的包目录。

| 需求 | 命令 |
| --- | --- |
| [检查每个包是否超过 32 MiB](../audit.md#limit-individual-packages)，跳过内容比对（alpha.17 起） | `n27 audit --links-only --max-package-bytes 33554432 --redact` |
| 比较指定目录下第一层已安装的项目 | `n27 audit --children ../projects --top 5` |
| 安装前检查目录、迁移条件和仓库所在卷 | `n27 doctor --redact ./web ./api` |
| [确认已安装的 pnpm 项目没有缺少必需的直接依赖](../migration.md#check-installed-dependencies)（alpha.12 起）。 | `n27 doctor --installed --redact ./web ./api` |
| 限制重复内容不超过 100 MiB | `n27 audit --max-duplicate-bytes 104857600 --redact` |
| 查出重复最多的文件 | `n27 audit --top 5 ./web ./api` |
| 导出隐藏路径的报告 | `n27 audit --redact --json ./web ./api` |
| 快速查硬链接 | `n27 audit --links-only ./web ./api` |
| [检查范围外是否还有硬链接](../audit.md#check-for-links-outside-a-scan)，只需指定一个项目 | `n27 audit --links-only --link-scope ./web` |
| [合计项目与 pnpm 仓库的大小](../audit.md#include-a-shared-store)，共享文件只算一次 | `n27 audit --links-only --include-store ./store ./web` |
| [检查同卷上与仓库内容相同的独立副本](../zh-CN/performance.md#仓库里还有相同内容吗)，同时查看进度（alpha.11 起）。 | `n27 audit --include-store ./store --compare-store --progress ./web` |
| [前五个大包各有多少字节和仓库内容相同，却使用独立文件？](../audit.md#store-matches-by-package)（alpha.12 起） | `n27 audit --include-store ./store --compare-store --largest-packages 5 ./web` |
| 限制[项目与仓库的合计大小](../audit.md#limit-projects-and-store-together)不超过 250 MiB | `n27 audit --links-only --include-store ./store --max-combined-bytes 262144000 ./web` |
| 比较一个已安装的包 | `n27 audit --package typescript ./web ./api` |
| 输出离线报告 | `n27 audit --html --top 5 ./web ./api` |
| 安装成功后[核对与 pnpm 仓库的共享量](../migration.md#verify-reuse-after-installing)（alpha.14+） | `n27 install --report-reuse` |
| 测量备份中保留的旧依赖 | `n27 backups --measure --redact` |
| 合计当前依赖与原备份，共享文件只算一次 | `n27 backups --compare --redact` |
| 添加并固定依赖 | `n27 add is-odd@3.0.1 -E` |
| 链接带有 `package.json` 的[本地包](../migration.md#local-package-links)，可离线重装 | `n27 add ./lib --offline` |
| 安装当前独立项目的依赖 | `n27 install` |
| 从已构建的项目[离线生成运行目录](../migration.md#prepare-an-offline-runtime)（完整版 alpha.11 起）。 | `n27 runtime ../runtime` |
| 检查全新部署副本，按已有的 pnpm 锁文件跳过开发依赖。 | `n27 doctor --prod` → `n27 install --prod` |
| 在全新部署副本中[跳过可选依赖](../migration.md#optional-dependencies)。上线前请测试应用。 | `n27 doctor --prod --no-optional` → `n27 install --prod --no-optional` |
| 使用[按文件 ID 计量的上限](../audit.md#limit-total-file-size)，部署副本里即使只多出一份编译器也能发现。 | `n27 audit --links-only --package typescript --max-unique-file-bytes 0 ./runtime` |
| 按现有锁文件离线安装 | `n27 install --offline --frozen-lockfile` |
| 查依赖在哪些项目被直接或间接使用 | `n27 refs --package is-number ./web ./api` |
| 查看[哪个顶层依赖引入了这个包](../shared-store.zh-CN.md#查引用) | `n27 refs --why is-number ./web` |
| 查出确认装有多个版本的包 | `n27 refs --multiple-versions --children ./projects` |
| 查看共享仓库路径 | `n27 store path` |
| 离线对比独立副本和硬链接，无需提供项目 | `n27 demo` |
| [生成首份 pnpm 锁文件](../migration.md#create-the-first-lockfile)，先不安装依赖 | `n27 lock` |
| 只导入 npm 锁文件供审阅 | `n27 import` |
| 查看中文帮助 | `n27 help zh-CN` |

## 编译器留在构建目录

**已经完成构建？** 从 alpha.11 起，如果依赖都来自包注册表、已有 pnpm 10 锁文件且本地仓库已缓存所需包，在可信的独立项目里用完整版执行以下命令。

~~~sh
n27 runtime ../runtime
n27 audit --links-only --package typescript --expect-folder absent ../runtime
~~~

**想在安装前检查？** 先运行 [`n27 runtime ../runtime --check --json`](../migration.md#check-a-runtime-before-installing) 只读检查输入，不创建目录。实际离线安装时才会核实依赖是否齐备。

**运行目录增加了多少依赖？** 从 alpha.15 起，可给第一条命令加上 [`--report-size`](../migration.md#compare-runtime-and-build-sizes)。安装后直接查看构建目录和运行目录共享多少字节、各自独有多少字节。合计时每个共享文件只算一次。

第一条命令在项目外新建目录，仅从源码目录复制 `package.json` 和 `pnpm-lock.yaml`，离线安装运行依赖。第二条检查运行目录是否还装着 TypeScript，包括间接依赖。请自行放入构建产物和必要资源，再启动应用测试。已有目录不会被覆盖。安装失败时保留现场，换一个新目录重试。[实测新增空间](../zh-CN/performance.md#已有构建项目再加一个运行目录) · [使用条件与恢复说明](../migration.md#prepare-an-offline-runtime)

**手里只有一份 `package.json`？** 从 alpha.10 起，在没有锁文件和 `node_modules` 的独立项目中执行 `n27 lock`，可以先解析所有版本。审阅锁文件后，按下方命令直接安装运行依赖。解析时可能写入元数据缓存。已有 npm 锁文件的项目请先[检查迁移条件](#试用已有-npm-项目)。

如果程序上线后只运行编译好的 JavaScript，部署副本可以跳过 TypeScript 等开发工具。新建独立的部署目录，放入构建产物、匹配的 `package.json` 和 `pnpm-lock.yaml`，以及项目需要的本地依赖。进入该目录，用 alpha.6 或更新的完整 CLI 运行以下命令。

~~~sh
n27 doctor --prod
n27 install --prod
~~~

安装会冻结锁文件，跳过开发依赖。如果共享仓库已包含所需内容，还能追加 `--offline`。遇到完整开发目录，命令会停止，不会原地裁剪。在[真实的 TypeScript 示例](https://github.com/9527SI/n27/blob/main/scripts/check-typescript.mjs)里，构建目录保留了 23,625,066 字节的编译器文件，部署副本中为 0，运行结果相同。共享仓库里的文件仍然保留。

可在上述预检和安装命令中同时添加 `--no-optional`，跳过可选依赖。遇到已启用可选依赖的目录，N27 会停止。部分包通过可选依赖分发平台专用的二进制文件。请先在全新副本上测试应用启动和关键功能，确认目标平台不需要这些文件。

重新安装或添加依赖时，N27 沿用已有安装记录的依赖类别。可用 `n27 doctor` 查看。需要切换类别时请使用独立副本。[生产安装说明](../migration.md#production-installs)

## 版本不同也能共用文件

A 直接依赖 `is-number@7`，B 直接依赖 `is-number@6`。如果 A 的另一个依赖也需要版本 6，A 和 B 就有机会共用版本 6 中相同的文件。A 的直接依赖仍是版本 7。

![每个项目保留自己的解析结果，只共享相同文件](../assets/n27-shared-versions.svg)

硬链接要求项目和共享仓库在同一卷。必要时可通过 `N27_STORE_DIR` 指定仓库的绝对路径。默认设置下，引擎也可能采用写时复制或普通复制。避免就地修改 `node_modules` 中的文件，硬链接可能让多个项目同时受到影响。

在**全新的项目副本**里，可以用 `n27 install --import-method hardlink` 复用只读依赖。如果构建工具会改写依赖，建议用 `--import-method clone-or-copy` 优先尝试写时复制，不支持时使用独立副本。`install` 和 `add` 都可以单次选择[安装方式](../migration.md#choose-how-dependencies-are-shared)，不会改动配置或批量转换已有文件。

## 试用已有 npm 项目

建议先指定独立的 `N27_STORE_DIR` 绝对路径。未指定时，`doctor` 会把仓库所在卷标为未知。从 alpha.10 起，安装、添加依赖、导入和生成锁文件也会[检查 pnpm 实际选择的仓库](../migration.md#changing-a-store-or-layout)，防止把依赖写进 `node_modules`、`.git` 或迁移备份。`n27 store path` 的输出含本机路径，请仅在本地查看。

先执行 `n27 doctor`。命令只读，不调用包管理器。`ready` 表示未发现已知的布局冲突，`review` 表示存在需要审阅的条件，`blocked` 表示应先解决阻塞问题。如果显式指定了 `N27_STORE_DIR`，还会检查它和项目是否同卷。未指定时显示未检查，不会猜测默认仓库的位置。

**安装完成后，怎么检查必需的包还在？** 从 alpha.12 起，`n27 doctor --installed --redact` 会按安装时记录的依赖类别核对直接入口和包清单。生产安装不要求开发包，可选包不计入。缺失入口、指向异常目录、包名不符或精确版本（如 `7.0.0`）不符会返回退出码 1。使用版本覆盖规则时，请核对差异是否符合预期。默认只预检的 `doctor` 仍可用于没有安装依赖的新项目。

`link:` 只比对声明与链接文字，外部目标请另行确认。检查范围不含版本解析、间接依赖和程序运行结果。仅在本机去掉 `--redact`，可以查看前 12 个失败项的合法包名。

预检还会核对已有依赖记录的仓库和目录布局。出现 `store-mismatch` 时，先恢复该项目原来的仓库设置。遇到 `layout-mismatch` 或 `layout-unverified`，请保留原安装，在干净副本中验证。alpha.10 也会核对安装记录的 UTF-8 编码和布局版本。请勿手改 `.modules.yaml` 绕过检查。

请选择独立的仓库目录，避开所有项目的 `node_modules`、`.git` 和迁移备份。不要在备份目录里执行安装。

1. 选一个可信的独立项目，保留原项目，用干净副本测试。确保磁盘能暂时容纳新旧两份依赖。
2. 运行 `n27 install`。首次迁移默认选“否”。确认后会备份清单、npm 锁文件和已有依赖目录，导入锁文件并冻结安装。
3. 检查生成的锁文件和 `package.json`，运行原项目的构建与测试。保管好备份，不要上传到 GitHub。

**为什么迁移后占用反而增加了？** 为了能恢复原项目，N27 会保留原来的 npm 安装。运行 [`n27 backups --measure --redact`](../migration.md#inspect-migration-backups) 可以校验保存的清单和锁文件，单独统计旧依赖的大小。旧备份缺少校验记录时会显示 `unverified`。

从 alpha.10 起，可用 [`n27 backups --compare --redact`](../migration.md#how-much-space-do-both-installations-use) 分别查看当前依赖独有、两边共享和备份独有的字节数。两项检查都只读。扫描范围外可能还有硬链接，不能据此判断删除备份能腾出多少空间。

非交互式迁移需要显式使用 `--migrate`。当前版本禁用生命周期脚本和 pnpmfile 钩子。依赖原生构建、工作区或自定义布局的项目，应单独验证适用性。

**只扫一个项目，复用量显示为零？** [看看实测对照，也欢迎分享你的结果](https://github.com/9527SI/n27/discussions/1)。说说文件系统和大致用量就够了，请勿公开私有包名、路径、配置和原始日志。

[迁移与恢复](../adoption.zh-CN.md) · [共享仓库与引用](../shared-store.zh-CN.md) · [报告问题](https://github.com/9527SI/n27/issues/new/choose) · [参与贡献](../../CONTRIBUTING.md) · [更新记录](../../CHANGELOG.md) · [MIT](../../LICENSE)
