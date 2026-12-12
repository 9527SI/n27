<p align="center"><img src="../assets/n27-wordmark.svg" alt="N27" width="300"></p>

[English](../../README.md) · **简体中文** · [繁體中文](zh-TW.md) · [日本語](ja.md) · [Deutsch](de.md) · [Español](es.md) · [Français](fr.md) · [Русский](ru.md)

# N27 是什么？

N27 让同盘的多个 Node 项目共用相同的依赖文件，少存几份。各项目仍有自己的锁文件和依赖版本。

## 安装

需要 Node.js 22+。已生成本地 npm 安装包，在放置 `.tgz` 的目录执行：

~~~powershell
npm install -g .\n27-0.1.0-alpha.2.tgz
n27 --version
~~~

发布到 npm 后可直接运行 `npm install -g n27`，现在尚未发布。也可按 [Windows 手动安装](../install-windows.zh-CN.md)解压 ZIP，运行 `node .\setup.mjs`。两种方式都自带底层引擎，不必单独安装 pnpm。

进入项目后运行 **`n27 install`**。符合条件的旧 npm 项目首次会询问是否迁移，默认不改动。

## 从源码运行演示

需要 Node.js 22+。在 N27 源码目录打开终端。演示会在临时目录创建两个测试项目：第一个联网装包，第二个用同一份仓库离线装包。它不修改已有项目。

~~~sh
npm ci --ignore-scripts
npm run demo
~~~

两个项目各输出一个 `true`，随后 `Already hard-linked` 会显示这次已经共用的字节。第一次安装项目依赖需要联网。

![Windows 实测终端](../assets/n27-terminal-demo.svg)

### 想逐条试用？

想亲眼看到两个项目共享了多少？跟着双项目演示走，里面有审计数字的读法。 [双项目演示](../quick-start.md)

## 常用命令

这些命令在**你的项目根目录**执行，不是在 N27 源码目录。表中是简写；在 N27 目录执行 `npm link --ignore-scripts` 后可以直接用 `n27`，不想全局链接就用[手动指南](../quick-start.md)里的 Node 入口。

| 命令 | 用途 |
| --- | --- |
| `n27 install` | 安装当前项目的依赖。 |
| `n27 add is-odd@3.0.1 -E` | 添加依赖并固定直接依赖版本。 |
| `n27 audit [project ...]` | 只读检查一个或多个项目。 |
| `n27 store path` | 查看当前项目实际使用的共享仓库路径。 |
| `n27 import` | 导入 npm 锁文件，保留原件。 |

## 设计理念

只共享文件，不共享依赖树。N27 目前用 pnpm 安装；在同一卷上，相同文件可以共用存储，不同版本仍能并存。审计只统计，不搬文件、不删文件。

![设计示意图](../assets/n27-shared-versions.svg)

## 在已有项目上试之前

先用干净副本，阅读迁移说明。跨卷可能退回复制；当前 alpha 默认禁用安装生命周期脚本。 [迁移说明](../quick-start.md#migrate-an-npm-project)

## 反馈与贡献

维护者: [9527SI](https://github.com/9527SI). 使用 GitHub Issues 的缺陷或功能建议模板。发布前可先按模板记录。 [Bug](../../.github/ISSUE_TEMPLATE/bug_report.yml) · [Feature](../../.github/ISSUE_TEMPLATE/feature_request.yml) · [CONTRIBUTING](../../CONTRIBUTING.md)

## 版本与许可

`0.1.0-alpha.2` · [CHANGELOG](../../CHANGELOG.md) · [MIT](../../LICENSE). 本地 alpha，尚未发布到 npm。
