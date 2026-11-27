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
| `srt.ts` | SRT 构建与文本下载 | 后续支持 VTT/ASS 时新增同构 builder |

## 3. 数据层 `src/data/`

- `modelCatalog.ts`：7 个模型的完整元数据；`modelById`、`installedBytes` 等纯查询。
- `mockData.ts`：硬件画像、5 个项目、3 个任务、15 条字幕、3 条测试历史、处理活动。
- 约定：任何 Mock 字段需能追溯到「这是演示数据」；不得写死「真实测试通过」。

## 4. 状态层 `src/store/`

### `appStore`
- 持久化键 `koesub.app`。
- 只持久化 `settings` 与 `sidebarCollapsed`。
- Toast 由 `pushToast` 生成自增 ID；`Toaster` 渲染并自动消失。

### `projectStore`
- 选择器 `selectReviewSummary` 统计确认/待校对/无法辨认。
- 历史：`withHistory` 统一压栈；`HISTORY_LIMIT = 50`。
- 编辑日志：`EDIT_LOG_LIMIT = 120`。
- 所有结构性编辑调用 `reorder` 重排 `order`。
- `addProject` 不切换 activeProject（ADR-006）。

### `modelStore`
- 安装状态直接修改嵌套 `variants`，更新 `installed`、`downloadProgress`、`downloadState`。
- 下载模拟使用定时器；`pauseDownload`/`cancelDownload` 必须清理定时器。
- `addTestRun` 头插并限制历史长度。
- 后续替换：下载进度来自 Rust 事件，测试记录来自 SQLite。

## 5. 服务层 `src/services/`

| 文件 | 职责 | 注意 |
| --- | --- | --- |
| `mockLabService.ts` | 模拟兼容性/推理测试，产出 `TestRun` | 失败语义必须保留；所有输出 `dataSource: "mock"` |
| `desktopBridge.ts` | 检测 Tauri 环境并调用 `get_build_info` | 浏览器返回 `null`，不伪造 |

`mockLabService` 使用 `AbortSignal` 支持取消；每个 `wait` 都监听 abort 并清理定时器。

## 6. UI 层

### `components/ui/`
无业务状态。`Button`/`IconButton`、`Badge`/`StatusDot`、`Panel`/`SectionHeading`、`Input`/`Select`/`SearchInput`/`Textarea`/`Field`、`Progress`/`RingProgress`、`Modal`、`Tabs`/`SegmentedControl`/`Switch`、`EmptyState`/`Skeleton`/`KeyHint`、`Toaster`。

### `components/layout/`
- `AppShell`：`Outlet` + 侧边栏 + 顶栏 + 全局命令面板。
- `Sidebar`：导航、存储占用、Mock 引擎状态；可折叠。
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
| `settings` | `SettingsPage` | — |
| `player` | — | `WaveformStrip`、`useMockPlayer` |

### 扩展指引

- **新增页面**：创建 `features/<area>/<Name>Page.tsx` → 在 `app/navigation.ts` 加导航 → 在 `App.tsx` 注册路由 → 更新文档。
- **新增模型**：只改 `data/modelCatalog.ts`，并确保 UI 能处理其 `category` 与兼容性。
- **新增测试指标**：扩展 `TestMetrics`、`mockLabService.buildMetrics`、`LabResultPanel`、`HistoryPanel`、CSV/JSON 导出。
- **接入真实引擎**：新增 `services/engineService.ts`，保持 `runMockLabTest` 签名，将 `dataSource` 改为 `"engine"`；UI 不感知差异。
