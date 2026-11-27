# PHASE 02 — Device Detection & Persistence

- 状态：`NOT_STARTED`
- 依赖：Phase 1 验收通过

## 目标

用 Rust 真实检测设备能力，建立 SQLite 基线，接入原生文件选择，替换 Phase 1 遗留的 Mock 硬件档案与内存态项目。

## 范围

- `get_hardware_profile`：OS、CPU 型号/架构/核心、内存、GPU、可用加速后端。
- `sysinfo` 或平台 API；GPU 探测按平台条件编译。
- `HardwareProfile.dataSource = "detected"`；探测失败时保持 `null` 并显示「未检测」，不得回退到 Mock 数据。
- SQLite：projects、cues、settings、test_runs、model_files 表；迁移脚本与版本号。
- 原生文件选择（tauri-plugin-dialog），FFprobe 仍留到 Phase 5。

## 交付物

- 命令、服务层、设置/工作台接入、数据库 schema 与迁移。
- 单元测试：路径校验、schema 迁移、探测结果序列化。

## 退出标准

- 三平台目标中至少 macOS ARM64 实机显示真实数据。
- 重启应用后项目与字幕保留。
- `TEST_REPORT.md` 记录探测字段与失败回退。
