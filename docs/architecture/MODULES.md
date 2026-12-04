# MODULES

本文件说明各模块职责、依赖方向与扩展点。目录总览见根目录 `ARCHITECTURE.md`。

## 1. 依赖规则

```text
features ─► store ─► domain
   │          │        ▲
   ├─► services ───────┘
   ├─► components/ui
   └─► lib
```

- 禁止 feature 之间相互 import；共享内容下沉。
- 禁止 `domain` import React 或 store。
- 禁止 `components/ui` import 业务 store。
- 禁止 UI 直接调用 `invoke`；统一经由 `services`。

## 2. 领域层 `src/domain/`

| 文件 | 职责 | 扩展点 |
| --- | --- | --- |
| `types.ts` | 全部领域类型与未来 Rust 契约 | 新增字段时同步 `src-tauri` 序列化结构 |
| `labels.ts` | 中文标签、Tone 映射、状态文案 | 新枚举值必须在此补齐 |
| `defaultSettings.ts` | 默认设置 | 新设置项需同时更新类型与设置页 |
| `quality.ts` | 字幕 QC：时长、重叠、空文本、长句 | 规则阈值集中为常量 |
| `srt.ts` | SRT / 纯文本构建、变体与格式文件名、浏览器下载 | 新格式在此选文件名；线尾由 `subtitleText.ts` 重写 |
| `subtitleText.ts` | 两侧文本拼接与 LF/CRLF 重写（先归一化，幂等） | 新增变体先在此定义 `SubtitleVariant` 与 `cueText` |
| `ass.ts` | ASS v4.00+ 脚本：Default 样式、`\N` 换行、花括号中和、centisecond 时刻 | 新增样式 / 标题属于产品决策，先记 `DECISIONS.md` |
| `timeline.ts` | 字幕开始/结束时间校验（`readCueTiming`） | 新增时间格式先在 `lib/format.ts` 的 `parseTimecode` 支持 |
| `exportReport.ts` | 导出报告：条数、缺语言、时间轴无效与重叠统计 | 新增质量项同时在 `TEST_REPORT.md` 口径说明 |
| `exportPlan.ts` | 导出文件计划与重名检测（纯函数，不写盘） | 新增保存方式或命名规则先在此加分支 |
| `importSubtitles.ts` | SRT / ASS 读入：按 `[Events]` 的 `Format:` 取列、双语拆分、坏块计数 | 新格式先在此返回 `ParseOutcome`，不要在组件里解析；读不出的块只计数，不修 |
| `downloadSource.ts` | 官方源 / 国内镜像的标签与模型 URL 改写（仅 `huggingface.co` → `hf-mirror.com`） | 新增镜像先实测可用性且确认是同一份 SHA-256，再在此加映射（ADR-025） |

## 3. 数据层 `src/data/`

- `modelCatalog.ts`：6 个模型的元数据；`modelById`、`installedBytes` 等纯查询。所有变体 `installed: false`、`compatibility: "not_tested"`，来源未核对的 `sha256` 为 `null`。
- `src/fixtures/demoData.ts`：示例项目/任务/字幕/测试历史，仅在 `VITE_DEMO_FIXTURES=true` 时被 store 读取。
- 约定：示例字段必须能追溯到「这是演示数据」；不得写死「真实测试通过」、安装状态或下载进度。

## 4. 状态层 `src/store/`

### `appStore`
- 持久化键 `koesub.app`。
- 只持久化 `settings` 与 `sidebarCollapsed`。
- Toast 由 `pushToast` 生成自增 ID；`Toaster` 渲染并自动消失。

### `projectStore`
- 启动 `hydrate()` 读取 SQLite 项目与字幕；`persistence` 为 `loading / ready / unavailable / error`，`persistenceError` 保存真实失败原因（ADR-017）。
- 选择器 `selectReviewSummary` 统计确认/待校对/无法辨认。
- 历史：`withHistory` 统一压栈；`HISTORY_LIMIT = 50`。
- 编辑日志：`EDIT_LOG_LIMIT = 120`。
- 所有结构性编辑调用 `reorder` 重排 `order`。
- 订阅器检测 `cues` 引用变化，300 ms 合并后调用 `saveProjectCues`；快照在排队时捕获，切换项目不会串写。
- `addProject` 不切换 activeProject（ADR-006）。
- `removeProject` 调 `delete_project`（软删除）后把项目放进本地 `trash`；`restoreProject` 先 `restore_project`，再 `refreshProjects` + `loadTrash` 重新读库。
- `importSubtitleCues` 写完后重读字幕与项目列表，界面显示的是库里存的东西，而不是刚解析的数组（ADR-035）。

### `runtimeStore`
- 安装时从 `appStore.settings.downloadSource` 取下载源并传给后端；镜像只换传输，摘要仍由后端校验（ADR-025）。
- 运行时安装状态：`hydrate()` 调 `list_runtimes`，`status` 为 `idle / loading / ready / unavailable / failed`；浏览器预览直接 `unavailable`，不发命令。
- 一个组件可以有多个文件（FFmpeg 的 `ffmpeg` + `ffprobe`）：`RuntimeAsset.files` 逐个下载校验，`ArchiveKind::Raw` 直接落盘改名，安装记录仍是一行，`sha256` 是全部摘要的拼接（ADR-026）。
- `install(id)` 先订阅 `runtime-install-progress`，再调 `install_runtime`；进度只来自后端事件，安装结束不论成败都取消订阅。
- 取消写「已取消，可继续」，真错误写后端原文；两者都不把条目改成 `installed`。
- 官方源真实失败时置 `mirrorFallbacks[id]` 并提供 `retryWithMirror`（切源 + 重试）；取消不置位。
- `remove(id)` 只在后端确认删除后改为 `not_installed`（ADR-024）。

### `modelStore`
- 模型目录 + 真实安装状态：`hydrate()` 调用 `list_model_files`，只有存在 `model_files` 行的变体才 `installed: true`（ADR-019）。
- `downloads` 保存 `model-download-progress` 推送的真实字节进度；没有下载定时器或推算进度。
- `downloadVariantViaMirror` 只做两件事：把 `downloadSource` 改为 `mirror`，再跑一次同一变体的下载；官方源真实失败的界面才显示这个入口。
- `downloadVariant` / `cancelVariantDownload` / `uninstallVariant` 走 Rust 命令并重新 hydrate；`storage` 区分 `loading / ready / unavailable / error`。
- `addTestRun` 头插并限制历史长度；没有测量结果的运行不得写入。
- `hydrate()` 同时读 `list_test_runs`；`clearTestRuns()` 调 `clear_test_runs` 删库里的行，不是只清内存。

## 5. 服务层 `src/services/`

| 文件 | 职责 | 注意 |
| --- | --- | --- |
| `labService.ts` | 兼容性体检调 `run_compatibility_test`（真实文件检查）；推理仍是占位，抛 `EngineUnavailableError` | 不得伪造任何推理指标；体检记录标 `inspection` |
| `exportService.ts` | 桌面弹保存对话框并调 `write_subtitle_file`；批量导出先 `plan_subtitle_export` 再 `export_subtitles`；浏览器回退下载 | 取消不写文件；保存对话框的过滤按文件扩展名（`.srt` / `.ass` / `.txt`）选；格式/编码已在 domain 里定下；覆盖确认由界面先问、后端再独立拒绝一次（ADR-027） |
| `runtimeService.ts` | 运行时目录与安装：`list_runtimes`、`install_runtime`、`cancel_runtime_install`、`remove_runtime` 与 `runtime-install-progress` 事件 | 浏览器抛 `RuntimeServiceUnavailableError`；`cancelled` 与 `failed` 用 `kind` 区分，不靠消息文本；不推算进度（ADR-024） |
| `systemService.ts` | 调用 `get_hardware_profile` 并映射契约；浏览器内抛 `HardwareProbeUnavailableError`；另导出 WebView 报告的逻辑核心数 | 不得填写型号、内存、GPU 或加速后端；未报告字段保持 `null` |
| `projectService.ts` | 项目与字幕的 SQLite 命令桥：`list_projects`、`create_project`、`delete_project`（软删除）、`rename_project`、`list_deleted_projects`、`restore_project`、`load_project_cues`、`save_project_cues`、`read_subtitle_file`、`import_project_cues` | 浏览器内抛 `PersistenceUnavailableError`，不假装已保存（ADR-027） |
| `settingsService.ts` | 设置快照的持久化：桌面走 `load_settings` / `save_settings`，浏览器预览走 `localStorage` | 只保留当前 `AppSettings` 认识的键；空快照返回空对象，不拿默认值冒充已保存（ADR-020） |
| `modelService.ts` | 模型命令桥：`download_model`、`cancel_download`、`list_model_files`、`remove_model_files` 与 `model-download-progress` 事件 | 浏览器内抛 `ModelServiceUnavailableError`；进度只来自后端事件，不推算 |
| `dialogService.ts` | 原生文件/目录选择：`pickMediaFile`（视频/音频过滤）、`pickSubtitleFile`（`.srt` / `.ass` / `.ssa`）、`pickDirectory`、`canPickFiles` | 只返回路径，不读取或复制文件；取消返回 `null`，浏览器内抛 `FilePickerUnavailableError`；权限仅 `dialog:allow-open`（ADR-018） |
| `mediaService.ts` | 调用 `inspect_media_path` 校验路径存在且为文件 | 浏览器内抛 `MediaProbeUnavailableError`；`exists` / `isFile` 直接来自 `fs::metadata`，不推测 |
| `desktopBridge.ts` | 检测 Tauri 环境并调用 `get_build_info` | 浏览器返回 `null`，不伪造 |

`labService` 接收 `AbortSignal`，当前实现没有异步等待，取消会抛 `LabCancelledError`。

## 6. UI 层

### `components/ui/`
无业务状态。`Button`/`IconButton`、`Badge`/`StatusDot`、`Panel`/`SectionHeading`、`Input`/`Select`/`SearchInput`/`Textarea`/`Field`、`Progress`/`RingProgress`、`Modal`、`Tabs`/`SegmentedControl`/`Switch`、`EmptyState`/`Skeleton`/`KeyHint`、`Toaster`。

### `components/layout/`
- `AppShell`：`Outlet` + 侧边栏 + 顶栏 + 全局命令面板。
- `Sidebar`：导航、模型存储占用、引擎未接入状态；可折叠。
- `TopBar`：面包屑、搜索入口、新建项目、主题/通知。
- `CommandPalette`：`⌘K`，页面跳转与常用动作。

### `components/domain/`
`CompatibilityBadge`、`ProjectStatusBadge`、`CueStatusBadge`：所有状态呈现的唯一入口。

### `components/system/`
`ErrorBoundary`：捕获渲染异常，显示错误摘要与重新加载，堆栈仅输出到控制台。

## 7. 功能模块 `src/features/`

| 模块 | 页面 | 私有组件 |
| --- | --- | --- |
| `dashboard` | `DashboardPage` | `StatCard`、`JobCard`、`HardwarePanel` |
| `projects` | `ProjectsPage` | `NewProjectModal` |
| `models` | `ModelCenterPage` | `ModelCard`、`ModelDetailModal` |
| `lab` | `ModelLabPage` | `LabConfigPanel`、`LabResultPanel`、`ComparePanel`、`HistoryPanel`、`useLabRunner`、`labConfig` |
| `review` | `ReviewPage` | `AsrCompare` |
| `editor` | `EditorPage` | `CueRow`、`QualityPanel`、`ExportModal` |
| `settings` | `SettingsPage` | `RuntimesPanel` |
| `player` | — | `WaveformStrip`、`useMockPlayer` |

### 扩展指引

- **新增页面**：创建 `features/<area>/<Name>Page.tsx` → 在 `app/navigation.ts` 加导航 → 在 `App.tsx` 注册路由 → 更新文档。
- **新增模型**：只改 `data/modelCatalog.ts`，并确保 UI 能处理其 `category` 与兼容性。
- **新增测试指标**：扩展 `TestMetrics`、真实 runner 的指标计算、`LabResultPanel`、`HistoryPanel`、CSV/JSON 导出。
- **接入真实引擎**：新增 `services/engineService.ts`，保持 `runLabTest` 签名，解析为带实测指标的 `TestRun`（`dataSource: "engine"`）；UI 不感知差异。
