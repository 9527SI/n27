# 优化本地已有的依赖目录

[English](../optimize.md) · [手动选择 npm 项目](share.md) · [测量磁盘占用](../audit.md)

使用 Node.js 22 或更新版本，通过 [npm 安装](../releases.md#install-from-npm) 或下载并[校验 GitHub 0.2.0 完整版](../releases.md#verify-a-download)。独立的 Inspect 工具保持只读。

~~~sh
n27 demo --share
n27 optimize ./projects --preview
n27 optimize ./projects
~~~

选择一个可信的本地项目父目录。n27 会发现安装目录、核对包和文件、在内存中压缩预计的恢复数据，再展示预计差额。先关闭安装程序、监听工具和写入依赖的进程。确认范围、收益和恢复目录后，在终端输入 **YES** 执行，直接回车取消。`--preview`、`--json` 或重定向输入输出时默认只预览。

## 保护源代码和工作环境

- 项目内只改 node_modules，包括操作期间的临时标记。Git 工作区允许有未提交的源码修改，前提是 Git 忽略依赖目录且未跟踪其中的文件。n27 不改项目配置、清单、锁文件或生产安装流程。线上照常使用 npm 或 pnpm。
- **共享文件的原地改写、权限和时间戳会影响所有硬链接。** 仅在互相信任的项目之间共享确定不会被修改的依赖。重新安装可能产生独立副本。给依赖打补丁前请先撤销共享。
- 恢复文件默认保存在扫描目录下新建的 `.n27-recovery-编号` 目录。也可使用 `--backup ./private/recovery` 指定新目录，父目录须已存在且位于项目和仓库之外。恢复数据包含本地相对路径和第三方文件内容，请妥善保管。
- 只支持同卷的实体安装目录。npm 需要 v2 或 v3 锁文件和安装记录。Yarn Classic 核对顶层包、下载地址和安装记录。混用两种锁文件时会交叉核对。已有 pnpm 布局、识别到的工作区、补丁、安装钩子、已有链接和生成物会跳过。登记信息用于确认版本，实际文件还须通过 SHA-256 校验。
- Windows 通过系统 PowerShell 核对继承权限和备用数据流。Windows Arm64 上优先使用安装在 Program Files 标准位置的 PowerShell 7。Linux 和 macOS 使用系统 Python 3 检查扩展属性。保留 Git 的信任检查。仅对已经审查过的仓库使用 `--trust-repo team/app`，临时信任目录内这个精确的仓库路径，只用于本次只读 Git 检查，不修改全局设置。
- 沿用扫描范围和数量限制。用 `--exclude archive` 指定已存在的实际子目录，可重复使用。超过 64 个符合条件的项目时，请缩小范围。退出码 2 表示扫描有缺口或撤销时检测到变化，可能已有成功完成的处理，请先核对结果。

## 进一步检查

~~~sh
n27 optimize ./projects --preview --paths --package-names --progress
n27 optimize ./projects --exclude archive --cross-version --min-bytes 1024 --preview
~~~

| 选项 | 含义 |
| --- | --- |
| `--cross-version` | 同一包的不同版本也可比较。要求包内相对路径相同，内容和权限一致。 |
| `--native` | 包含 SWC 和 Rollup 平台包中不超过 128 MiB 的 .node 文件，仍要求版本和完整性记录完全一致。先关闭使用它们的程序。 |
| `--min-bytes N` | 默认 4096 字节，常规文件上限 64 MiB。调低阈值可覆盖更多小文件，也会增加恢复开销。 |
| `--allow-foreign-owner` | Windows 下允许旧账户所有的文件参与。共享时要求原所有者、组、权限和属性一致。撤销时独立副本将使用当前 Windows 进程的默认所有者，仍会检查访问规则。撤销需重复此选项。 |
| `--paths` 和 `--package-names` | 在本地查看路径、恢复目录和包名。输出请勿公开。 |
| `--progress` | 进度写入标准错误，保持 JSON 输出可解析。 |

预计差额使用候选副本的分配量减去压缩数据和索引的长度。最终结果按文件 ID 核对涉及文件的分配量，并单列新增恢复文件的分配量。卷可用空间的读数还会受并发写入、共享块和文件系统元数据影响。无法取得分配量时返回 null。撤销后会保留恢复文件，请为独立副本和恢复目录同时预留空间。[查看已有 npm 项目的三阶段实测](performance.md#已有-npm-项目的净节省)。

## Windows 个人开发模式

在本地运行 `n27 optimize --help` 确认有 `--personal`。适用于单人开发电脑、本地固定 NTFS 磁盘、4 KiB 分配单元和 PowerShell。使用普通 Windows 账户，当前进程的默认所有者需要是本人。线上和持续集成环境沿用原项目包管理器。

~~~sh
n27 scan ./projects --measure --allocation --summary --json
n27 optimize ./projects --personal --backup ./personal-index --preview --json
n27 optimize ./projects --personal --backup ./personal-index --apply --confirm PLAN_ID --json
n27 scan ./projects --measure --allocation --summary --json
n27 optimize ./projects --personal --undo ./personal-index --preview --json
~~~

先审阅计划、遗漏范围和恢复目录。交互终端也可直接运行并输入 YES 确认。停止写入，保持排除项和信任的仓库一致，恢复目录应在项目外且尚未创建。部分扫描需要在脚本执行时明确添加 `--accept-partial`。默认仓库为同盘根目录下按 Windows 账户标识区分的 `.n27-store-<SID>`。没有根目录创建权限时，可通过 `--personal-store DIR` 指定同盘项目外的新仓库，父目录应已存在且可写。后续共享、撤销时重复该选项。

**选中依赖的访问权限会变化。** N27 读取原内容，为每个新 SHA-256 在当前账户的私有仓库里创建一份文件，然后逐个用硬链接替换项目内的副本。旧文件的所有者和权限记录可以不同。N27 不接管原文件的所有权。当前账户应当能够读取原内容、创建同目录链接并替换原路径。没有权限或文件被占用时跳过。检查 `stats.access`、`stats.metadata`、`stats.special`、`rejected` 和 `skippedWrites`。不要提权强行处理。

- 共享文件允许读取和执行，可分别替换项目中的文件名，禁止直接写入共享内容。手动更改权限会影响全部链接。其他账户、服务和需要原地打补丁的工具可能受到影响，建议排除相关项目或先拆分链接。
- 按锁文件中的注册表记录核验包名和版本，可跨包路径、版本和项目复用相同静态内容。跳过 Git 跟踪的依赖树、已有链接、压缩文件、额外数据流、受保护或有拒绝规则的权限表、已知可变目录、清单和多数安装钩子。加 `--native` 可纳入部分平台二进制文件。小文件要有实际分配量并且预计扣除索引后仍能节省空间。仓库里有相同对象时，只有一个新增副本也可以复用。
- 预估时每个新对象只计一份。实测 `allocationReduction` 按受影响文件 ID 计量，已计入仓库对象。`netAllocationReduction` 再扣除本次恢复索引。项目扫描已经包含有项目链接的对象，不能重复加上仓库占用。仓库中未参与本次计划的孤立对象不在统计范围内。个人模式不启用或解除压缩。
- 同时保留**仓库和私有索引**。索引记录身份及时间信息，仓库提供撤销所需的原内容，没有额外的数据副本。撤销会重新扫描和校验，跳过已变化的对象或替换过的路径。拆分后文件归当前账户所有并继承所在目录的权限，不恢复旧所有者。仅当本轮创建的仓库对象已经拆完全部项目链接且校验无误，才会移除该对象。按先后相反的顺序撤销。若中断请保留仓库及恢复目录。有本地修改的依赖应提前单独备份。

### 把旧硬链接并入个人仓库

只有明确要接管旧链接时才加 `--consolidate`。普通 `--personal` 继续跳过已有硬链接。请使用新恢复目录，如有自定义仓库、路径排除或单次 Git 信任选项，每条命令都需要带上相同设置。

~~~sh
n27 optimize ./projects --personal --consolidate --backup ./migration --preview --json
n27 optimize ./projects --personal --consolidate --backup ./migration --apply --confirm PLAN_ID --json
n27 optimize ./projects --personal --undo ./migration --preview --json
~~~

1. 同一磁盘上的一个文件 ID 只占一份空间。只有所有名称都可在入选的依赖树里核验，才迁移整组。外部、被排除、未通过检查或已入库的链接均不拆分。路径总数受限时保留整组。若同一内容只有一个文件 ID 且仓库没有对应内容，保留现状。
2. 查看 `linkedSources`、`linkedPaths` 和 `stats.outsideSelection`。最后一项也包含已入库文件在项目中的名称。优先复用经验证的仓库对象，仅在预计足以抵扣新增索引时才迁移。需要纳入部分静态原生工具时，在预览与执行中都加 `--native`。
3. 保持安装器、更新工具和开发服务停止写入。每组先准备所有临时链接，替换期间保留一个指向原文件的临时名称。普通写入失败时尝试恢复该组。进程被强行中断时需保留仓库、索引及临时文件，检查后再预览撤销。用 `consolidatedSources`、`consolidatedPaths` 和 `skippedWrites` 核对实际结果。
4. **旧文件 ID 和旧链接关系无法还原。** 迁移后旧收据不能再识别已迁移的文件 ID。保留所有收据，从最新的开始撤销。新索引按路径拆成独立文件，继承本地目录权限，可能需要比此次节省量更大的空间。撤销时不加 `--consolidate` 或 `--native`。不要按旧收据的路径强制覆盖文件。

## 深度共享和可选的 Windows 压缩

先用 `n27 optimize --help` 确认支持。**每一轮完成并测量后再预览下一轮**。保持扫描范围、排除项和信任的仓库不变，每轮指定一个新的私有恢复目录。

~~~sh
n27 optimize ./projects --deep --backup ./links --preview --json
n27 optimize ./projects --compress --backup ./copies --preview --json
n27 optimize ./projects --compress --unique-only --backup ./singletons --preview --json
n27 scan ./projects --measure --allocation --summary --json
~~~

- `--deep` 扩大硬链接匹配范围，覆盖单个项目内部的副本和经过验证的 Yarn Classic 嵌套安装。同包内部分扩展名相同、内容一致的映射文件、字体、图片和文本可跨路径匹配。脚本仍要求相对路径一致，权限与包身份检查仍然生效。跨版本匹配需要单独开启。
- `--compress` 先找出至少两个独立文件 ID 的 SHA-256 相同的组，逐份设置 NTFS 压缩属性，每份文件保留原有权限。已有硬链接只作为一份比对样本，永远跳过写入。另加 `--unique-only` 单独处理候选集中仅出现一次的静态文件。已压缩的文件仍参与比对。建议先共享再压缩，后续共享会跳过已压缩的文件。
- 需要本地固定 NTFS 磁盘、4 KiB 分配单元和 PowerShell。压缩可能增加 CPU 开销，建议体验日常开发任务。压缩支持有锁文件的工作区和 pnpm 安装下的实体包。核验已安装包的名称和版本字段，限制静态文件类型，跳过链接、额外数据流、包清单及锁文件。文件从 4,097 字节到 128 MiB，可用 `--min-bytes` 提高下限。加 `--native` 可纳入部分 SWC 和 Rollup 平台库。GeoIP Lite 数据仅限重复组。
- 先在内存中用 LZNT1 估算，预计节省不足一个分配单元即跳过。执行时核对文件 ID 和哈希并测量实际分配量，未节省磁盘块的文件立即还原。检查无法写入数 `skippedWrites`、未获益数 `skippedNoGain` 及实测净减少量 `netAllocationReduction`。压缩会保留文件长度及重复哈希。比较同一范围的分配量差值时，只扣一次新恢复索引的占用。
- 压缩恢复索引记录文件身份和内容摘要，只能为未变化的文件还原压缩属性，不能恢复已丢失的内容。提前预留解压空间，按相反顺序逐次预览和确认。先 `--compress --undo ./singletons --preview`，再 `--compress --undo ./copies --preview`，最后 `--undo ./links --preview`。保留所有索引并逐次复测，撤销时无需重复文件筛选参数。

## 自动化确认和撤销

~~~sh
n27 optimize ./projects --backup ./recovery --preview --json
n27 optimize ./projects --backup ./recovery --apply --confirm PLAN_ID --json
n27 optimize ./projects --undo ./recovery --preview
n27 optimize ./projects --undo ./recovery
~~~

把 PLAN_ID 替换为本次预览返回的 planId。重复相同选项，文件发生变化时重新预览。自动化执行遇到扫描不完整时，核查遗漏后再显式添加 `--accept-partial`。撤销时沿用原扫描排除项和仓库信任选项，非交互撤销使用撤销预览自己的编号。

恢复记录只用于匹配重新扫描到的项目。n27 会重新检查文件 ID、链接成员、权限、时间戳和内容。已拆开的文件保持独立，检测到变化时停止或跳过。撤销后保留恢复数据。意外中断可能留下部分变更、临时文件或操作标记。先停止其他写入，保留恢复目录并核查现场。确认操作已停止和标记的来源后才能清理失效标记。被改写的内容应先另存，再按[恢复说明](share.md#撤销)处理。最后运行适合项目的验证。
