# 新项目、旧项目与可用性

## 先看三件事

- **N27 仍会创建项目自己的 node_modules。** 原来的导入方式不变。项目锁文件和依赖树仍然独立，共用的是同一卷上符合条件的文件。路径看得到，不等于磁盘上存了多份；查看多个项目的共享情况，用 `n27 audit`，不要把各目录的逻辑大小直接相加估算占用。
- **安装 npm，并不会给每个项目塞一个 node_modules。** 常见的官方 Node.js 安装方式会一起提供 npm，先用 `node --version` 和 `npm --version` 确认。如果你的 Node 安装不含 npm，按官方文档补齐工具即可，不要在项目里跑 `npm install npm` 把 npm 当成项目依赖。普通的 `npm init -y` 只生成项目清单；在项目里安装依赖时，npm 或 N27 才会生成项目的安装布局。
- **目前是本机 alpha，不是高可用安装服务。** 不需要常驻服务；同一项目不能靠它获得故障切换。测试覆盖了同卷共享、版本隔离、有热仓的离线安装和样例迁移，不代表通过了并发中断、磁盘故障或各种业务框架与原生依赖的验证。锁文件在 Git 里比保住缓存更重要。

## 新项目

1. 初始化 N27 源码一次：在 N27 源码目录运行 `npm ci --ignore-scripts`。当前版本安装本地 pnpm 引擎，不要求另装全局 pnpm。
2. 在**新项目**目录运行 `npm init -y`，或者自己创建 package.json。不要在新项目运行 `npm install` 来预装同一批依赖。
3. 在新项目执行 `n27 add <包名>`；已有依赖清单时可执行 `n27 install`。这些是安装命令，会产生该项目自己的 node_modules 和 pnpm-lock.yaml。没有全局短命令时，使用 `node "<N27源码目录>/bin/n27.mjs" add <包名>`。
4. 团队确认采用后提交 package.json 和 pnpm-lock.yaml，不提交 node_modules。CI 用冻结安装并运行现有测试；带缓存的离线安装用 `n27 install --offline --frozen-lockfile`。冻结安装不等于离线，缺缓存时离线安装会失败。

刚接触 N27，先跑 [双项目演示](quick-start.md)，不需要动任何已有项目。

### 先生成锁文件

从 alpha.10 起，可在只有清单、尚无任何锁文件和 `node_modules` 的独立项目里运行 `n27 lock`。它会解析开发、运行和可选依赖的版本。请检查生成的 `pnpm-lock.yaml` 和原始清单后再选择安装范围。

| 场景 | 审阅锁文件后执行 |
| --- | --- |
| 开发和构建 | `n27 install --frozen-lockfile` |
| 应用已经构建好，运行时无需开发工具 | `n27 doctor --prod` 通过后执行 `n27 install --prod` |

离线生成锁文件需要本地已有相应的包元数据。离线安装还需要包的实际内容。两条命令都支持 `--offline`。如果已有锁文件，请沿用它或先评估迁移，切勿为了试用这条命令而删除文件。详见[独立仓库实测](performance.md#runtime-only-installation)。

## 旧 npm 项目

| 步骤 | 操作 |
| --- | --- |
| 选一个项目试点 | 优先选独立、纯 JavaScript、没有私有 registry 和安装脚本的项目。工作区、私有包、原生模块或 postinstall 项目暂不批量切换。 |
| 留回退入口 | 在旧分支保留原 package.json、package-lock.json 和 CI 配置。记录旧项目测试结果。用干净工作树或副本测试；不要复制旧 node_modules。 |
| 导入锁文件 | 在副本执行 `n27 import`，确认生成 pnpm-lock.yaml，原 package-lock.json 未改写。如果 packageManager 仍指向 npm，先确认 CI 和团队同意切换，再在测试分支明确改为 pnpm@10.34.10。 |
| 核对行为 | 执行 `n27 install --frozen-lockfile`，复查构建、启动、测试和关键依赖版本；如需离线，再验证第二个干净工作树用热仓安装。 |
| 确认上线或回退 | 成功后才更改实际项目的安装方式。失败时继续使用旧分支／独立副本与原 npm 锁文件，按原 CI 流程运行 npm ci。不把两个包管理器交替用于同一个工作树和 node_modules。 |

已存在的 node_modules 不会被只读审计自动变成共享文件。迁移验证通过之前，不要处理原项目目录。是否要释放原安装占用，等新工作树可用后自行决定。

## 共享仓库和恢复

- 同卷才有硬链接。项目跨 C:/D:/E: 时，优先让 pnpm 按卷选择仓库。知道自己要在哪里放时，才设置 `N27_STORE_DIR`；在项目里运行 `n27 store path` 核实。跨卷可能复制。
- 缓存不是备份。有原锁文件、工具固定版本和可访问的 registry，可以在新仓库重新安装。先在干净副本里验证，不要把旧仓库一删了之。如果 registry 不可用，又没有完整可用的缓存，不能完成新的离线安装。
- 不要直接改 node_modules 里的文件。共享的硬链接可能让同一次写入影响多个项目。自定义依赖应改源码或使用可重现的 tarball。
- 在把 alpha 用进关键流程前，还应验证实际项目的构建和 CI，以及仓库不可用、安装中断、冲突写入和回退。未验证的情况不能当成已支持。

参考：[安装 Node.js 与 npm](https://docs.npmjs.com/downloading-and-installing-node-js-and-npm/) · [npm init](https://docs.npmjs.com/cli/v11/commands/npm-init) · [pnpm 导入](https://pnpm.io/cli/import) · [跨盘说明](https://pnpm.io/faq)。
