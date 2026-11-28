# PHASE 02 — Device Detection & Persistence

- 状态：`NEEDS_REVIEW`（设备检测、SQLite、原生文件选择均已完成；等待人工点击验收）
- 依赖：Phase 1 验收通过（UI 部分已通过，人工验收仍待完成）

## 目标

用 Rust 真实检测设备能力，建立 SQLite 基线，接入原生文件选择，替换 Phase 1 遗留的内存态项目。

## 范围

- `get_hardware_profile`：OS、CPU 型号/架构/核心、内存、GPU、可用加速后端。**已完成**
- `sysinfo` 或平台 API；GPU 探测按平台条件编译。**已完成**
- `HardwareProfile.dataSource = "detected"`；探测失败时保持 `null` 并显示「未检测」，不得回退到 Mock 数据。**已完成**
- SQLite：projects、cues、settings、test_runs、model_files 表；迁移脚本与版本号。**已完成**（v1，`schema_migrations` 记录版本）
- 原生文件选择（tauri-plugin-dialog），FFprobe 仍留到 Phase 5。**已完成**（文件与目录，仅 `dialog:allow-open`，ADR-018）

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
| 原生文件选择 | `tauri-plugin-dialog` 2.x；`src/services/dialogService.ts` 的 `pickMediaFile` / `pickDirectory`；`NewProjectModal` 与设置页模型目录接入 |
| 权限 | `capabilities/default.json` 只加 `dialog:allow-open`（ADR-018）；未引入 fs 插件 |
| 路径校验 | `src-tauri/src/media.rs` 的 `inspect_media_path`（`fs::metadata`）+ `src/services/mediaService.ts`；新建项目提交前校验存在且为文件 |

## 验证边界

- 桌面壳启动时插件注册成功、能力声明通过构建校验（`cargo build --lib` 退出码 0）。
- 浏览器预览：选择按钮禁用，提示「浏览器预览没有系统文件选择器」。
- 路径校验有单元测试（存在文件、目录、缺失路径、空白路径）；表单内错误提示未在界面中实际触发。
- **未验证**：在真实窗口中点击「选择文件」弹出系统对话框并取消/选中——不对桌面窗口做合成输入，需人工确认（见 `TEST_REPORT.md` §12）。

## 后续（留给 Phase 3–4）

1. 把 `settings` / `test_runs` / `model_files` 表接入命令（Phase 3–4）。
2. Phase 5 接入 FFprobe 后，用所选路径真实读取音轨；路径目前只是引用。
