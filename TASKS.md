# TASKS

> 更新时间：2026-11-28
> 当前阶段：**Phase 3 — 模型管理器后端（下载 / SHA-256 / 续传 / 卸载已完成）**
> 阶段状态：**IN_PROGRESS**（Phase 2 实现完整待人工验收；Phase 3 代码与本地测试完成，真实网络拉取未验证）

## 0. 最新结论（2026-11-27 合规审查）

已按 `docs/WORK_SPEC.md` 完成审查，报告见根目录 `PROJECT_AUDIT.md`。要点：

- 构建与类型检查仍通过（`tsc -b` 退出码 0，`vite build` 退出码 0）。
- 真实后端只有 `get_build_info`；**无 SQLite**（Phase 1 完成清单要求「SQLite 基础」）。
- 应用状态由 Mock 驱动，新规格第 24.1/21.1.5 章明确禁止；模型目录存在假安装状态、假兼容性结论与截断 SHA-256。
- 无外部 LLM/API 依赖，这点符合 ADR-014。
- 缺 `docs/UI_SPEC.md`、`docs/PLATFORM_SUPPORT.md`、`docs/ROADMAP.md`、`docs/TECHNICAL_RISKS.md`、`docs/ARCHITECTURE.md`、`docs/MODEL_COMPATIBILITY.md`；`AGENTS.md`、`README.md`、`MODEL_COMPATIBILITY.md` 有旧要求残留。
- Phase 1 在 Mock 清除前不应标记 `COMPLETED`。

### 0.1 P0 执行结果（2026-11-27）

- 示例数据移入 `src/fixtures/`，默认不加载；store 初始为空数组。
- 模型目录：`installed` 全部 `false`，兼容性全部 `not_tested`，未核对来源的 `sha256` 为 `null`（下载禁用）。
- `labService` 只抛 `Missing runtime dependency`，不生成指标与测试记录；假下载定时器与假校验提示删除。
- 硬件档案为 `null`，所有界面显示「未检测」；Metal/MLX/CoreML 不再声称可用。
- 文档冲突已按 WORK_SPEC 第五节消除：`AGENTS.md`、`README.md`、`MODEL_COMPATIBILITY.md`、`PHASE_01_UI.md`、根 `PROJECT_SPEC.md` 与规格 24.5 / ADR-015。
- 验证：`npx tsc -b` 退出码 0；`npm run build` 退出码 0（459.89 kB / gzip 138.46 kB）。
- 浏览器走查（详见 `TEST_REPORT.md` §9.4）发现并修复 5 处：项目页无项目空态文案、模型中心写死的「可用运行时」与旧「演示数据」横幅、实验室失败却显示 100% 进度、Dashboard 最近项目空表。修复后 `tsc -b` / `build` 均退出码 0（460.42 kB / gzip 138.54 kB）。

### 0.2 设备检测落地（2026-11-27，Phase 2 首项）

- Rust `get_hardware_profile`（`src-tauri/src/hardware.rs`）：`sysinfo` + macOS `system_profiler` / Windows CIM 探测 GPU；本机实测 macOS 27.2.1 · Apple M2 Pro · 12 核 · 16 GB · GPU Apple M2 Pro · Metal（平台能力）。
- 前端：`systemService` 映射契约，`systemStore` 管理 `idle/detecting/detected/unavailable/failed`，启动自动探测一次，工作台与设置页可重新检测。
- 浏览器预览不可探测：显示「无法检测」与原因，`profile` 保持 `null`，不回退任何推测值。
- 验证：`cargo test --lib` 4 passed；`tsc -b` / `npm run build` 退出码 0；`npm run tauri:dev` 日志确认前端真实调用了该命令。详见 `TEST_REPORT.md` §10。

### 0.3 SQLite 持久化落地（2026-11-28，Phase 2 第二项）

- `src-tauri/src/db/`：`rusqlite` 0.40.2（`bundled`）+ 版本化迁移（`schema_migrations`）；v1 建 `projects` / `cues` / `settings` / `test_runs` / `model_files` 五表。数据库位于 `app_data_dir()/koesub.sqlite3`，WAL + `synchronous = NORMAL`。
- 命令：`list_projects`、`create_project`、`load_project_cues`、`save_project_cues`（字幕整表替换与 `cue_count` / `review_count` 同事务）。
- 前端：`src/services/projectService.ts` 桥接；`projectStore.hydrate()` 启动加载，字幕编辑 300 ms 合并写入；`persistence` 区分 `loading / ready / unavailable / error`，项目页显示真实原因。
- 迁移设计、JSON 列与迁移规则记入 `DECISIONS.md` ADR-017。
- 验证：`cargo test --lib` 11 passed（含迁移幂等、级联删除、项目/字幕往返）；`tsc -b` / `npm run build` 退出码 0。详见 `TEST_REPORT.md` §11。
- 未接入：`settings` / `test_runs` / `model_files` 已建表，命令留到 Phase 3–4。

### 0.4 原生文件选择落地（2026-11-28，Phase 2 第三项）

- 依赖 `tauri-plugin-dialog` 2.x；`lib.rs` 注册插件，`capabilities/default.json` **只**新增 `dialog:allow-open`（ADR-018，未开 `dialog:default`、未引入 fs）。
- `src/services/dialogService.ts`：`pickMediaFile`（视频/音频扩展名过滤）、`pickDirectory`、`canPickFiles`；取消返回 `null`，不在 Tauri 环境抛 `FilePickerUnavailableError`。
- `NewProjectModal`：媒体路径改为只读展示 + 「选择文件」，取消不影响已选路径；项目名可从文件名推导（兼容 `/` 与 `\`）。浏览器预览禁用按钮并说明原因。
- 设置页「模型目录 → 浏览」接入原生目录选择。
- 路径存在性校验：Rust `inspect_media_path`（`src-tauri/src/media.rs`，`fs::metadata`）与 `src/services/mediaService.ts`；新建项目提交前校验存在且为文件，不存在/是目录/无法校验时阻止创建并在表单内显示原因，不写库。
- 简化：`dialogService` 的两处「非 Tauri 拦截 + 单值结果规整」合并为 `assertDesktop` / `openOnePath`；去掉选文件时顺带改写项目名的隐式分支，名称推导只由显式按钮触发。
- 验证：`cargo test --lib` 15 passed（含 4 项路径校验）；`cargo build --lib` 退出码 0（插件注册、能力声明通过校验）；`npx tsc -b` 退出码 0；`npm run build` 退出码 0；桌面壳重启日志无 panic 与权限错误。详见 `TEST_REPORT.md` §12。
- 未验证：桌面窗口内的选择器打开/取消未由自动化驱动（不对真实窗口做合成输入），需人工点击一次。

### 0.5 模型下载器落地（2026-11-28，Phase 3）

- `src-tauri/src/downloads.rs`：流式下载 + `Range` 续传（206 追加 / 200 重写 / 416 直接校验），`.part` 校验通过后 `rename` 原子落盘；SHA-256 不匹配删临时文件并报告期望与实际摘要。依赖 `ureq`（rustls）与 `sha2`。
- 命令：`download_model`、`cancel_download`（保留 `.part`，即暂停）、`list_model_files`、`remove_model_files`；`DownloadRegistry` 阻止同一变体并发下载；磁盘预留 512 MB 预检；文件名禁止 `/`、`\`、`..`。
- 前端：`src/services/modelService.ts` 桥接与 `model-download-progress` 事件；`modelStore.hydrate()` 从 `model_files` 读取安装状态，`downloads` 保存真实字节进度；卡片与详情显示进度、校验中、取消、重试、失败原因。
- 决策与替代方案记入 `DECISIONS.md` ADR-019。
- 取消语义修正：`download_model` 以 `DownloadFailure { kind, message }`（`cancelled` / `failed`）拒绝；取消保留 `.part`、进度按磁盘长度上报，界面显示「已暂停 · 可继续」，只有真错误才显示失败。多文件变体（`files.len() > 1`）在传输前拒绝，不再出现只下第一个文件就标成已安装。
- 验证：`cargo test --lib` 28 passed（下载 5 项 + `model_files` 2 项 + `model_commands` 6 项，均用本地 HTTP 服务端验证；其中 3 项通过 `MockRuntime` 命令层自动化覆盖「取消→暂停→续传→安装」「三文件变体零请求拒绝」「校验失败无残留」）；`cargo build --lib` 退出码 0；`tsc -b` / `npm run build` 退出码 0；桌面壳日志 `loaded model files from sqlite count=0`。详见 `TEST_REPORT.md` §13.5。
- 阻塞：本机无法访问 `huggingface.co`（`curl` 同样超时），真实模型未下载，Phase 3 退出标准未达成。

### 0.6 设置持久化落地（2026-11-28）

- Rust：`db/settings.rs`（key/value JSON 行）+ `settings_commands.rs`（`load_settings` 无记录返回 `null`、解析失败报原因；`save_settings` 存整份快照）。`DatabaseState::with` 统一了四处数据库状态分支。
- 前端：`src/services/settingsService.ts`（桌面 → SQLite，浏览器预览 → `localStorage`）；`appStore.hydrate()` 启动读取，改动 300 ms 合并写入，写失败在设置页顶部显示原因；窗口布局留在 `localStorage["koesub.layout"]`。
- 决策记入 `DECISIONS.md` ADR-020；测试清单记入新建的 `TESTING.md`（A-13 / A-14 / B-01 / M-10 / M-11）。
- 验证：`cargo test --lib` 32 passed / 1 ignored（新增 `db::settings` 2 项、`settings_commands` 2 项）；`cargo build --lib` 退出码 0；`tsc -b` / `npm run build` 退出码 0；桌面壳日志 `settings_commands: loaded settings from sqlite stored=false`，说明前端 hydrate 真实调用了命令。详见 `TEST_REPORT.md` §14。
- 未验证（人工）：界面内改主题/密度/模型目录后重启是否保留（M-10）、浏览器预览刷新是否保留（M-11）、写失败提示的渲染。

## 1. 当前完成位置

Phase 1 全部子任务已完成：

| 子任务 | 状态 | 备注 |
| --- | --- | --- |
| 1.1 项目初始化与依赖 | 完成 | Vite 7 / React 19 / Tailwind 4 / Tauri 2 |
| 1.2 设计系统与主题 | 完成 | CSS 变量 + `@theme`，暗/浅色、密度、减少动画 |
| 1.3 领域类型与示例数据 | 完成 | 类型完整；示例数据移入 `src/fixtures/`，默认不加载 |
| 1.4 状态管理 | 完成 | app / project / model 三个 store |
| 1.5 UI 原子组件与布局 | 完成 | 侧边栏、顶栏、命令面板、Toast |
| 1.6 工作台 | 完成 | 统计、任务控制、设备、项目、模型、活动 |
| 1.7 项目页 | 完成 | 搜索/筛选/排序/网格列表/新建项目 |
| 1.8 模型中心 | 完成 | 分类、详情、兼容性；安装/下载为 `NOT_IMPLEMENTED` |
| 1.9 模型实验室 | 完成 | 配置、运行、日志、取消、历史；引擎未接入，运行返回 `Missing runtime dependency` |
| 1.10 原文校对中心 | 完成 | 双模型差异、编辑、批量确认、快捷键 |
| 1.11 字幕编辑器 | 完成 | 编辑、时间码、拆分合并、撤销重做、质量检查、SRT |
| 1.12 设置 | 完成 | 全部接入 appStore 并持久化 |
| 1.13 Tauri 外壳 | 完成 | `get_build_info`、图标、能力声明 |
| 1.14 文档体系 | 完成 | 根目录 + docs/ |
| 1.15 严格类型与构建验证 | 完成 | `tsc -b`、`vite build`、`tauri build` |

## 2. 本轮验证结果

### 2026-11-27 P0 纠偏后

- `npx tsc -b`：通过，0 错误。
- `npm run build`：通过，`index-D1Sfjxld.js` 459.89 kB（gzip 138.46 kB）。
- 已在浏览器走查 7 个路由的空状态与实验室失败流程，控制台无错误；发现 5 处问题并已修复，修复后 `index-meH7y8jq.js` 460.42 kB（gzip 138.54 kB）。
- 多模型对比失败分支已修复并实测（临时置 `installed: true` 后跑一次，已还原）：行状态改为「失败」，进度不再置 100%，历史仍为 0。见 `TEST_REPORT.md` §9.5。

### Phase 1 交付时

- `npx tsc -b`：通过，0 错误。
- `npm run build`：通过，产物 486 KB（gzip 146 KB）。
- 浏览器交互走查：7 个页面全部渲染，控制台无错误；实验室测试、校对确认、拆分、SRT 导出、新建项目、主题切换均已实际操作验证。
- 产品方向修正：删除远程 LLM / API Key，翻译模型改为本地 Qwen3-4B GGUF；用 Hugging Face 真实元数据替换虚构 35B 条目（ADR-014）。
- `tauri build`：详见 `TEST_REPORT.md`。

## 3. 尚未完成 / 已知限制

- 真实 ASR、VAD、对齐、翻译均未实现（按计划属于 Phase 4–9）。
- 模型下载器已实现（`download_model`），但**真实模型拉取未验证**：本机到 `huggingface.co` 超时；实验室推理引擎仍未实现，运行返回 `Missing runtime dependency`。
- 设备检测只有 macOS 实机验证；Windows 探测分支编译通过但未在 Windows 运行。
- 原生文件选择已接入（文件与目录），但未做人工点击验收：选择器在真实窗口中打开/取消需要人工确认一次。
- 项目、字幕、模型安装记录与设置（ADR-020）均已写入 SQLite；测试记录仍在内存（`test_runs` 表已建但未接入命令，等 Phase 4 有真实引擎再写）。
- 导出使用浏览器下载，不是原生保存对话框。
- 无自动化测试套件（Vitest / Playwright 尚未引入）。
- macOS 公证、Windows 代码签名、自动更新未开始。

## 4. 当前阻塞

无代码阻塞。

唯一外部阻塞是 **人工验收**：需要用户实际启动应用查看与操作后，才能把 Phase 1 标记为 `COMPLETED`。

## 5. 下一次启动第一件事

0. **P0 数据诚实纠偏** —— 已于 2026-11-27 完成，见 §0.1。
1. **在有网络的环境里真实下载一次** `Qwen3-4B-Q4_K_M.gguf`（2.33 GiB，SHA-256 已核对），确认进程内进度事件、重启后 `model_files` 行与界面状态一致；本机到 `huggingface.co` 超时，这一步未能完成。
2. **Phase 4：模型测试中心后端**：把 `test_runs` 表接入命令，用已下载权重跑真实兼容性或推理测试，结果以 `dataSource: "engine"` 写入；引擎缺失仍返回 `Missing runtime dependency`。
3. **Phase 9：llama.cpp 本地翻译纵切**（依赖已下载的 Qwen3-4B）：选择随包分发或首次运行的运行时，用真实模型生成一条字幕译文并记录耗时与内存，不回退远程。
4. 清理剩余未验证的模型来源：没有可核对 SHA-256 的条目必须标记「来源待验证」并禁止下载（当前除 Qwen3-4B 外全部如此）。

## 6. 禁止事项提醒

- 不要把 Mock 结果改成「看起来像真实」。
- 不要为了赶进度跳过人工验收。
- 不要在没有自动化测试的情况下宣称后端功能完成。
