# Benchmark

在源码目录执行 `npm run bench -- 3`。每轮分别测：空仓生成锁文件、另一个空仓按锁文件安装、在第二个干净项目中使用热仓离线安装、只读审计。固定测试包版本，关闭安装脚本并核对实际运行结果。「冷仓」不等于清空了系统、代理或网络缓存。结果不是与 npm 或 Rust 的跑分对比。

[Windows baseline](../../bench/windows-baseline.md)
