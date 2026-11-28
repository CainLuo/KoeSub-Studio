# PHASE 02 — Device Detection & Persistence

- 状态：`IN_PROGRESS`（设备检测与 SQLite 已完成；原生文件选择未开始）
- 依赖：Phase 1 验收通过（UI 部分已通过，人工验收仍待完成）

## 目标

用 Rust 真实检测设备能力，建立 SQLite 基线，接入原生文件选择，替换 Phase 1 遗留的内存态项目。

## 范围

- `get_hardware_profile`：OS、CPU 型号/架构/核心、内存、GPU、可用加速后端。**已完成**
- `sysinfo` 或平台 API；GPU 探测按平台条件编译。**已完成**
- `HardwareProfile.dataSource = "detected"`；探测失败时保持 `null` 并显示「未检测」，不得回退到 Mock 数据。**已完成**
- SQLite：projects、cues、settings、test_runs、model_files 表；迁移脚本与版本号。**已完成**（v1，`schema_migrations` 记录版本）
- 原生文件选择（tauri-plugin-dialog），FFprobe 仍留到 Phase 5。**未开始**

## 交付物

- 命令、服务层、设置/工作台接入、数据库 schema 与迁移。
- 单元测试：路径校验、schema 迁移、探测结果序列化。

## 退出标准

- 三平台目标中至少 macOS ARM64 实机显示真实数据。**已满足（2026-11-27，见 `TEST_REPORT.md` §10）**
- 重启应用后项目与字幕保留。**已满足（2026-11-28，见 `TEST_REPORT.md` §11）**
- `TEST_REPORT.md` 记录探测字段与失败回退。**已记录**

## 已完成部分（2026-11-27）

| 项 | 实现 |
| --- | --- |
| 命令 | `src-tauri/src/lib.rs` → `get_hardware_profile`，实现在 `src-tauri/src/hardware.rs` |
| OS / CPU / 内存 / 核心 | `sysinfo`；`long_os_version` 拆成名称与版本号 |
| GPU | macOS `system_profiler -json SPDisplaysDataType`；Windows `Get-CimInstance Win32_VideoController`（无控制台窗口） |
| 平台加速能力 | macOS 读取 `spdisplays_mtlgpufamilysupport`；仅代表平台能力，不代表运行时可用 |
| 前端桥 | `src/services/systemService.ts` 映射 camelCase 契约，浏览器内抛 `HardwareProbeUnavailableError` |
| 状态 | `src/store/systemStore.ts`（不持久化，启动自动探测一次，可重新检测） |
| 界面 | 工作台「当前设备」与设置页「关于」显示实测值；未检测字段显示「未检测」 |
| 数据库 | `src-tauri/src/db/`：`rusqlite`（`bundled`）+ 迁移；`app_data_dir()/koesub.sqlite3`，WAL |
| Schema v1 | `projects`、`cues`、`settings`、`test_runs`、`model_files`；设计见 ADR-017 |
| 命令 | `list_projects`、`create_project`、`load_project_cues`、`save_project_cues` |
| 前端 | `projectService` 桥接；`projectStore.hydrate()` + 300 ms 合并写入 |

## 后续（本 Phase 剩余）

1. `tauri-plugin-dialog` 原生文件选择与目录选择（需在 `capabilities/default.json` 显式授权，ADR-012）。
2. 把 `settings` / `test_runs` / `model_files` 表接入命令（Phase 3–4）。
