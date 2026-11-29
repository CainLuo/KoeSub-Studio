# ARCHITECTURE

## 1. 总体形态

```text
┌──────────────────────────────────────────────────────────────┐
│ Tauri 2 desktop shell (Rust)                                 │
│  ├─ get_build_info / get_hardware_profile                     │
│  ├─ list_projects / create_project / load|save_project_cues    │
│  ├─ db/  SQLite（WAL + 版本化迁移）                             │
│  └─ 后续：模型下载 / FFmpeg / ASR sidecar                      │
│                                                              │
│ WebView (React 19 + TypeScript + Vite)                       │
│  ├─ components/   设计系统、布局、领域徽章                     │
│  ├─ features/     7 个页面 + 播放器 / 实验室子模块              │
│  ├─ store/        zustand：app / project / model              │
│  ├─ domain/       类型、标签、字幕质量、SRT                    │
│  ├─ services/     labService、systemService、projectService   │
│  ├─ data/         模型目录（全部未实测）                        │
│  └─ fixtures/     示例数据，默认不加载                          │
└──────────────────────────────────────────────────────────────┘
```

Phase 1 中，WebView 是完整产品界面；Rust 只提供编译事实与窗口。没有推理与文件处理能力，UI 必须显示空状态与 `NOT_IMPLEMENTED`，不得用示例数据填充。

## 2. 分层与依赖方向

```text
features  ──►  store  ──►  domain
    │            │           ▲
    ├────────►  services ────┘
    ├────────►  components/ui
    └────────►  lib
```

- **features 不得被其他 feature 反向依赖。** 跨页面共享的内容下沉到 `components`、`domain` 或 `lib`。
- `store` 只依赖 `domain` 与 `data`；不依赖 React 组件。
- `services` 不依赖 store，接收显式参数并返回领域对象，便于将来替换为 Tauri command。
- `domain` 是纯 TypeScript，无 React、无浏览器 API（`srt.ts` 的下载函数除外，见下）。
- `components/ui` 不感知业务状态，只接收 props。

## 3. 目录职责

| 路径 | 职责 |
| --- | --- |
| `src/app/navigation.ts` | 侧边栏导航的唯一配置源 |
| `src/components/ui/` | Button、Badge、Panel、Modal、Field、Progress、Tabs、EmptyState、Toaster 等原子组件 |
| `src/components/layout/` | AppShell、Sidebar、TopBar、CommandPalette |
| `src/components/domain/` | `StatusBadges`：兼容性、项目状态、字幕状态的统一呈现 |
| `src/domain/` | 领域类型、中文标签、字幕 QC、SRT 构建、默认设置 |
| `src/data/` | 模型目录（元数据，全部 `not_tested`） |
| `src/fixtures/` | 示例项目/字幕/任务/测试历史，默认不加载（`VITE_DEMO_FIXTURES`） |
| `src/store/` | 四个 zustand store，见下节 |
| `src/services/` | `labService`（兼容性体检 + 推理占位）、`systemService`（`get_hardware_profile`）、`projectService`（项目/字幕 SQLite 命令桥）、`modelService`（模型下载/取消/删除与进度事件）、`dialogService`（原生文件/目录选择）、`mediaService`（路径存在性校验）、`exportService`（保存对话框 + `write_subtitle_file`；批量目录导出 `plan_subtitle_export` / `export_subtitles`）、`runtimeService`（运行时安装/取消/移除与进度事件）、`desktopBridge`（Tauri 运行时判定） |
| `src/features/` | 页面及其私有子组件 |
| `src/lib/` | `cn`、时间/字节格式化、JSON/文本下载 |
| `src-tauri/` | Tauri 配置、Rust 入口、能力声明、图标 |

## 4. 状态管理

### `appStore`（设置持久化）

- `settings: AppSettings`、`sidebarCollapsed`
- 设置经 `settingsService` 写入 SQLite `settings` 表（ADR-020）；浏览器预览写 `localStorage["koesub.settings"]`
- `sidebarCollapsed` 是本机 UI 状态，存 `localStorage["koesub.layout"]`
- `toasts`、`commandPaletteOpen` 不持久化
- 已删除 API Key / Base URL；`settingsService` 读取时只接受当前 `AppSettings` 认识的键，`llmApiKey` 等遗留字段直接丢弃
- `updateSettings` 合并补丁并 300 ms 合并写入；`resetSettings` 恢复 `defaultSettings`；写失败在设置页顶部显示原因

### `projectStore`（SQLite 持久化 + 内存编辑层）

- 启动时 `hydrate()`：`list_projects` → 首个项目 → `load_project_cues`；数据库打不开时 `persistence` 为 `unavailable` / `error`，项目页显示原因，不回退示例数据
- 字幕编辑仍先改内存（`past` / `future` 快照上限 50、`cueEditLog` 上限 120），300 ms 后把整份字幕写入 `save_project_cues`；后端在同一事务刷新 `cue_count` / `review_count`
- 切换项目先落盘当前项目，再读取目标项目的字幕；`cuesLoading` 期间列表为空而不是旧数据
- 新建项目通过 `create_project` 真实写入，`addProject` 仍不切换 activeProject
- 仅在 `VITE_DEMO_FIXTURES=true` 时加载示例项目/任务/字幕且完全不读写数据库（`activeProjectId` 为 `p-002`）
- 拆分/合并/插入/删除都会重排 `order`

### `modelStore`（目录元数据 + 真实安装状态）

- 启动 `hydrate()`：`list_model_files` → 只把有 `model_files` 行的变体标为 `installed`；数据库不可用时 `storage` 为 `unavailable` / `error` 并显示原因
- `downloads` 保存后端推送的真实字节进度（`model-download-progress`），前端不做定时器推算
- `downloadVariant` / `cancelVariantDownload` / `uninstallVariant` 调用 Rust 命令，完成后重新 `hydrate()`；取消保留 `.part`，下次自动续传
- 测试记录 `testRuns` 来自 `list_test_runs`（上限 40 条，最新在前）；每条都带 `dataSource`（`inspection` / `engine` / `mock`），没有测量的条目不会写入；「清空」调 `clear_test_runs` 删库里的行

### `systemStore`（内存，不持久化）

- `profile: HardwareProfile | null`、`status: idle | detecting | detected | unavailable | failed`、`error`
- 启动时自动探测一次；工作台与设置页的「重新检测」重跑 `get_hardware_profile`
- 失败时 `profile` 保持 `null`：不缓存上一次的档案，也不填推测值

## 5. 数据流：一次模型测试

```text
ModelLabPage
  └─ useLabRunner.start(request)
       └─ labService.runLabTest(request, callbacks)
            ├─ onProgress(stage) ─────────► 进度条 / 阶段标签
            ├─ onLog(line) ──────────────► 实时日志（自动滚动）
            ├─ 兼容性 → invoke("run_compatibility_test")
            │    └─ 后端逐项体检并写入 test_runs（dataSource: "inspection"）
            └─ 推理 → 抛出 EngineUnavailableError（引擎尚未实现，不写记录）
```

失败语义：

| 条件 | errorSummary |
| --- | --- |
| 兼容性体检（当前唯一会落库的路径） | 文件类检查可能全部通过，但总是以 `Missing runtime dependency: …` 结束，状态 `failed`，指标全为 `null` |
| 变体未安装 | `model_files` 无行 → 「请先下载」，仍然写一条失败记录 |
| 文件被删 / 大小不符 / 量化不符 | 对应检查项失败，原因写到 `errorSummary` 与日志 |
| 运行时不在变体支持列表 | `Runtime mismatch: …` |
| 推理测试 | 立即抛 `EngineUnavailableError`，不写记录 |
| 用户取消 | 抛出 `LabCancelledError`，不写记录 |

取消通过 `AbortController` 传给 `labService`；当前实现没有定时器，因此不会留下僵尸任务。

## 6. 数据流：字幕编辑与导出

```text
EditorPage
  ├─ CueRow（本地草稿，失焦提交）
  │    └─ projectStore.updateCue → past/future 快照 + cueEditLog
  ├─ QualityPanel → analyzeSubtitleQuality(cues)
  └─ ExportModal
       ├─ buildSrt(cues, variant, withBom)
       ├─ 逐个另存：exportService.saveSubtitleFile
       │    ├─ 桌面：save() 选位置 → invoke("write_subtitle_file")
       │    └─ 浏览器预览：downloadTextFile → Blob + <a download>
       └─ 同一目录：exportService.planSubtitleExport → exportSubtitleBatch
            ├─ 桌面：pickDirectory() → invoke("plan_subtitle_export")
            │    → 重名时确认 → invoke("export_subtitles")（暂存 .part 后 rename）
            └─ 浏览器预览：逐个 downloadTextFile（没有目录选择器）
```

时间码解析 `parseTimecode` 支持 `HH:MM:SS,mmm` 与 `MM:SS.mmm`；非法输入回退到 store 原值，不写入坏数据。

### 基础运行环境

```text
SettingsPage · RuntimesPanel
  └─ runtimeStore.install(id)
       └─ runtimeService.installRuntime(id, source) → invoke("install_runtime")
            （source = 设置里的 official / mirror；镜像只换 URL，摘要不看来源）
            └─ runtime_commands::install_archive
                 ├─ downloads::download_to_file（Range 续传 / .part / SHA-256）
                 ├─ 解压到 runtimes/<id>/.staging-<version>（tar.gz 或 zip，拒绝越界条目）
                 ├─ 校验 llama-server / llama-cli 存在 → 0o755
                 └─ rename 成 runtimes/<id>/<version> → runtime_components 行
```

`list_runtimes` 回读记录后还要确认二进制仍在磁盘，才返回 `installed`；记录在而文件没了是 `missing`。浏览器预览没有文件系统，报 `unavailable`。

## 7. 设计系统

- CSS 变量定义在 `src/index.css`，通过 `@theme` 暴露给 Tailwind v4。
- 暗色为默认主题，`document.documentElement.dataset.theme` 切换 `light`/`dark`。
- `--accent-color: #7c6df2`；语义色 good / warn / bad / info。
- 密度通过 `data-density` 调整表格与列表行高。
- `--motion-scale` 在「减少动画」开启时设为 0。
- 字体：系统 UI 字体 + `ui-monospace` 时间码；不使用外部字体请求。

## 8. Tauri 边界

- `src-tauri/src/lib.rs` 注册全部命令：构建信息与设备探测、项目/字幕、设置、模型下载、兼容性体检、字幕导出与运行时安装。运行时安装写在应用数据目录的 `runtimes/`，模型写在用户选的模型目录，两者互不影响。
- `src/services/desktopBridge.ts` 用 `isTauri()` 判定运行环境；浏览器预览返回 `null`，**不会伪造桌面能力**。
- 能力声明 `src-tauri/capabilities/default.json` 授予 `core:default`、`dialog:allow-open`、`dialog:allow-save`；未开放文件系统或 shell 权限，字幕落盘走自己的 `write_subtitle_file` / `export_subtitles` 命令（ADR-023）。
- CSP 暂为 `null`（Phase 1 本地资源）。接入模型下载器前需评估网络权限与 CSP。

## 9. 性能与可维护性约束

- 页面级代码分割尚未启用；当前单个 bundle ≈ 487 KB（gzip 147 KB），接入重型依赖后再按路由懒加载。
- 长列表使用轻量渲染；Phase 2 项目超过千条字幕时引入虚拟滚动。
- 所有动画尊重 `prefers-reduced-motion` 与应用内「减少动画」。
- 新增模型不得硬编码在 UI 中，必须进入 `modelCatalog` 并通过统一 `ModelRecord` 消费。

## 10. 测试策略

| 层级 | Phase 1 手段 | 后续 |
| --- | --- | --- |
| 类型 | `tsc -b` strict | 保持 |
| 构建 | `vite build` | CI |
| 单元 | 尚未引入 | Vitest：SRT、QC、时间码、store reducer |
| 交互 | 浏览器实际点击走查 | Playwright（WebView / 浏览器） |
| 桌面 | `tauri build` 冒烟 | 三平台安装包冒烟 |
| 真实引擎 | 尚未开始 | 固定音频 + 参考文本回归集 |
