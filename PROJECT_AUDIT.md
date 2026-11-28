# PROJECT AUDIT

> 审查日期：2026-11-27
> 基准：`docs/PROJECT_SPEC.md`（修订版，第 24 章为强制规范）与 `docs/WORK_SPEC.md`
> 审查方式：通读全部根目录文档、`docs/` 全部文档、`src/` 与 `src-tauri/` 全部源码；执行 `npx tsc -b`、`npm run build`；检查本机工具链与 Rust target。
> 本次未修改任何业务代码。

## 0. 结论摘要

| 项 | 结论 |
| --- | --- |
| 前端 UI | 完整、可交互、构建通过；7 个页面均有真实交互逻辑 |
| 真实后端能力 | 只有 `get_build_info` 一个命令；无 SQLite、无文件访问、无网络、无推理 |
| 数据诚实 | **不满足第 24.1 章**：应用状态由 Mock 项目/字幕/模型/下载/硬件/实验室内核驱动 |
| 模型元数据 | **部分虚构**：假的已安装状态、假的已测量兼容性、截断的 SHA-256、无真实下载地址校验 |
| 外部 LLM/API 依赖 | 无。代码中不存在 fetch、API Key、Base URL 或远程端点 |
| 自动化测试 | 0 个（无 Vitest / Playwright / CI） |
| 文档完整性 | 缺 `PROJECT_AUDIT.md`（本次补齐）与规格第 21 章要求的 5 份文档；3 份文档存在旧要求残留 |
| 阶段判定 | Phase 1 **不能**按新规格记为 `COMPLETED`；应改为「UI 骨架完成 + 状态待真实化」 |

最重要的差距不是「功能还没写」，而是**现在的 Phase 1 恰好是新规格明令禁止的形态**：以 Mock Data 与 Mock Engine 充当业务状态。规格第 24.1 章要求未实现功能显示 `NOT_IMPLEMENTED`，而不是可运行的模拟。

---

## 1. 当前项目进度（逐项、带位置与真实状态）

图例：**真实** = 有真实逻辑与真实数据；**仅 UI** = 界面完整但数据是模拟；**模拟** = 用假数据冒充业务；**未实现**；**未测试**。

### 1.1 工程与设计系统

| 项目 | 状态 | 位置 |
| --- | --- | --- |
| Tauri 2 + React 19 + TS strict + Vite 7 + Tailwind 4 | 真实 | `package.json`、`vite.config.ts`、`tsconfig*.json` |
| 设计令牌、暗/浅主题、密度、减少动画 | 真实 | `src/index.css`、`src/store/appStore.ts` |
| HashRouter 路由、404 页 | 真实 | `src/App.tsx`、`src/app/navigation.ts` |
| ErrorBoundary | 真实 | `src/components/system/ErrorBoundary.tsx` |
| 设置持久化 | 真实 | `src/services/settingsService.ts` + SQLite `settings` 表（ADR-020）；浏览器预览用 `localStorage`，遗留 `llmApiKey` 在读取时丢弃 |
| 命令面板 / Toast / 侧栏 / 顶栏 | 真实 | `src/components/layout/*`、`src/components/ui/Toaster.tsx` |

### 1.2 页面

| 页面 | 状态 | 说明 |
| --- | --- | --- |
| Dashboard | 仅 UI + 模拟 | 统计、任务、硬件全部来自 `src/data/mockData.ts` |
| Projects | 仅 UI + 模拟 | 新建项目的「音轨检测」是 `setTimeout` + 复制 `mockProjects[0].audioTracks`（`NewProjectModal.tsx:45`） |
| Model Center | 仅 UI + 模拟 | 模型目录为静态表；下载是 `setInterval` + `Math.random`；安装状态写死在目录里 |
| Model Test Lab | 仅 UI + 模拟 | `src/services/mockLabService.ts` 用随机数生成 RTF / 内存 / CER / WER / 峰值 |
| Review Center | 仅 UI + 模拟 | 15 条样片字幕，15 条中的双模型差异是人工编造的；播放器是虚拟播放头 |
| Subtitle Editor | 编辑逻辑真实、数据模拟 | 拆分/合并/撤销/重做/时间码/质量检查/SRT 为真实纯函数；字幕来源为 Mock |
| Settings | 真实 | 设置项真实生效并持久化；硬件信息读 `mockHardware` |

### 1.3 领域与纯函数（可直接保留）

- `src/domain/srt.ts`：日/中/双语 SRT 构建、BOM、时间码格式 — **真实**，未测试。
- `src/domain/quality.ts`：时长、重叠、空文本、长句检查 — **真实**，未测试。
- `src/domain/labels.ts`、`src/lib/format.ts`：标签与时间/字节格式化 — **真实**，未测试。
- 3 个 zustand store：设置持久化真实；项目/字幕/模型状态仅在内存。

### 1.4 Rust 后端

- `src-tauri/src/lib.rs`：仅 `get_build_info`（version / osFamily / osName / arch / logicalCores / debug）。
- `Cargo.toml` 依赖仅 `tauri`、`serde`、`serde_json`、`tracing`：**没有 SQLite、没有 HTTP、没有 FFmpeg 绑定、没有 sysinfo、没有推理运行时**。
- 能力声明仅 `core:default`，CSP 为 `null`。

### 1.5 构建与测试

| 检查 | 本次实测结果 |
| --- | --- |
| `npx tsc -b` | 通过，退出码 0 |
| `npm run build` | 通过，退出码 0；`index.js` 483.19 kB（gzip 145.37 kB，含 2.17 MB sourcemap） |
| 单元测试 | 不存在 |
| 端到端测试 | 不存在 |
| CI | 不存在 |
| Windows 构建 | 未做（本机 `rustup target list --installed` 只有 `aarch64-apple-darwin`） |
| FFmpeg / FFprobe | 本机未安装（`which` 无结果） |

---

## 2. 与最新 `PROJECT_SPEC.md` 的差异

### 2.1 符合要求

- 第 2 章平台范围：`tauri.conf.json` 设 `minimumSystemVersion 15.0`，未提供 Intel 目标；Windows WebView2 为下载式安装。
- 第 4.1 章：UI 不直接调用推理代码；目前 UI 也不调用任何真实能力。
- 第 5.2 章 UI 风格：暗色优先、层次清晰、Linear 风格，符合。
- 第 5.4 / 5.5 / 5.7 章的**信息架构**：模型分类、详情字段、实验室布局、测试记录字段均已具备。
- 第 12 / 24.2 章：无远程 LLM、无 API Key、无上传通道。代码中确实不存在。
- 第 14 章 SRT 格式：日语在上、中文在下、共用时间轴、UTF-8、BOM 开关 — 实现正确。
- 第 16.1 章体积：桌面包 4.47 MiB，远低于 30 MB 目标。

### 2.2 明确不符合（按章节）

| 章节 | 要求 | 现状 |
| --- | --- | --- |
| **5.1 / 21.1.5 / 24.1** | 禁止 Mock Data、Mock Engine 冒充业务状态；未实现显示 `NOT_IMPLEMENTED` | 整个应用状态由 Mock 驱动；`mockLabService` 生成假指标；`modelStore` 伪造下载与「SHA256 校验通过」 |
| **5.1 / 24.3** | 页面使用真实系统信息 | 硬件信息读 `mockHardware`（`DashboardPage.tsx:183`、`SettingsPage.tsx:16,195,237,356-359`） |
| **5.3** | Dashboard 显示真实运行任务与模型状态 | 任务来自 `mockJobs`，模型状态来自静态目录 |
| **5.6 A/B** | 兼容性/推理测试必须真实执行，记录真实加载时间与内存 | 全部为随机数；日志里「依赖检查通过：无缺失 DLL / dylib」「GPU 后端可用性检查通过」是未测量的断言 |
| **5.6 C** | CER/WER 必须基于人工校对参考文本计算 | `cer = 0.024 + Math.random()*0.026`（`mockLabService.ts:118`） |
| **5.7** | 测试记录必须保存到项目数据库 | 仅内存数组，刷新即丢 |
| **6 / 7.7** | 兼容性只来自实测；未验证为 `not_tested` | 目录里写了 `supported` / `supported_accelerated` / `experimental` 并附「Metal 推理验证通过」「PyTorch MPS 路线可加载」等从未发生的结论 |
| **8** | 模型下载：断点续传、SHA256 校验、版本管理、删除 | 无任何网络与磁盘代码；SHA-256 多为 `"9f2c…a71d"` 截断值，无法校验 |
| **8** | 模型与引擎分开管理 | 无模型目录、无引擎目录、无磁盘路径概念 |
| **9** | 音轨检测、FFmpeg 提取、VAD 切片 | 未实现；FFmpeg 未安装 |
| **10 / 11** | 多模型独立识别、差异比较、人工校对流水线 | 只有 UI；差异文本为人工编造 |
| **13** | Forced Alignment | 未实现 |
| **15** | SQLite 项目库、断点恢复 | **完全没有**。Phase 1 完成清单要求「SQLite 基础」，实际未落地；项目/字幕只在内存 |
| **19** | 9 类测试音频 + 7 项指标 | 不存在测试音频与参考文本，也无计算代码 |
| **20** | CSP 与日志隐私 | `csp: null`；日志尚未落盘（下载器实现时必须避免记录完整模型路径） |
| **21** | 必须创建 `docs/ARCHITECTURE.md`、`docs/UI_SPEC.md`、`docs/MODEL_COMPATIBILITY.md`、`docs/PLATFORM_SUPPORT.md`、`docs/ROADMAP.md`、`docs/TECHNICAL_RISKS.md` | 全部缺失（现有的是根 `ARCHITECTURE.md` 与 `docs/architecture/*`，未在规格要求的位置） |
| **24.4** | 可测试性、单元/集成测试、不得堆积逻辑到单页 | 无测试、无 lint、单文件最大 567 行 |
| **24.5 / 24.8** | 根 `PROJECT_SPEC.md` 保持与修订同步；冲突必须消除而非说明 | 根文件只是 53 行索引（ADR-010），与「保持完整内容同步」冲突，尚未消除 |
| **17 Phase 1 验收** | macOS ARM64 与 Windows x64 都能启动完整 UI；Windows ARM64 建立构建目标 | 仅在本机 macOS 验证；无 Windows target、无 CI |

### 2.3 尚未实现（属后续 Phase，但需在此明确记账）

FFmpeg/FFprobe、VAD、ASR、对齐、本地 llama.cpp 翻译、真实播放器与波形、引擎 Adapter trait、任务调度与断点恢复、三平台打包与签名。（原生文件/目录对话框已于 2026-11-28 实现，ADR-018；模型下载器已于 2026-11-28 实现，ADR-019。）

---

## 3. 假数据、假状态与外部依赖清单

### 3.1 假数据 / 假状态（文件级）

| 文件:位置 | 内容 | 违反条款 |
| --- | --- | --- |
| `src/data/mockData.ts:14` | `mockHardware`：OS 版本、CPU 型号、内存、GPU 全部写死 | 24.1、21.1.5 |
| `src/data/mockData.ts:27` | `mockProjects`：5 个项目（含虚构视频路径、时长、音轨） | 24.1 |
| `src/data/mockData.ts:188` | `mockJobs`：3 个「正在运行」的后台任务 | 24.1、5.3 |
| `src/data/mockData.ts:228` | `mockCues`：15 条样片字幕与双模型候选 | 24.1、11 |
| `src/data/mockData.ts:461` | `mockTestRuns`：3 条历史测试记录（带假 CER/RTF/内存） | 5.7、24.1 |
| `src/data/modelCatalog.ts`（多处） | `installed: true` 但磁盘上没有任何文件 | 8、24.1 |
| `src/data/modelCatalog.ts:151-153` | `qwen3-0.6B` 预置「暂停在 38%」的下载状态 | 24.1（禁止伪造下载进度） |
| `src/data/modelCatalog.ts`（9 处） | `sha256` 为 `"9f2c…a71d"` 类截断值 | 8（无法校验） |
| `src/data/modelCatalog.ts:44-53, 150-155, 231-241` | `compatibility: supported_accelerated / supported / experimental` 加「Metal 推理验证通过」等备注 | 6、7.7、24.1（虚构实测） |
| `src/services/mockLabService.ts` 全文 | 随机 RTF、峰值内存、首 token、CER/WER、漏句率；固定 60 s 音频；模型「成功文本」写死 | 5.6、24.1 |
| `src/services/mockLabService.ts:203-206` | 日志断言「依赖检查通过：无缺失 DLL / dylib」「GPU 后端可用性检查通过」 | 24.1 |
| `src/store/modelStore.ts:70-110` | `setInterval` + `Math.random` 伪造下载；完成后提示「通过 SHA256 校验（模拟流程）」并把 `installed` 置为 true | 8、24.1 |
| `src/features/lab/labConfig.ts:20-35` | `platformRuntimeAvailability` 硬编码 Metal/MLX/CoreML/ONNX 可用，未探测 | 24.1、6 |
| `src/features/lab/labConfig.ts:71,85,93,97` | 线程数与设备标签取自 `mockHardware` | 24.1 |
| `src/features/player/useMockPlayer.ts` | 虚拟播放头，不发声 | 14（UI 阶段可接受，但须标 NOT_IMPLEMENTED） |
| `src/features/player/WaveformStrip.tsx` | 几何生成的假波形 | 同上 |
| `src/features/projects/NewProjectModal.tsx:45-47` | 假音轨检测（复制样片项目的音轨） | 9.1、24.1 |
| `src/features/dashboard/DashboardPage.tsx:114,183` | 页面提示与硬件卡基于 Mock | 5.3 |
| `src/features/settings/SettingsPage.tsx:16,195,237,356-359` | 硬件与内存提示基于 Mock | 24.3 |
| `src/domain/types.ts:88` | `engineState: "mock"` 是一等状态 | 24.1（应为 `available` / `coming_soon`） |

### 3.2 虚构或不可核对的模型元数据

- `kotoba-whisper-v2.2`：`ggml-model-fp16.bin` / `-q8_0.bin` / `-q5_1.bin` 三个文件名与 `resolve/main` 地址不可核对；该仓库发布的是 PyTorch 权重，ggml 转换产物并不在这些路径下。
- `Qwen3-ASR-1.7B` / `0.6B`：`model-int8.safetensors`、`model-int4.safetensors`、精确 `sizeBytes` 与截断 `sha256` 均无来源。
- `Qwen3-ForcedAligner-0.6B`：同样无可核对文件清单与哈希。
- `Silero VAD`：`github.com/.../raw/master/...` 路径已变更（默认分支不再是 `master`），且 `sha256` 截断。
- 唯一有真实来源的是 `Qwen3-4B-Q4_K_M.gguf`（2,497,280,256 字节 + 完整 LFS SHA-256），且已如实标为 `not_tested`。

### 3.3 外部 LLM / API 依赖

**不存在。** 全仓库 `src` 与 `src-tauri` 中无 `fetch`、无 `OpenAI`、无 `Ollama`、无 `apiKey`、无 `baseUrl`（仅 `appStore.ts:57-84` 有清理旧字段的迁移代码）。这一点符合 ADR-014 与第 12 章。

### 3.4 文档中的旧要求残留

| 文件 | 残留 |
| --- | --- |
| `AGENTS.md` §2 | 「Phase 1 — UI Preview：`COMPLETED`」与第 24 章「未达验收不得 COMPLETED」及 `TASKS.md` 的 `NEEDS_REVIEW` 矛盾；同一文件又写「所有 Mock 数据必须标注」，等于承认 Mock，与 24.1 冲突 |
| `docs/architecture/MODEL_COMPATIBILITY.md` §5 | 写「macOS：…远程 API 可用」，远程 API 已被 ADR-014 删除，代码中也不存在该后端 |
| `docs/architecture/MODEL_COMPATIBILITY.md` §3 | 表格把 Mock 兼容性当成「示例变体」，未标明这些结论全部为虚构 |
| `PROJECT_SPEC.md`（根） | 索引式摘要，与 24.5「保持本文件内容与修订同步」冲突 |
| `README.md` §1 | 把 Mock 能力写进「现阶段能做什么」表格，语气上像是已完成能力 |
| `docs/development/PHASE_01_UI.md` §1 | 目标写「可交互流程与 Mock 引擎」，与新规格的「禁止 Mock Engine」冲突 |
| `TEST_REPORT.md` §5 | 记录的是 Mock 失败语义验证，不能作为任何真实能力证据（文中已说明，仍易被误读） |

---

## 4. 代码质量问题（第 24.4 章）

1. **页面职责过重**：`ReviewPage.tsx` 567 行、`EditorPage.tsx` 417 行、`SettingsPage.tsx` 406 行、`ProjectsPage.tsx` 345 行，把布局、状态编排、快捷键、纯计算混在一个文件。
2. **业务逻辑散落三处**：实验室的可用性判断在 `features/lab/labConfig.ts`、执行在 `services/mockLabService.ts`、记录在 `store/modelStore.ts`；`projectStore.ts`（340 行）同时管理项目、字幕结构、撤销栈、批量确认。
3. **模拟与真实代码没有物理隔离**：Mock 数据与真实领域类型同处 `src/data` 与 `src/services`，替换真实实现时无法一键关掉 Mock。规格要求 fixture 与正式状态隔离。
4. **类型断言**：8 处 `as`（`ProjectsPage.tsx:169,196`、`LabConfigPanel.tsx:161,172`、`ModelLabPage.tsx:91`、`ModelCenterPage.tsx:211` 为 `<select>` 值收窄，风险低；`ReviewPage.tsx:92`、`EditorPage.tsx:117` 为事件目标断言）。无一 `any`，无 `@ts-ignore`。
5. **无自动化质量门禁**：无 lint（`lint` 脚本已删除）、无测试、无 CI，规格 24.4 要求的可测试性无从验证。
6. **没有共享契约生成**：`domain/types.ts` 手写镜像 Rust 结构，只有 `BuildInfo` 一处真实对应；后续命令增多会出现漂移（规格 4.2 的 `AsrEngine` trait 完全没有）。
7. **无错误分级**：前端错误只有字符串 `errorSummary`；规格要求结构化错误码与可执行下一步。
8. **Tauri 安全配置未就绪**：`csp: null`，能力为 `core:default` + `dialog:allow-open`（仅文件/目录打开，ADR-018）；一旦实现下载器与文件写入必须同步收紧（ADR-012 已预留说明）。

---

## 5. 已完成工作的保护清单（不得重写或删除）

1. **设计系统**：`src/index.css` 全部令牌、主题切换、密度、减少动画。
2. **UI 原子组件**：`src/components/ui/*`（Button、Badge、Panel、Field、Progress、Modal、Tabs、EmptyState、Toaster）与 `src/components/domain/StatusBadges.tsx`。
3. **应用框架**：`AppShell`、`Sidebar`、`TopBar`、`CommandPalette`、`ErrorBoundary`、HashRouter 路由与 404。
4. **7 个页面的信息架构与交互**：布局、筛选、搜索、弹窗、快捷键、表格/卡片组织方式全部保留，只替换数据来源与状态语义。
5. **领域纯函数**：`domain/srt.ts`、`domain/quality.ts`、`domain/labels.ts`、`domain/defaultSettings.ts`、`lib/format.ts`、`lib/cn.ts`、`lib/download.ts`。
6. **store 结构**：三域拆分、`persist` 只持久化设置的策略、字幕快照式撤销（ADR-007）、`addProject` 不切换 activeProject（ADR-006）。
7. **设置页与隐私结论**：无 API Key、无远程端点、旧快照清理逻辑、SRT BOM 选项。
8. **Tauri 外壳**：`tauri.conf.json`（含 macOS 15 最低版本、Windows WebView2 策略）、`get_build_info`、图标与构建脚本、`desktopBridge.ts` 的「浏览器返回 null、不伪造桌面能力」。
9. **失败语义**：`Missing model file` / `Runtime mismatch` / `Missing runtime dependency` 三态与 `LabCancelledError` 语义，Phase 4 直接复用。
10. **文档骨架**：`ARCHITECTURE.md`、`DECISIONS.md` 的 ADR-001…014、`docs/development/PHASE_*` 的 12 个阶段骨架。

---

## 6. 纠偏方案（按优先级）

### P0 — 数据诚实（必须先做，否则任何后续开发都建立在假状态上）

> **执行状态：2026-11-27 已完成。** 下表逐项落地，UI 与纯函数按 §5 保护清单保留；验证结果见 `TEST_REPORT.md` §9，变更明细见 `CHANGELOG.md` 与 `docs/development/PHASE_01_UI.md` §9。

| 动作 | 文件 | 预期结果 |
| --- | --- | --- |
| 把 Mock 数据搬进隔离目录（如 `src/fixtures/`），并加一个默认关闭的显式开关；正式 store 初始为空数组 | `src/data/mockData.ts`、`src/store/*` | 应用启动后是真实空状态，而不是 5 个假项目、3 个假任务 |
| 模型目录改为真实来源：删除所有假 `installed`、假 `downloadProgress`、假兼容性结论；截断哈希条目一律标「来源待验证」并禁用下载 | `src/data/modelCatalog.ts` | 只剩 Qwen3-4B 可下载；其余显示 `NOT_TESTED` / 待验证 |
| `mockLabService` 改名为 `notImplementedLabService`：只返回结构化 `Missing runtime dependency`，不生成任何指标 | `src/services/mockLabService.ts`、`useLabRunner.ts`、`ComparePanel.tsx` | 实验室点击运行会真实失败，UI 显示原因与下一步 |
| 删除 `modelStore` 的假下载定时器，下载按钮在 `download_model` 命令实现前禁用并显示 `NOT_IMPLEMENTED` | `src/store/modelStore.ts`、`ModelCard.tsx`、`ModelDetailModal.tsx` | 不再产生假进度与假校验提示 |
| 硬件信息改为真实检测或显式未知；`platformRuntimeAvailability` 由检测结果驱动 | `DashboardPage.tsx`、`SettingsPage.tsx`、`labConfig.ts`、`HardwarePanel.tsx` | 未检测时显示「未检测」，不显示 M1 Pro / Metal 可用（P0 先置 `null`；真实检测于 2026-11-27 由 `get_hardware_profile` 完成，见 ADR-016） |
| 新建项目的音轨检测显式禁用，提示 Phase 5 接入 | `NewProjectModal.tsx` | 不再复制样片音轨 |
| `engineState` 去掉 `"mock"` | `domain/types.ts` | 与新规格一致 |

### P1 — 文档补齐与冲突消除（部分完成：2026-11-27 已消除冲突，6 份文档仍缺）

1. 新建 `docs/ARCHITECTURE.md`、`docs/UI_SPEC.md`、`docs/MODEL_COMPATIBILITY.md`、`docs/PLATFORM_SUPPORT.md`、`docs/ROADMAP.md`、`docs/TECHNICAL_RISKS.md`（或把现有 `docs/architecture/*` 迁移并更新引用）。
2. 修正 `AGENTS.md` 的阶段状态与 Mock 表述；修正 `README.md`「现阶段能做什么」表；修正 `PHASE_01_UI.md` 目标段。
3. 删除 `docs/architecture/MODEL_COMPATIBILITY.md` 中「远程 API 可用」与所有把 Mock 兼容性当结论的表述。
4. 就根 `PROJECT_SPEC.md` 与 24.5 的冲突给出结论（复制全文或修订 24.5 并记录 ADR），不能只是「以 docs 为准」。

### P2 — Phase 2 真实能力（按 ADR-014 与 TASKS 既定顺序）

1. `get_hardware_profile`：`sysinfo` + 平台 GPU 探测，返回 `dataSource: "detected"`。**2026-11-27 已完成**（`src-tauri/src/hardware.rs`，验证见 `TEST_REPORT.md` §10）。
2. SQLite：schema（projects / cues / settings / test_runs / model_files）、迁移、`projectStore` 持久化替换。**2026-11-28 已完成**（`src-tauri/src/db/`，ADR-017，验证见 `TEST_REPORT.md` §11）；`settings` / `test_runs` / `model_files` 表已建、命令待 Phase 3–4。
3. 模型下载器：`download_model` / `cancel_download`，流式写 `.part`、Range 续传、SHA-256 校验失败删除临时文件、真实进度事件。
4. llama.cpp 运行时纵切：一条字幕的真实翻译，缺失时返回 `Missing runtime dependency`。
5. 引擎 Adapter trait 与结构化 `EngineError`，先落地 `whisper.cpp`。

### P3 — 质量门禁与平台

1. 引入 Vitest，先覆盖 `srt.ts`、`quality.ts`、`format.ts`、`projectStore` 撤销栈（纯函数，无需新运行时）。
2. 恢复 lint（或接入 ESLint + Prettier），并加 CI：`tsc -b` + `vite build` + `vitest`。
3. 增加 `x86_64-pc-windows-msvc`、`aarch64-pc-windows-msvc` 构建目标与 Windows 实机冒烟。
4. 拆分 `ReviewPage` / `EditorPage` / `SettingsPage` / `projectStore`，把快捷键、纯计算、渲染分离。

---

## 7. 未验证 / 无法验证项（如实记录）

- 本次未启动应用做人工走查（`TEST_REPORT.md` 的走查记录来自上一批次，未在本次复现）。
- 所有 `downloadUrl` 均未发起网络请求验证，因此对「文件是否存在」只作静态判断。
- 未在 Windows x64 / ARM64 上构建或运行。
- `tauri build` 本次未重跑（上次记录：4.47 MiB）。本次只验证了 `tsc -b` 与 `vite build`。
