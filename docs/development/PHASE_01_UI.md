# PHASE 01 — UI Preview

- 状态：`NEEDS_REVIEW`
- 开始：2026-11-25
- 完成实现：2026-11-26
- 验收方式：用户实际启动应用查看与操作

## 1. 目标

按规格先交付完整 UI、真实数据结构与可交互流程，不开发真实 ASR，不先做 CLI PoC。完成后启动应用供用户查看，再决定进入 Phase 2。

> **修订（2026-11-27）**：原目标包含「Mock 引擎」，与修订后 `docs/PROJECT_SPEC.md` 第 24.1 章冲突，已删除。当前交付为：完整 UI + 真实空状态；未实现能力显示 `NOT_IMPLEMENTED`（见 §9）。

## 2. 完成内容

### 2.1 工程与设计系统

- Tauri 2 + React 19 + TypeScript strict + Vite 7 + Tailwind CSS 4。
- 设计令牌集中在 `src/index.css`：背景、面板、边框、文字、语义色、accent `#7c6df2`、阴影、圆角、动画。
- 暗色默认，浅色可切换；密度 `comfortable/compact`；减少动画。
- 字体不请求外部资源；等宽字体用于时间码与日志。

### 2.2 应用框架

- `AppShell`：侧边栏 + 顶栏 + 内容区 + Toaster + 命令面板。
- `Sidebar`：7 个导航入口、模型存储占用、引擎未接入标识、版本号、折叠。
- `TopBar`：面包屑、「引擎未接入」徽章、搜索入口（⌘K）、新建项目、主题切换、通知。
- `CommandPalette`：页面跳转与常用动作，支持键盘操作。
- 路由：HashRouter，未匹配路径显示 404 页面。

### 2.3 工作台

- 4 个统计卡：进行中任务、待校对字幕、已安装模型、已交付字幕。
- 任务队列：进度、阶段、预计剩余、暂停/续传/取消。
- 当前设备：OS、架构、核心、内存、GPU、加速后端、已安装模型、未检测标识。
- 最近项目、模型状态、最近处理记录。
- Phase 1 顶部提示条，明确「不会启动真实推理」。

### 2.4 项目

- 网格/列表两种布局。
- 搜索项目名、原标题、路径、模型。
- 状态 Tab、排序（最近更新/名称/进度）。
- 新建项目弹窗：媒体路径、音轨检测（`NOT_IMPLEMENTED`，语言/codec/声道/采样率/偏移占位说明）、项目名、原始标题、按文件名自动填名。
- 新建项目写入内存但不切换 activeProject。

### 2.5 模型中心

- 6 个模型，含多量化、许可证、来源、运行时、设备、内存需求；本地翻译模型为 Qwen3-4B GGUF（真实 SHA-256）。
- 分类筛选（全部/ASR/Aligner/VAD/LLM/Translation）、已安装筛选、搜索。
- 下载：开始、暂停、续传、取消；校验阶段；进度条。
- 删除：确认弹窗，只删除已安装变体，并说明不删除共享运行时。
- 详情弹窗：适用平台、架构、运行时、变体列表、兼容性说明、跳转实验室。

### 2.6 模型实验室

- 单模型：兼容性/推理模式；模型、量化、运行时、设备、音频、参考文本、语言、线程、温度。
- 运行时选项根据平台可用性禁用；不可用项显示原因。
- 实时进度、阶段标签、日志（等级/时间/自动滚动/复制）、取消。
- 指标：加载、首 token、总耗时、RTF、峰值内存、音频时长、CER/WER/漏句/重复。
- 结果：识别文本或错误摘要；参考文本对照。
- 多模型对比：仅已安装 ASR，串行执行，表格比较。
- 历史：时间、模型、量化/运行时、音频、状态、指标、单条/全部 JSON 导出、清空。
- 失败语义：Missing model file / Runtime mismatch / Missing runtime dependency。

### 2.7 原文校对中心

- 队列：待校对、无法辨认、已确认、已忽略、全部，带计数。
- 搜索原文、译文、ASR 候选。
- 双模型候选对照：逐字差异高亮、空识别、置信度缺失、差异/一致徽章。
- 最终日语编辑草稿，未保存提示；确认后自动下一条。
- 无法辨认、忽略、撤销/重做、批量确认（可撤销）。
- 虚拟播放器：当前字幕区间 ± padding、播放/暂停、上一条/下一条、回到开头、波形定位。
- 快捷键：Space、J/K、U、⌘↵。
- 字段级修改历史。

### 2.8 字幕编辑器

- 15 条样片字幕；非样片项目显示空状态。
- 内联编辑日语/中文，失焦提交。
- 时间码编辑：支持 `HH:MM:SS,mmm`，非法回退。
- 拆分（播放头必须在内部）、合并下一条、插入、删除。
- 撤销/重做（⌘Z / ⇧⌘Z）、保存（⌘S）、导出（⌘E）。
- 预览画面、波形、播放头、整体时间轴，可点击定位。
- 质量检查：时长、重叠、空文本、长句；点击问题跳转。
- 导出弹窗：日中双语/日语/中文三种 SRT、BOM 开关、预览、质量问题提示。

### 2.9 设置

- 外观：主题、密度、减少动画。
- 存储：模型/缓存目录、占用统计、清理缓存（Phase 2 提示）。
- 推理与内存：线程、内存策略、并发任务、同时加载模型上限、设备提示。
- 本地翻译模型：GGUF 模型选择、安装状态、上下文、温度、超时；明确标注「引擎未接入」。
  - 不提供 API Base URL、API Key 或远程端点（ADR-014）；模型文件由应用下载并校验。
- 隐私：无远程上传通道；仅保留 SRT BOM。
- 关于：版本、平台、硬件、检测时间、更新入口。
- 恢复默认设置（不影响模型与项目）。

### 2.10 Tauri 外壳

- `src-tauri` 标准 Tauri 2 结构：`Cargo.toml`、`build.rs`、`main.rs`、`lib.rs`、`tauri.conf.json`、`capabilities/default.json`。
- `get_build_info` 返回版本、OS、架构、逻辑核数、debug 标记。
- 图标由 `scripts/generate-icon.mjs` 生成并 `tauri icon` 展开。
- macOS 最低 15.0；Windows WebView2 下载式安装。

## 3. 文件清单

### 新增（主要）

- 根目录：`package.json`、`vite.config.ts`、`tsconfig*.json`、`index.html`、`.gitignore`、`scripts/generate-icon.mjs`
- 文档：`AGENTS.md`、`PROJECT_SPEC.md`、`ARCHITECTURE.md`、`DEVELOPMENT_PLAN.md`、`CHANGELOG.md`、`TASKS.md`、`TEST_REPORT.md`、`DECISIONS.md`、`README.md`、本文件、`docs/architecture/*`
- `src/domain/`：`types.ts`、`labels.ts`、`defaultSettings.ts`、`quality.ts`、`srt.ts`
- `src/data/`：`modelCatalog.ts`、`mockData.ts`
- `src/store/`：`appStore.ts`、`projectStore.ts`、`modelStore.ts`
- `src/components/ui/`：`Button`、`Badge`、`Panel`、`Field`、`Progress`、`Modal`、`Tabs`、`EmptyState`、`Toaster`
- `src/components/layout/`：`AppShell`、`Sidebar`、`TopBar`、`CommandPalette`
- `src/components/domain/`：`StatusBadges`
- `src/components/system/`：`ErrorBoundary`
- `src/features/`：dashboard、projects、models、lab、review、editor、settings、player、system 全部页面与子组件
- `src/services/`：`labService.ts`、`systemService.ts`、`desktopBridge.ts`
- `src/lib/`：`format.ts`、`cn.ts`、`download.ts`
- `src-tauri/`：全部外壳文件与图标

### 修改（相对初稿）

- `vite.config.ts`：补 `@` 别名。
- `projectStore.ts`：`addProject` 不切换 activeProject；新增 `cueEditLog`。
- `WaveformStrip.tsx`：时间刻度使用真实 `durationMs`。
- `ModelCenterPage.tsx`：修正 `ModelRecord | null` 类型。
- 多处清理未使用 import。

## 4. 关键实现说明

1. **引擎未接入的可控失败**：`labService.runLabTest` 不生成任何 `TestRun`，直接抛出 `EngineUnavailableError`（见 §9）。
2. **兼容性状态枚举化**：UI 不根据模型名称推断，只读 `ModelVariant.compatibility`。
3. **字幕历史快照**：结构性编辑（拆分/合并/插入/删除）与文本编辑统一走 `past/future`，保证撤销覆盖全部操作。
4. **草稿与 store 分离**：编辑控件本地维护草稿，失焦/确认才提交，避免每次按键产生历史与日志噪音。
5. **平台运行时可用性表**：`platformRuntimeAvailability` 明确当前平台支持范围，避免 UI 提供不可执行的组合。
6. **数据诚实**：未实现能力显示 `NOT_IMPLEMENTED`；示例数据只在 `VITE_DEMO_FIXTURES=true` 时加载并标注 `dataSource: "mock"`；缺失指标保持 `null`。

## 5. 测试与验证

| 项目 | 结果 |
| --- | --- |
| `npx tsc -b` | 通过 |
| `npm run build` | 通过 |
| 7 个页面浏览器走查 | 通过，控制台无错误 |
| 实验室兼容性测试 | 通过，记录从 3 增至 4，日志/指标正常 |
| 校对确认 | 通过，待确认 4 → 3，自动跳到下一条 |
| 编辑器拆分 | 通过，15 → 16 条 |
| SRT 导出 | 通过，生成 3 个文件，双语格式正确 |
| 新建项目 | 通过，项目数 5 → 6，activeProject 未切换 |
| 主题切换与持久化 | 通过，localStorage 写入 `theme: light` |
| `tauri build` | 见 `TEST_REPORT.md` |

## 6. 已知限制

- 无真实音频、视频、推理、翻译。
- 项目/字幕不持久化。
- 无自动化测试。
- 导出为浏览器下载。
- 未做三平台实机验证。

## 7. 验收标准对照

- [x] 所有页面可访问且非静态占位
- [x] 弹窗、筛选、搜索、进度、空/错误状态可交互
- [x] 未实现能力显示 `NOT_IMPLEMENTED`，失败语义真实
- [x] 严格类型与生产构建通过
- [x] 桌面壳可构建启动
- [ ] 用户人工验收

## 8. 下一步

Phase 2：真实设备检测（Rust `get_hardware_profile`）→ SQLite 持久化 → 原生文件选择。详见 `DEVELOPMENT_PLAN.md`。

## 9. 修订记录（2026-11-27，P0 数据诚实纠偏）

依据 `PROJECT_AUDIT.md` §6 的 P0 表，Phase 1 交付中「以 Mock 冒充业务状态」的部分已移除。UI、设计系统、交互与纯函数全部保留。

### 9.1 移除

- `src/data/mockData.ts` → `src/fixtures/demoData.ts`：示例项目/任务/字幕/测试历史改为默认不加载的 fixture（`VITE_DEMO_FIXTURES=true` 才启用）。
- 三个 store 的项目、任务、字幕、测试历史初始值改为空数组。
- `mockLabService.ts` → `labService.ts`：不再用 `Math.random` 生成 RTF/内存/CER/WER/首 token，不再写死识别文本或「依赖检查通过」日志；任何请求都抛出 `Missing runtime dependency`，且不产生测试记录。
- `modelStore` 的 `setInterval` 假下载、假 SHA-256 校验提示与 `pauseDownload`/`resumeDownload`/`cancelDownload` 全部删除；下载按钮禁用并显示 `NOT_IMPLEMENTED`。
- `modelCatalog` 的假 `installed: true`、`downloadState: "paused"/38%`、虚构兼容性结论与截断 SHA-256：`installed` 全部为 `false`，兼容性全部 `not_tested`，未核对来源的 `sha256` 为 `null`（下载禁用）。
- `mockHardware` 删除；`src/services/systemService.ts` 的硬件档案为 `null`，Dashboard/Settings/实验室一律显示「未检测」。
- `platformRuntimeAvailability` 只有 CPU 可用，Metal/MLX/CoreML/ONNX Runtime 标为「未检测」。
- `NewProjectModal` 的假音轨检测（复制样片音轨）与写死的示例文件路径删除，改为 `NOT_IMPLEMENTED` 提示。
- `engineState` 枚举去掉 `"mock"`，只剩 `available` / `coming_soon`。

### 9.2 保留

页面信息架构、设计令牌、UI 原子、领域纯函数、字幕撤销/重做、SRT 导出、设置持久化、失败语义与 `PROJECT_AUDIT.md` §5 的保护清单。

### 9.3 影响

- Phase 1 的验收项中「Mock 可下载/可测试」不再成立，改为「未实现能力显示 `NOT_IMPLEMENTED`」。
- `docs/development/PHASE_01_UI.md` §2、§4、§5 记录的是纠偏前的实现，阅读时以本节为准。
