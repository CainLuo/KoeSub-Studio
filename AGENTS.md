# AGENTS.md

本文件面向所有接手 KoeSub Studio 的开发者与 AI Agent。

**第 0 步：先读 `CLAUDE.md`（编码行为准则）。** 无论使用哪个工具，先按它的四条准则约束自己：先思考再写码、最小实现、外科式改动、目标可验证。

然后按顺序阅读：

1. `AGENTS.md`（本文件）
2. `docs/PROJECT_SPEC.md`（最高优先级产品与技术规格）
3. `docs/WORK_SPEC.md`（文档驱动开发与代码质量强制规范）
4. `DEVELOPMENT_PLAN.md`
5. `TASKS.md`
6. `DECISIONS.md`
7. 最近修改的 `docs/development/PHASE_*.md`
8. `CHANGELOG.md` 与 `TEST_REPORT.md`
9. `CLAUDE.md`（编码行为准则：先思考、最小改动、可验证目标）

---

## 1. 项目一句话

KoeSub Studio 是一个跨平台、本地优先的 AI 日语双语字幕工作站：日语识别、原文校对、强制对齐、中文翻译、双语字幕编辑与 SRT 导出。

## 2. 当前阶段

**Phase 1 — UI Preview：`NEEDS_REVIEW`（等待人工验收）；Phase 2 — 设备检测与持久化：`NEEDS_REVIEW`（实现完成，等待人工点击验收）；Phase 3 — 模型下载器：`IN_PROGRESS`（代码完成，真实网络拉取未验证）；Phase 4 — 模型测试中心：`IN_PROGRESS`（兼容性体检与 `test_runs` 持久化完成；Qwen3-4B 的 CPU 推理已接入并实测，ASR / 对齐 / VAD 仍无适配器）；基础运行环境：一键安装已完成（llama.cpp `b12843` 与 FFmpeg `n8.1.2-2`，ADR-024 / ADR-026）。**

UI 骨架、设计系统与交互已完成并通过构建。Phase 2 已完成真实设备检测（`get_hardware_profile`）、SQLite 持久化（`src-tauri/src/db/`，项目、字幕、模型安装记录与设置）与原生文件选择（`tauri-plugin-dialog`，ADR-018）。Phase 3 已完成模型下载器（`src-tauri/src/downloads.rs`：Range 续传、SHA-256、原子落盘，ADR-019）。Phase 4 已用用户安装的 llama.cpp 打通 Qwen3-4B 的 CPU 推理：`src-tauri/src/llama.rs` 启动 `llama-server`、加载 GGUF、流式取回文本并实测耗时与内存，`run_inference_test` 只在引擎真正跑完时写入 `dataSource: "engine"` 的记录（ADR-027）；ASR、对齐与 VAD 仍没有引擎。

- 未实现的功能在界面上显示 `NOT_IMPLEMENTED`，并提供真实失败原因。
- 示例数据只存在于 `src/fixtures/`，默认不加载（需显式 `VITE_DEMO_FIXTURES=true`）。
- 在 `PROJECT_AUDIT.md` §6 的 P0 项完成并重新验收前，不得把 Phase 1 标记为 `COMPLETED`。

## 3. 不可违反的规则

### 3.1 数据诚实

- 禁止用 Mock 数据、模拟引擎或不产生真实结果的定时器充当业务状态；未实现的功能显示空状态与 `NOT_IMPLEMENTED`。
- 示例数据只能放在 `src/fixtures/`，默认不加载；`VITE_DEMO_FIXTURES=true` 仅用于界面走查，且必须可见标注。
- 不得虚构模型兼容性、精度、速度、下载进度或校验结果；兼容性只来自当前设备实测，未验证为 `not_tested`。
- 未实现的引擎必须返回真实失败（`engineState === "coming_soon"` → `Missing runtime dependency`），且不产出任何指标或测试记录。
- 未安装模型必须返回 `Missing model file`；运行时与变体不匹配必须返回 `Runtime mismatch`。
- 文件来源或 SHA-256 未核对的变体，`sha256` 记为 `null`，下载保持禁用。
- 硬件信息未检测时显示「未检测」，不得填写型号、内存或加速后端。
- 日志、错误信息不得包含 API Key 等敏感数据。

### 3.2 架构边界

- UI 不直接调用系统能力；统一通过 `src/services/`（未来的 Tauri command 桥）访问。
- 领域类型集中在 `src/domain/types.ts`，UI 与 Rust 契约保持一致。
- 页面只做编排与渲染，业务规则放在 `src/domain/`、`src/services/`、`src/store/`。
- 单个文件不得承担「数据处理 + 业务编排 + 全部 UI」三种职责。
- 新增外部依赖前必须评估体积、跨平台性、维护状态与许可证，并记录到 `DECISIONS.md`。

### 3.3 类型与错误

- TypeScript `strict` 已开启，禁止用 `any` 或大量 `as` 绕过类型系统。
- 不允许空 `catch`、静默吞错或伪造成功状态。
- 用户可见错误必须说明原因与可执行的下一步。
- 注释解释「为什么」，不复述代码。

### 3.4 开发流程

- 每个可独立验收的子任务完成后，立即更新相关文档，不要等阶段结束再补。
- 每次结束工作必须更新 `TASKS.md`（当前阶段、完成到哪里、阻塞、下一次第一件事）。
- 修改已确认的架构或业务规则前，先在 `DECISIONS.md` 记录原因、影响范围与替代方案。
- 不得留下无说明的 TODO / FIXME。
- 不得在未验证的情况下宣称功能完成。

## 4. 常用命令

```bash
npm run dev          # Vite 开发服务器（浏览器 UI 走查）
npm run build        # tsc -b && vite build
npm test             # Vitest + jsdom 跑 src/**/*.test.ts
npm run tauri:dev    # 桌面外壳开发
npm run tauri:build  # 桌面打包
```

修改后最低验证要求：

1. `npx tsc -b` 无错误。
2. `npm run build` 成功。
3. 对应页面在浏览器或桌面壳中实际点击走查，控制台无未捕获错误。
4. 把结果写入 `TEST_REPORT.md`。

## 5. 文件命名与组织

- 页面：`src/features/<area>/<Name>Page.tsx`
- 页面内部子组件：同目录，按能力命名（如 `LabConfigPanel.tsx`、`CueRow.tsx`）
- 共享 UI 原子：`src/components/ui/`
- 领域规则：`src/domain/`
- 状态：`src/store/`
- Mock 数据：`src/fixtures/`（默认不加载）
- 模型目录：`src/data/`
- 纯函数工具：`src/lib/`
- 系统桥接：`src/services/`

## 6. 下一阶段入口

Phase 2 的设备检测（`src-tauri/src/hardware.rs`）、SQLite 持久化（`src-tauri/src/db/`、`projectService`、`projectStore.hydrate`）与原生文件选择（`tauri-plugin-dialog`，仅 `dialog:allow-open`）已完成；Phase 3 的模型下载器（`src-tauri/src/downloads.rs`、`model_commands.rs`、`modelService`、`modelStore.hydrate`）已完成，安装状态以 `model_files` 行为准。schema 变更只能追加迁移文件并记 ADR（ADR-017），新增 Tauri 权限必须显式声明并记 ADR（ADR-012/018），新增依赖需记 ADR（ADR-019）。Phase 4 第一半（兼容性体检、GGUF 头部解析、`test_runs` 持久化与迁移 v2，ADR-022）已完成；Phase 11 的单文件「另存为」（`write_subtitle_file`、`dialog:allow-save`）与批量目录导出（`plan_subtitle_export` / `export_subtitles`，文件名前缀 + 覆盖确认，ADR-023）也已接入。基础运行环境已改为应用内一键安装（`runtimes.rs` 钉住四个平台的归档与实测 SHA-256，`runtime_commands.rs` 下载/校验/解压/记录，ADR-024），并支持官方源 / 国内镜像两种下载源（`downloadSource`，镜像只换传输，ADR-025）；真实网络下两条路径都安装并执行过 `llama-server --version`。FFmpeg `n8.1.2-2` 也已进目录（`shaka-project` 的 GPL-3.0-or-later 静态构建，裸可执行文件，四个平台各 ffmpeg + ffprobe，ADR-026），macOS arm64 经镜像真实安装并跑过 `-version`。推理已按 ADR-027 接通（`llama-server` 子进程 + loopback HTTP，目前只有 Qwen3-4B 的 CPU 路径）；下一步是把纵切接进字幕流水线（批量 cue 翻译、超时与取消，复用同一个进程），或先补 whisper.cpp 运行时与 Kotoba 发布清单再做 ASR，不要先做 ASR 命令行 PoC；音频抽取等 Phase 5。
