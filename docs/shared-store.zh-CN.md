# 安装布局、共享仓库与清理

## node_modules 里不是一层 Windows 快捷方式

N27 当前使用 pnpm 的默认本地隔离布局。项目入口依赖通常由目录链接指向**该项目自己的** `node_modules/.pnpm` 目录（Windows 常见 junction，macOS/Linux 常见符号链接），不是 Explorer 的 .lnk。包里的文件可以从独立共享仓库用硬链接、写时复制克隆或普通复制导入，取决于文件系统和配置。硬链接的文件看起来也还是普通文件；硬链接不能跨卷。

~~~text
同卷共享仓库（独立于业务项目）
  ├─ 导入文件给 A/node_modules/.pnpm → A 选自己的依赖版本
  └─ 导入文件给 B/node_modules/.pnpm → B 选自己的依赖版本
~~~

位置不是 A → B。删除 A 不应让 B 的常规安装失效；B 从自己的 node_modules 解析。手动链接 A 的源码（例如本地 link 类型依赖）是另一回事，移走源码可能断链。支持的布局是默认本地隔离，不是启用可选全局虚拟仓库后的布局。

## 文件可平铺共享，解析规则不能拍平

例如 B 直接依赖 `is-number@7`，同时 `is-odd@3.0.1` 的子依赖要 `is-number@6`。N27 可以共享 `is-number@6` 的文件而不把 B 的直接依赖改成 6。pnpm 把本地实例整理到较浅的 `.pnpm` 布局，通过链接保留各包看得见的依赖和 peer 上下文；不是把所有包都暴露成顶层，或把同名不同版本合成一个。

Windows 用真实 D: 卷验证过同卷共享与移走 A 后 B 可使用。核心代码跨平台；仓库有 Windows、macOS、Linux 测试矩阵配置，未运行的 CI 不代表平台已验证。不要在不同电脑或系统间复制现成的 node_modules。

## 查引用，不据此删除

在 N27 源码准备好引擎后，指定你要检查的已安装项目：

~~~powershell
n27 refs --package is-number "D:/Projects/A" "D:/Projects/B"
n27 refs --json "D:/Projects/A" "D:/Projects/B"
~~~

未安装全局命令时也可以用 `node "<N27源码目录>/bin/n27.mjs" refs ...`。结果按包名和版本列出指定项目中的直接与传递依赖。外部本地链接、缺失或无法验证的位置会标记为未验证。它既不是全盘项目列表，也不是仓库可删除列表；同版本号并不保证内容、来源和 peer 上下文一致。

仓库清理应按两步做：先明确注册要保留的项目，记录锁文件和使用的仓库，再由 pnpm 的实际存储对象和这些依赖图计算候选，标出未知项目、离线要保留的包、并发安装和丢失的项目路径；默认只给预览，不删。将来消费者明确确认后，再尝试可恢复的处理。现在 N27 没有自动清理；不要按 `refs` 结果删仓内文件。pnpm 有自己的 store prune 行为，清理后未来切旧分支或离线安装可能需要重新下载。

参考：[pnpm 链接布局](https://pnpm.io/10.x/symlinked-node-modules-structure) · [跨盘说明](https://pnpm.io/faq) · [store 管理](https://pnpm.io/10.x/cli/store)。
