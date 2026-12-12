# 共享仓库和项目内的依赖

N27 使用 pnpm 的本地隔离布局。每个项目都有自己的锁文件和 `node_modules/.pnpm`，由目录链接连接项目需要的依赖。Windows 上常见的是目录联接，macOS 和 Linux 上常见的是符号链接。应用仍按自己的版本要求解析依赖。

同一卷上的多个项目可从共享仓库导入包文件。实际导入可能使用硬链接、写时复制或普通复制，取决于文件系统与配置。使用硬链接时，原地修改一个文件可能影响其他使用者。请通过依赖声明升级包，不要直接编辑 `node_modules`。

~~~text
同卷共享仓库
  ├─ A/node_modules/.pnpm   应用 A 的依赖图
  └─ B/node_modules/.pnpm   应用 B 的依赖图
~~~

A 直接依赖 `is-number@7`，而 A 和 B 都使用的 `is-odd@3.0.1` 依赖 `is-number@6`。两个项目可以复用版本 6 的文件，A 的直接依赖仍解析到版本 7。移动 A 后，B 的普通仓库依赖仍可使用。若 B 主动链接了 A 的源码，移动 A 会影响该链接。

Windows 上请尽量使用一致的完整长路径。从 alpha.9 起，N27 会在检查仓库位置、迁移备份和合并重复项目时核对物理路径。alpha.8 及更早的版本可能无法识别 8.3 短名指向的受保护目录。不要把共享仓库放进项目的依赖目录或迁移备份。

## 查引用

下面的命令需要 N27 内置的 pnpm 引擎，检查范围是已经安装好依赖的 pnpm 项目。未安装全局命令时可用 `node "<N27源码目录>/bin/n27.mjs" refs ...`。

~~~powershell
n27 refs --package is-number ./web ./api
n27 refs --multiple-versions --children ./projects
n27 refs --json --redact ./web ./api
~~~

- `--package` 匹配准确的包名或别名，结果按解析后的真实包名和版本分组。`direct` 表示直接依赖，`transitive` 表示间接依赖。
- `--children` 只看指定父目录下一层有清单和 pnpm 安装标记的项目。跳过隐藏目录、链接和未安装的项目。
- `--multiple-versions` 仅列出有两个或更多已确认版本的包。部分版本可能确实需要共存，先核对兼容范围和构建结果。
- `--redact` 用编号替换路径、包名和版本。编号仅在当前报告中有效，分享之前还应确认依赖关系和数量可以公开。
- 同一项目内，同名同版本的引用合并显示。只要其中一条无法核实，就标为 `unverified`。包名和版本相同也不能证明文件内容、来源或 peer 依赖上下文一致。

从 alpha.11 起，若项目只安装了本地 `link:` 依赖，pnpm 可能未写入 `.modules.yaml`。此时 N27 会核对项目清单、安装记录、两份锁文件和链接指向的路径文本。核对通过后，`refs --why local` 可以显示顶层声明来自哪类依赖。检查不会调用 pnpm 或打开外部目标。即使目标已经移走，报告也只显示 `local@?` 和 `unverified (local-link)`。这类记录无法确认版本或传递依赖，不计入多版本判定。

使用 alpha.9 或更新版本时，先查体积，再看谁引入了这个包。以下命令需要替换项目路径和包名。

~~~sh
node bin/n27.mjs audit --links-only --largest-packages 5 ../web
node bin/n27.mjs refs --why is-number ../web
~~~

例如，`devDependencies  legacy` 和 `dependencies  is-odd > is-number` 同时出现在版本 6 下，表示开发环境直接用别名引用了它，运行时也可能通过 `is-odd` 需要它。请用全新的生产副本核实，避免直接移除依赖。

`--why` 与 `--package` 二选一。JSON 的 `via` 列出顶层类别和引用路径，每个顶层条目保留一条最短示例，每个项目下的每个目标版本最多展示五条。还有其他条目时 `moreVia` 为真。长路径保留首项和最后七项，`omitted` 表示中间省略的层数。名称脱敏同样适用于别名。pnpm 可能折叠共享分支，报告会在发现折叠标记时提示。核验只覆盖目标包的清单。

N27 核验安装清单时接受不超过 8 MiB 的 UTF-8 JSON，允许 BOM 和硬链接。如果目录链接指向依赖树以外、清单本身是符号链接、文件缺失或与列表不符，引用会标为未核实。这个大小限制只适用于 N27 的核验步骤。此前执行的 `pnpm list` 也会读取清单，遇到损坏的安装可能直接报错。

## 评估磁盘占用

用 `n27 audit --top 5 ./web ./api` 检查实际文件。硬链接计数和重复内容计数的区别见[审计说明](audit.md)。同卷是硬链接的必要条件，仍需文件系统支持。`N27_STORE_DIR` 可指定同卷共享仓库的绝对路径。

`refs` 无法覆盖未选择的项目、旧分支和离线安装需求。报告的 `cleanupSafe` 始终为 `false`。N27 不会自动清理仓库，请勿根据引用或重复统计手动删除文件。

[pnpm 链接布局](https://pnpm.io/10.x/symlinked-node-modules-structure) · [引用查询](references.md) · [回到中文首页](i18n/zh-CN.md)
