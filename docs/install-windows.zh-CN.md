# 在 Windows 安装 N27

## 从源码构建便携版

在源码目录用 PowerShell 执行下列命令。需要 Windows 自带的 .NET Framework 64 位 C# 编译器、Node.js 22+ 和 npm。构建目录必须尚不存在。下列示例不会更改 PATH。

~~~powershell
npm ci --ignore-scripts
if ($LASTEXITCODE -ne 0) { throw "Engine setup failed" }
npm run build:windows
if ($LASTEXITCODE -ne 0) { throw "Windows build failed" }
$version = node -p "require('./package.json').version"
$target = Join-Path $env:LOCALAPPDATA 'N27-Portable'
node ".\dist\n27-windows-$version\setup.mjs" --dir $target --no-path
if ($LASTEXITCODE -ne 0) { throw "Portable installation failed" }
& (Join-Path $target 'bin\n27.exe') --version
~~~

可用完整路径运行可执行文件。若只想测试打包和启动器，运行 `npm run test:windows` 即可，测试会在临时目录里完成安装和验证。

## 从已构建的 Windows 包安装

1. 安装 Node.js 22 或更新版本。打开 PowerShell，用 `node --version` 确认。
2. 解压 `n27-windows-*.zip`，在解压目录运行 `node .\setup.mjs`。这个安装包已附带固定版本的 pnpm；用户不用运行 npm install，也不用全局安装 pnpm。默认安装到当前用户的 LocalAppData，不需要管理员权限。
3. 重新打开终端，运行 `n27 --version`。进入你要安装依赖的项目，运行 **`n27 install`**。已有 package.json 的新项目直接安装；空目录先建立 package.json，再用 `n27 add <包名>` 添加第一个依赖。

如果已有同名命令，安装器不会抢占 PATH，会显示 N27 启动器的完整路径。需要便携安装时，可用 `node .\setup.mjs --dir "D:\N27" --no-path`，并用完整路径运行其中的 bin/n27.exe。这个包没有内置 Node.js。

## 旧项目第一次安装

如果有一个 npm 锁文件且没有 pnpm 锁文件，交互式 `n27 install` 会询问是否导入并按新锁文件冻结安装。默认不迁移。明确确认后保留原 npm 锁文件，备份旧 node_modules（存在才备份）和原清单，切换 packageManager，然后导入与安装。安装失败会尝试恢复；异常中断后先查看提示中的 .n27-migration 备份，不要重复运行或手动销毁备份。请勿将备份文件夹提交到 Git。

非交互环境不会自动迁移。高级用法：明确批准后才用 `n27 install --migrate`；手动仍可用 `n27 import`。多个包管理器锁文件、工作区和通过链接指向外部的 node_modules 不会自动迁移。执行前先停止同一目录的其他安装任务，优先在干净副本试。原型仍禁用生命周期脚本；先验证实际构建和测试。

当前可从源码构建。安装前请检查路径是否已有其他程序，保留现有版本和备份。

## Windows quick instructions

With Node.js 22 or newer, unzip the local bundle and run `node .\\setup.mjs`. Open a new terminal, verify `n27 --version`, and run `n27 install` in the target folder. No npm setup command is needed for bundle users. Migration is opt-in; existing npm data is preserved or backed up. Use `--migrate` only after reviewing the changes for noninteractive use.
