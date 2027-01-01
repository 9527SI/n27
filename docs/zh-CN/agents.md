# 让 AI 编程助手复用 Node.js 依赖

[English](../agents.md) · [查看技能指令](../../skills/n27/SKILL.md) · [手动使用 N27](../i18n/zh-CN.md)

**让助手创建下一个项目时，先用好已有的依赖。** 两个项目可以使用不同的 TypeScript 版本，也可以与同卷仓库共用内容相同的文件。每个项目都有自己的 `node_modules` 和锁文件。无需为 N27 运行后台服务。

## 一次安装

已经装过技能？在原位置升级 CLI 后，先[检查技能是否需要更新](#更新技能指令)。新项目可以在本地使用 N27，线上保持原有 npm 或 pnpm 流程。优化现有项目时请先核对[预览计划和恢复开销](optimize.md)。

使用 Node.js 22 或以上版本和[完整版 CLI](../releases.md)。如果本机还没有同名的 `n27` 命令，可以在可信目录中安装这个指定版本的 [npm 包](https://www.npmjs.com/package/@9527si/n27/v/0.3.0)。

~~~sh
npm install -g --ignore-scripts @9527si/n27@0.3.0
n27 --version
~~~

这条安装命令对应的版本是 `0.3.0`。技能启动脚本会指向安装时的 CLI，请保留原位置，避免使用 `npx` 临时缓存。单文件 Inspect 可以扫描，不能安装技能。如果使用已检查过的源码，在 N27 项目中执行 `npm ci --ignore-scripts`，然后在该目录用 `node bin/n27.mjs` 代替 `n27`。

在[交互式安装指南](https://9527si.github.io/n27/zh-CN/#agents)中选择助手，逐条复制。命令粘贴到终端，提示词粘贴到助手会话。第一条命令预览，第二条命令才写入当前用户的主目录，无需管理员权限。

**[Codex](https://developers.openai.com/codex/skills/) · `~/.agents/skills/n27`**

~~~sh
n27 skill install
~~~

核对 Codex 的目标目录后，再执行安装。

~~~sh
n27 skill install --apply
~~~

**[Claude Code](https://code.claude.com/docs/en/skills) · `~/.claude/skills/n27`**

~~~sh
n27 skill install --agent claude
~~~

核对 Claude Code 的目标目录后，再执行安装。

~~~sh
n27 skill install --agent claude --apply
~~~

打开新会话，在 Codex 里用 `$n27`，在 Claude Code 里用 `/n27`。助手也可以根据描述自动选择技能，实际触发取决于助手和设置。N27 不会拦截系统命令、改写 PATH 或自动迁移旧项目。

## 检查安装状态

从 alpha.15 起，移动 CLI 或更新 N27 后，可以用希望保留的那份完整版 CLI 核对技能。它逐项比对技能说明、助手元数据和启动脚本。整个检查不会运行已安装的启动脚本，不写文件，也不输出本机路径。

~~~sh
n27 skill status
n27 skill status --agent claude --json
~~~

| 状态 | 退出码 | 下一步 |
| --- | --- | --- |
| `ready` | 0 | 文件与当前 CLI 匹配。打开新会话，确认助手能找到技能。 |
| `missing` | 2 | 对同一助手运行 `skill install` 预览。 |
| `different` | 2 | 查看 `issues`，若 `updateAvailable` 为真，可[预览更新](#更新技能指令)。请保留个人修改。 |
| `blocked` | 2 | 检查权限、目录链接和 N27 安装情况。暂时不要运行未经验证的启动脚本。 |

JSON 包含 `agent` 和 `status`。差异可能出在启动脚本（`launcher`，常见于移动 CLI 后）、技能说明（`instructions`）、元数据（`metadata`）或缺失及多余的条目（`layout`）。链接或读取权限问题可能导致检查无法完成。参数错误返回 1。此检查仅验证本机文件是否匹配，助手是否加载了技能、项目是否真正复用依赖还需分别验证。

## 先用临时项目验证技能

看到 `ready` 后，打开新会话，复制对应助手的那一句。在[交互式安装指南](https://9527si.github.io/n27/zh-CN/#agents)里选择助手后，复制的提示词会带上对应的前缀。

> $n27 用这个技能的启动脚本只运行离线演示 `demo --json`，跳过我的项目。报告 `runtimeResult` 和 `uniqueFileDifferenceBytes`，保留原始的 `null` 值。

> /n27 用这个技能的启动脚本只运行离线演示 `demo --json`，跳过我的项目。报告 `runtimeResult` 和 `uniqueFileDifferenceBytes`，保留原始的 `null` 值。

确认助手调用了已安装的 `scripts/n27.mjs`。如果助手没有找到技能，可以在 PowerShell、macOS 或 Linux 终端运行对应的启动脚本，单独检查本机 CLI 能否运行。

**Codex**

~~~sh
node "$HOME/.agents/skills/n27/scripts/n27.mjs" demo --json
~~~

**Claude Code**

~~~sh
node "$HOME/.claude/skills/n27/scripts/n27.mjs" demo --json
~~~

[离线演示](../quick-start.md)使用临时应用和独立仓库。确认结果里有 `offline: true` 和 `runtimeResult: 42`。差值为 `null` 表示临时目录所在卷无法完成硬链接对比，应保留为未知。

在 Windows NTFS 上用 [N27 0.1.0](../releases.md) 实测，两个启动脚本都返回了 `42`。只统计演示依赖，两个应用各装一份时共计 131,314 字节，使用硬链接时共计 65,657 字节。两组的差值 `uniqueFileDifferenceBytes` 是 **65,657 字节**。每组按文件 ID 去重，磁盘实际分配量和仓库开销需要另行统计。

## 可以直接这样问

> 在新目录里创建一个 TypeScript 小应用，使用 N27 复用依赖。跑一次测试，告诉我你是怎么确认复用生效的。

新建独立项目且没有指定包管理器时，助手可以先运行 `n27 doctor`，确认清单后安装，再用 `n27 doctor --installed --redact` 检查必需的直接依赖。只读依赖可在同一个卷上使用硬链接。如果构建过程会修改包文件，选择 `clone-or-copy`。安装时禁用生命周期脚本。[了解安装方式](../migration.md#choose-how-dependencies-are-shared)

> 检查 ./work 下的 Node 项目，哪些项目的依赖体积最大，哪些文件已经共享？请隐藏名称，不改动任何文件。

以下命令分别用于查找项目、统计依赖大小、读取文件内容比较重复副本。按需要选择。

~~~sh
n27 scan ./work --json
n27 scan ./work --measure --progress --json
n27 scan ./work --duplicates --progress --json
~~~

### 复制只读检查提示词

在[助手指南](https://9527si.github.io/n27/zh-CN/#agents)里选择 Codex 或 Claude Code，展开**只读检查指定目录**。如果要排除已有的归档目录，勾选**跳过 archive/**。把提示词复制到助手中，发送前先核对路径。下面假定当前目录下已有 `projects` 和 `projects/archive`。只使用你愿意提供给助手的相对路径。

**默认按文件 ID 统计**，并按大小列出最多五个包。勾选跳过归档目录后，提示词对应的命令如下。

~~~sh
n27 scan ./projects --summary --json --measure --largest-packages 5 --exclude archive
~~~

**需要查找重复副本时**，勾选**比对文件内容**，改按重复字节数排名。所有项目共用 64 MiB 哈希读取上限。下一次读取会超限时，N27 返回退出码 1，不生成报告。此时应停止，重试会重新计算额度。

~~~sh
n27 scan ./projects --summary --json --duplicates --top-packages 5 --max-read-bytes 67108864 --exclude archive
~~~

两条命令选一条即可，都会隐藏名称和路径。每次都要保留[所有排除项](../audit.md#exclude-project-folders)，例如 `--exclude archive --exclude team/drafts`。无法核实要跳过的目录时，扫描会停止。

- 查看排名前先检查 `partial` 和 `skipped`，再对比发现的项目数 `summary.discovered` 与已安装依赖的项目数 `installed`。
- 有测量结果时，`totals.sharedAcrossProjects.bytes` 只把跨项目共享的文件算一次。只有比对文件内容才会测量 `totals.sameVolumeDuplicateBytes`，值为 `null` 表示未知。仅凭重复文件的长度无法推算实际可释放的空间。

想复现启动脚本的检查，可以在已核对并装好依赖的 N27 源码目录运行 `npm run smoke`。[测试](https://github.com/9527SI/n27/blob/main/scripts/smoke.mjs)使用临时主目录和本地测试源。Codex 启动脚本安装第一个应用，Claude Code 启动脚本按同一锁文件离线复用依赖。两个脚本都要在禁写环境中跳过归档应用，扫描结果须与单独指定三个已安装应用的审计一致。哈希读取上限为零时，两个脚本都应停止且不输出报告。助手能否自动发现技能还需在对应客户端确认。

**给内容比对设上限。** 从 alpha.19 起，可以说“只比对 ./work 下各项目里的 TypeScript，最多读取 64 MiB 文件内容，额度不够就停。”助手可运行一次 [`n27 scan ./work --duplicates --package typescript --max-read-bytes 67108864 --json`](../audit.md#limit-content-reads)。所有项目和指定仓库共用这次上限。额度不足时退出码为 1，不生成报告，助手不应自动重试。每次新命令都会重新计数。

总数只覆盖选中的依赖目录。默认用编号代替路径，编号只对当次结果有效。需要在本机识别项目时加 `--paths`，避免把输出发到公开渠道。只在明确需要整盘检查时使用盘根和 `--volume`，例如 Windows 上的 `n27 scan D:\ --volume --progress`。遇到可跳过的访问限制或项目发现上限时，会报告部分结果并返回退出码 2。[了解跳过规则和扫描上限](../audit.md#find-projects-under-a-folder)

从 alpha.15 起，依赖目录内遇到挂载到其他设备的目录、重复目录编号，或因权限和占用无法打开的条目时，扫描会保留已验证的结果，并标记受影响的项目。退出码 2 表示这批结果不完整。某个文件的长度可能已知，但无法读取它的内容。此时不能根据重复量为零就判断没有副本。请检查 `skipped` 和 `partial`，改用范围更小、可以正常访问的目录。

从 alpha.14 起，可以让助手给 `n27 install` 或 `n27 add` 加上 [`--report-reuse`](../migration.md#verify-reuse-after-installing)。安装成功后，它会核对本次使用的 pnpm 仓库，列出已硬链接、内容相同但文件编号不同、未核实匹配的字节数。需要读取依赖内容，赶时间时可以省略。从 alpha.15 起，复用报告和 `runtime --report-size` 都会核对依赖目录所在的卷。如果内部出现跨卷挂载或重复的目录编号，将停止报告。检查失败会给出提示，已经成功的安装会保留。

## 哪些文件的所有链接都在单个项目内？

使用 N27 0.3.0 或更新版本。[检查启动器](#检查安装状态)后，为 Codex 或 Claude Code [复制双项目对比提示词](https://9527si.github.io/n27/zh-CN/#agent-projects)。替换两条路径。报告按输入顺序标为 `project-1` 和 `project-2`。检查通过硬链接数量判断文件是否还有外部链接，无需扫描仓库。

> 用已安装的 N27 技能，仅对这两个项目执行 `n27 audit --links-only --allocation --project-sharing --link-scope --redact --json ./web ./api`。逐个对比 `sharing` 里的 `onlyHereLinks.withinScanBytes` 和 `withinProjectAllocatedBytes`，单列共享文件，注明缺失的数据。只读元数据，保留项目原样。

在已核对的 N27 源码目录运行 `npm run test:registry`，可用两个启动器复现以下示例。测试环境为 Windows x64、NTFS、Node.js 24.22.3 和 N27 0.3.0。web 项目里同一个文件有两个名字，长度只计一次，为 **16,385 字节**，磁盘分配量为 **20,480 字节**。另一个文件在项目外还有硬链接，两项都不计入。api 项目唯一的文件与 web 和仓库共享，因此两项都是 **0**。

缺失值和 null 表示未知。不能用这两个数字预测删除项目后能释放的空间。[查看 TypeScript 实测对比](performance.md#单个项目内的文件分配量)。

## 算上 pnpm 仓库，额外占多少空间？

在[技能页面](https://9527si.github.io/n27/zh-CN/#agents)选择 Codex 或 Claude Code，展开[仓库占用提示词](https://9527si.github.io/n27/zh-CN/#agent-store)。需要 N27 0.2.0 或更高版本。发送前请替换三处路径，暂停安装依赖。只指定你同意完整统计的 pnpm 10 仓库，其中可能包含其他项目使用的包。对应的只读命令如下。

~~~sh
n27 audit --links-only --allocation --include-store ./store --redact --json ./web ./api
~~~

查看 `store.allocation`。**合计占用**直接读 `combinedBytes`，共享的文件 ID 已经只算一次。**额外占用**用 `bytes` 减去 `sharedBytes`。这些字段是十进制字符串，写脚本时用 `BigInt` 相减。对象为 null 或缺少必要字段时，对应结果标为未知。零是有效值。额外计入的文件可能仍被其他项目使用。

在已核对的 N27 源码目录运行 `npm run test:registry`，可以复现两个启动器的检查。测试下载并校验指定版本的 npm 包，随后在临时目录中离线运行，审计时禁止写入。两个示例项目和仓库共享一个文件，web 项目有一个独立文件，仓库还有一份索引。

在 Windows x64、NTFS、Node.js 24.22.3 和 N27 0.2.0 下，用两个启动器的报告分别计算，结果一致。**项目占 32,768 字节，仓库另占 8,192 字节，合计 40,960 字节**。测试会根据各平台实际分配的文件块核对结果。

真实依赖的对比另见[三个 TypeScript 项目的实测](performance.md#文件系统分配了多少空间)。两组数据都不能用来预测删除文件能释放多少空间。

## 哪些空间值得整理

项目多时，先让助手给出汇总。从 alpha.16 起，运行 [`n27 scan ./work --measure --summary --json`](../audit.md#summarize-a-large-folder) 可保留总量，省去逐项目明细。查看 `summary.discovered`（项目总数）、`installed`（已安装数量）、`summary.review`（需复查数量）和 `partial`（结果是否不完整）。此时 `projects` 固定为空数组。如只需清点项目，去掉 `--measure` 即可。

还不知道要查哪个包时，可以先用 [`n27 scan ./work --measure --largest-packages 5 --summary --json`](../audit.md#rank-packages-across-a-folder) 查看按文件编号去重后的包大小。允许比对内容时，换成 `--duplicates --top-packages 5` 就能按独立重复量排名。默认隐藏包名。确实需要在本机查看时才加 `--package-names`，避免在公开反馈中暴露私有依赖。

从 alpha.14 起，可让助手先列出最值得核查的十个项目。运行 `n27 scan ./work --measure --top 10 --json`，按所有硬链接都在本项目内的文件总大小排序。汇总仍然包含全部测量结果。请同时查看 `partial` 和 `ranking.review`，排名靠前不代表可以删除。

从 alpha.15 起，想单独检查 TypeScript，可让助手运行 [`n27 scan ./work --measure --package typescript --json`](../audit.md#find-one-package-across-projects)。`matchedProjects` 表示匹配的项目数，`totals.matchedFolders` 统计实际目录数，`totals.sharedAcrossProjects.bytes` 统计跨项目共享的文件字节数。一个项目可能有多个版本。工作区依赖也可能只有链接。需要比对副本时，可将 `--measure` 换成 `--duplicates`，再按需添加 `--top-copies 10`。

如果允许读取依赖内容，想先了解哪些项目有独立重复副本，从 alpha.15 起可运行 [`n27 scan ./work --duplicates --top-copies 10 --json`](../audit.md#rank-independent-copies)。同卷同内容的文件保留一个编号作统计基准，已跨项目共享或存在外部硬链接的编号优先。只有其余编号里硬链接都在一个项目内的文件才计入该项目。`ranking.assignedBytes` 覆盖全部已测项目，加上 `ranking.unassignedBytes` 就是总重复字节数。这个排序只用于选择要检查的项目。

从 alpha.17 起，用户明确指定同一卷的 pnpm 10 仓库，并允许比对内容后，可以运行 [`n27 scan ./work --duplicates --lookup-store ./store --top-store-copies 5 --json`](../audit.md#find-project-copies-already-in-a-store)。请替换两个示例路径。结果按仅在单个项目中出现、与仓库内容相同但文件编号不同的字节数排序。多个项目共用的独立副本单列为 `ranking.unassignedBytes`。这些数据可能与项目间重复量重叠，请勿相加。从 alpha.18 起，可以读取 [`totals.copyBreakdown.totalBytes`](../audit.md#count-overlapping-copies-once) 获取扣除重叠后的合计。字段缺失或 `copyBreakdown` 为 `null` 时只分别报告两项。

还可以让助手对比每个项目的[外部硬链接](../audit.md#which-files-still-have-links-elsewhere)。例如，一个 4 KiB 的文件只出现在一个项目里，但仓库里仍有一条硬链接。此时 `onlyHereBytes` 为 4 KiB，`onlyHereLinks.alsoOutsideBytes` 也为 4 KiB，`withinScanBytes` 为零。未找到外部链接也不能证明文件可以安全删除。

- **部署包里有构建工具。** 从 alpha.19 起，在可信的独立 pnpm 项目中，先用 [`n27 runtime ../service --check --json`](../migration.md#check-a-runtime-before-installing) 只读检查。它不会创建目录，也无法确认离线包已齐备。只有在你要求安装生产依赖时，才用 `n27 runtime ../service --report-size --json` 新建目录并对比体积。安装成功但返回 `size: null` 时，只需重新测量。
- **多个项目有相同的独立副本。** 可在全新副本里[验证迁移](../migration.md#preview-then-decide)。先确保程序和测试都通过。已有 pnpm 项目也可以[只检查一个包](../audit.md#look-up-a-package-in-a-large-store)。
- **准备整理一个旧项目。** 先核对实际路径、本地改动、锁文件、离线依赖和可恢复的备份。检查结果正常也无法证明可以安全删除。扫描器和技能安装器都不会移除依赖、备份或仓库。

重复文件可能通过写时复制共享磁盘块，硬链接也可能指向扫描范围外的文件。不能把重复字节数当作清理后必然增加的可用空间。

从 alpha.17 起，可以直接说“只检查 ./work，按文件大小统计，不读取依赖内容，生成一份新的匿名 HTML 报告。告诉我哪些范围没扫全，保留所有项目。”[离线报告](../audit.md#save-a-folder-report)隐藏名称和路径，仍会显示数量、字节数和锁文件类型。

## 安装内容与隐私

安装器复制技能说明和 `agents/openai.yaml`，另外在本机生成 `scripts/n27.mjs`，直接调用当前 CLI，复用同一份 pnpm。启动脚本包含本机绝对路径，请勿公开。N27 在本机分析文件，编程助手可能把提示词和命令输出发送给其服务提供方。建议使用脱敏报告和可信项目。

## 更新技能指令

在原位置升级 CLI 后，检查你使用的助手。下文以 Codex 为例，Claude Code 用户请把每条命令中的 `codex` 换成 `claude`。

~~~sh
n27 --version
n27 skill status --agent codex --json
~~~

CLI `0.3.0` 能识别 `0.2.0`、`0.1.0`、npm `alpha.19` 和 GitHub `alpha.21` 的原版技能指令。如果只有指令内容不同，就会看到以下结果。多种状态都会返回退出码 **2**，请先查看 JSON 再决定是否更新。

~~~json
{"agent":"codex","status":"different","issues":["instructions"],"updateAvailable":true}
~~~

- 看到 `ready` 就无需更新。
- 只有 `updateAvailable` 为 `true` 时，才运行 `n27 skill update --agent codex` 预览。N27 会通过文件长度和 SHA-256 识别原版指令，并核对启动脚本、元数据和目录结构。
- 其他结果请按[状态表](#检查安装状态)处理。保留个人修改，暂时不要运行未经验证的启动脚本。

确认预览内容后，先结束正在使用该技能的会话。再分别执行更新和复查命令。

~~~sh
n27 skill update --agent codex --apply
n27 skill status --agent codex --json
~~~

N27 会先把原文件移到 `~/.agents/n27-previous-…/instructions.md`，然后新建 `SKILL.md`。Claude Code 的备份在 `~/.claude/n27-previous-…/instructions.md`。请保留备份。若中途中断，请先检查两处文件。看到 `ready` 后，打开新会话，[用临时项目验证启动脚本](#先用临时项目验证技能)。

相同内容重复安装不会写入文件。如果移动过 CLI、定制过技能或遇到冲突，请先核对文件，将原技能单独备份到助手扫描范围外的私有目录，再重新安装。不要通过链接写入。只想停用时，移走这个技能目录即可，无需改动项目或仓库。
