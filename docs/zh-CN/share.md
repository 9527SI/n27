# 已安装的 npm 项目如何共享依赖文件

[English](../share.md) · [使用说明](../i18n/zh-CN.md)

请从 [npm 或 GitHub](../releases.md) 安装 0.2.0 完整版。独立的 Inspect 工具只读。要自动发现项目并在终端确认，请看[优化已有项目](optimize.md)。从源码目录运行时，把下方的 `n27` 换成 `node bin/n27.mjs`。

## 先测量，再预览

可先运行 `n27 demo --share`。它会在临时目录生成两个模拟的 npm 安装，离线共享示例文件、校验内容、撤销并清理。全程无需运行 npm、pnpm 或创建目录联接。演示结果只反映示例数据。要测自己的项目，请使用下列命令。

~~~sh
n27 scan ./projects --measure --allocation --summary
n27 audit --links-only --allocation --project-sharing ./web ./api
n27 share ./web ./api
n27 share --package typescript --json ./web ./api
~~~

选择同一磁盘卷上的 2 至 64 个可信独立项目，后续操作保持项目顺序。预览不会创建文件、安装依赖或运行包的生命周期脚本。Git 仓库需通过本机 Git 信任检查，工作区干净，且 node_modules 由 Git 忽略。仅在信任仓库配置和 Git 过滤器时使用。操作前关闭安装程序和文件监听工具。

- 项目必须有第 2 或第 3 版 `package-lock.json` 和安装记录 `node_modules/.package-lock.json`。跳过工作区、混用锁文件、已知补丁配置和 pnpm 依赖布局。
- 核对包名、版本、锁文件中的 SHA-512、包内相对路径及权限，再比对实际文件的 SHA-256。锁文件只能辅助识别版本，不能证明本地文件一定来自原始压缩包。
- 仅选择至少两个项目共有、可视为只读的第三方文件。跳过已有硬链接、目录链接、隐藏目录、包清单、原生可执行文件、命令入口及检测到安装钩子的包。不要处理后续会被自定义脚本修改的依赖。
- 默认范围为 4 KiB 至 64 MiB。`--min-bytes 1024` 可检查更多小文件，也会增加耗时和恢复开销。`--package-names` 可在本机显示排名靠前的包名。
- Windows 通过系统 PowerShell 检查所有者、权限和备用数据流，跳过旧账户所有的文件、显式或受保护的权限、特殊属性和额外数据流。Linux 和 macOS 使用系统 Python 3 检查扩展属性和所有者。请保留原有权限。

## 执行并复测

**原地修改共享文件会同时影响其他项目，时间戳和权限也会共享。** 使用依赖补丁工具之前，先解除共享。各个项目仍保留原有的目录和版本。重新安装可能产生新的独立副本。

~~~sh
n27 share --apply --backup ./recovery ./web ./api
n27 audit --links-only --allocation --link-scope --project-sharing ./web ./api
~~~

在所有项目之外选择私有的现有父目录，并指定一个尚不存在的恢复目录。N27 先写入并回读压缩内容与索引，再逐个验证和替换。恢复目录包含本地相对路径与依赖内容，请勿公开。批量操作中断时，已经完成的部分可以单独撤销。确认进程已退出并检查恢复目录和临时文件后，再处理遗留操作标记。完成后运行项目测试。

`bytes` 统计候选副本长度，`allocatedBytes` 统计分配块，`recoveryBytes` 统计新建恢复文件长度。不要直接用重复内容总量推算可释放空间。对外展示时请对比同一批项目处理前后的占用，并单独记录磁盘可用空间变化。

## 撤销

~~~sh
n27 share --undo ./recovery ./web ./api
n27 share --undo ./recovery --apply ./web ./api
~~~

第一条只预览，第二条把未变更的硬链接拆回独立文件。保留原来的清单和锁文件，并按原顺序提供项目目录。已重新安装、被编辑或权限变化的文件需另行核查。重复撤销会保留已独立的文件。

如果后续有人修改了共享文件，请先保留新内容。`index.json` 记录从 0 开始的项目序号、相对 node_modules 的文件路径，以及每个原始文件在 `contents.deflate` 中的偏移量、压缩长度和解压后的 SHA-256。需要手动提取时，使用原始 DEFLATE 格式解压到独立目录，不要用未经验证的索引路径覆盖项目。
