# TASKS

> 更新时间：2026-11-30
> 当前阶段：**Phase 4 — 模型测试中心（Qwen3-4B 的 llama.cpp CPU 推理纵切已完成；ASR / 对齐 / VAD 引擎未接入）**
> 阶段状态：**IN_PROGRESS**（Phase 2/3 实现完整待人工验收；Phase 4 已能真实推理 Qwen3-4B 并写入 `engine` 记录；基础运行环境可一键安装且支持国内镜像；Phase 11 剩 ASS / 纯文本 / CRLF）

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

### 0.7 前端自动化测试落地（2026-11-28）

- 引入 `vitest` + `jsdom`（devDependencies）与独立的 `vitest.config.ts`；`npm test` 跑 `src/**/*.test.ts`，`tsc -b` 一并检查测试代码。决策记入 `DECISIONS.md` ADR-021。
- 覆盖 `TESTING.md` 原 B-01～B-06：设置读取合并与读写失败提示、下载失败分类（取消/真错误/无 SHA-256）、项目 300 ms 合并写入与切项目前落盘、纯函数（字节/时间码/SRT）、非桌面环境的不可用错误、实验室桩不产出 `TestRun`。
- B-07 在 Rust 侧补齐：`removing_a_variant_leaves_files_it_did_not_install`；为此 `remove_model_files` 泛型到 `R: Runtime`。
- 验证：`npm test` 7 文件 28 passed；`cargo test --lib` 33 passed / 1 ignored；`npx tsc -b` 与 `npm run build` 退出码 0（`index-B27grbqO.js` 473.93 kB / gzip 143.03 kB，与引入前一致）；`remove_model_files` 改动后 `cargo build --lib` 仍编译。详见 `TEST_REPORT.md` §15。
- 剩余自动化缺口：B-08（`test_runs` 持久化，等 Phase 4 真实引擎）、B-09（原生保存对话框，等 Phase 11）；端到端与渲染仍为 M 项。

### 0.8 模型兼容性体检与测试记录（2026-11-28，Phase 4 第一半）

- 新命令 `run_compatibility_test`：逐项检查安装记录、磁盘文件与大小、GGUF 头部（magic / 版本 / 张量数 / 架构）、头部 `general.file_type` 与目录量化是否一致、内存预算、后端是否在变体发布列表，并把结果写入 `test_runs`。
- 推理运行时缺失作为一条明确失败返回（`Missing runtime dependency`），所以体检结果当前总是 `failed`；`metrics` 全为 `null`、`transcript` 为空，不加载模型。
- 新命令 `list_test_runs` / `clear_test_runs`：历史从数据库读（上限 40 条），清空会删除行；`modelStore.hydrate()` 启动读取。
- 迁移 v2：`test_runs.data_source` 扩为 `mock | engine | inspection`，重建表并搬运旧行（ADR-022）；`SCHEMA_VERSION = 2`。
- `src-tauri/src/gguf.rs`：自写只读 GGUF 头部解析，元数据 64 MB 与嵌套深度上限，无新依赖；未命名的 `file_type` 保留原始数字。
- 前端：`labService.runCompatibilityTest` / `listTestRuns` / `clearTestRuns`；浏览器预览抛 `LabDesktopRequiredError`，不假装已检查；历史与结果面板按来源显示「示例数据 / 真实推理 / 文件体检」。
- 验证：`cargo test --lib` 50 passed / 1 ignored；`cargo build --lib` 退出码 0；`npm test` 30 passed；`tsc -b` / `npm run build` 退出码 0（`index-D5UPjY93.js` 475.65 kB / gzip 143.55 kB）。详见 `TEST_REPORT.md` §16。
- 顺手修掉一处测试竞态：下载取消测试原先固定 `sleep 120 ms`，在并发负载下可能晚于下载完成；改为等 `.part` 出现真实字节后再取消，连跑全量稳定通过。
- 未完成：真实推理（`dataSource: "engine"`）、真实模型文件体检、界面渲染人工验收（M-12 / M-18）。

### 0.9 字幕原生保存（2026-11-28，Phase 11 首个切片）

- 新命令 `write_subtitle_file(path, contents)`：只写给出的 UTF-8 字节，不拼接扩展名、不改换行、不增删 BOM；父目录不存在或目标是目录时报错，不自动建目录。
- 新服务 `src/services/exportService.ts`：桌面用 `save()` 选位置再调命令，取消返回 `cancelled`；浏览器预览回退下载（唯一可用的文件路径）。
- `ExportModal` 导出改为异步：逐个变体弹对话框，取消则停止后续；写入中按钮禁用；toast 区分「已保存 / 已下载 / 已取消」。
- 能力文件只新增 `dialog:allow-save`，不引入 `fs` 插件（ADR-023）。
- 验证：`cargo test --lib` 54 passed / 1 ignored；`cargo build --lib` 退出码 0；`npm test` 34 passed；`tsc -b` / `npm run build` 退出码 0（`index-CTipOE_3.js` 476.82 kB / gzip 143.88 kB）。详见 `TEST_REPORT.md` §17。
- 未完成：系统保存对话框的人工点击（M-19）、播放器里实际显示、批量导出与 ASS/CRLF。

### 0.10 批量导出到同一目录（2026-11-29，Phase 11 第二切片）

- 新命令 `plan_subtitle_export(directory, files)`：只返回目录里会被覆盖的文件名，不写任何东西，供界面先确认。
- 新命令 `export_subtitles(directory, files, overwrite)`：整批写进一个目录；每个文件先写成隐藏的 `.<name>.koesub-part` 再 `rename`，失败不留半截文件；文件名拒绝 `/`、`\`、`..`，整批不允许重名（忽略大小写），目录不存在时报错而不自动创建；已有同名文件且未确认时整批拒绝。
- 设置新增 `exportFileNamePrefix`（随设置快照存 SQLite / localStorage，不需要迁移）：批量导出时拼成 `EP01.japanese.srt` 这类文件名，空值保留默认名。
- `ExportModal` 新增「保存方式」：逐个另存（原行为）/ 同一目录；后者可选目录、改前缀、预览将写入的文件名，检测到重名时列出文件并等「覆盖并导出」，前缀含 `/` 或 `\` 时按钮禁用。
- 验证：`cargo test --lib` 59 passed / 1 ignored；`cargo build --lib` 退出码 0；`npm test` 40 passed；`tsc -b` / `npm run build` 退出码 0（`index-DFWVydVy.js` 480.57 kB / gzip 144.83 kB）。详见 `TEST_REPORT.md` §18。
- 未完成：真实目录选择与覆盖确认的人工点击（M-20）、ASS / 纯文本格式、CRLF 换行、导出报告落盘。

### 0.11 基础运行环境一键安装（2026-11-29）

- `src-tauri/src/runtimes.rs`：运行时目录固定 llama.cpp 构建 `b12843`，四个平台（macOS arm64/x64、Linux x64、Windows x64）各自的归档 URL、字节数与 SHA-256 都是实测后写下的；没有归档的平台报原因并禁用安装，不会回退到别的构建。
- `src-tauri/src/runtime_commands.rs`：`install_runtime` 复用模型下载器（Range 续传、`.part`、摘要校验），解压到 `.staging-<version>`（tar.gz / zip，`unpack_in` / `enclosed_name` 拒绝越界条目），确认二进制齐全后 `rename` 并给 `0o755`；`list_runtimes` 同时检查二进制是否仍在磁盘上，`cancel_runtime_install` 与 `remove_runtime` 配套；进度事件 `runtime-install-progress`。
- 迁移 v3：`runtime_components`（`SCHEMA_VERSION = 3`）；`db/runtimes.rs` 负责读写与删除。
- 前端：`runtimeService`（浏览器抛 `RuntimeServiceUnavailableError`）、`runtimeStore`（`unavailable / ready / failed`，进度来自后端事件）、设置页新增「基础运行环境」面板（版本、许可、下载体积、占用、路径、安装时间、一键安装 / 取消 / 重新安装 / 移除）。
- 真实验证：`cargo test --lib -- --ignored network_installs_the_pinned_llama_cpp_archive` 从 GitHub 下载 16.2 MiB 归档、SHA-256 与钉住值一致、解压后 `llama-server --version` 正常执行（7.19s）。
- 已完成：FFmpeg `n8.1.2-2` 进目录（ADR-026）。来源是 `shaka-project/static-ffmpeg-binaries` 的裸可执行文件（`--enable-gpl --enable-version3`，GPL-3.0-or-later，可再分发）；macOS arm64/x64、Linux x64、Windows x64 各两个文件（ffmpeg + ffprobe）全部钉住实测 SHA-256 与字节数，官方源与 `ghproxy.net` 镜像指向同一字节。
- 目录模型改为「一个平台可有多个文件」：`RuntimeAsset.files` + `ArchiveKind::Raw`，两个文件必须都校验通过才算装好，`sha256` 列记录全部摘要。
- 未完成：推理适配器仍未接入，实验室依旧报 `Missing runtime dependency`；音频抽取（Phase 5）还没有命令层实现，装好的 ffmpeg 暂时没有调用者。

### 0.12 下载源：官方 / 国内镜像（2026-11-29）

- 设置新增 `downloadSource`（`official` 默认 / `mirror`）：镜像只换传输，两者都必须通过目录里钉住的 SHA-256，因此镜像无法替换内容（ADR-025）。
- 运行时：`RuntimeAsset` 增加 `mirror_url`（GitHub 归档经 `ghproxy.net`）；`install_runtime(component_id, source)` 按来源选 URL，未知来源报错而不退回官方。
- 模型：`src/domain/downloadSource.ts` 只把 `huggingface.co` 映射到 `hf-mirror.com`，其他地址原样返回；`modelStore.downloadVariant` 在发请求前重写。
- 界面：模型中心与设置 → 基础运行环境各有一个「官方源 / 国内镜像」切换，写入同一份设置快照。
- 真实镜像验证：`ghproxy.net` 下载的 16.2 MiB 归档摘要与官方一致，应用内安装跑通（93.7s）；`hf-mirror.com` 带 `Range` 返回 206，下载器取消→续传测试通过（4.02s）。官方 Hugging Face 在本机仍超时。
- 官方源失败后界面出现「改用国内镜像」：`runtimeStore.mirrorFallbacks` 只在**真实失败且当时用官方源**时置位（取消不算），模型卡片/详情同样在 `downloads[key].state === "failed"` 时提供；点击后写入 `downloadSource: "mirror"` 并重跑同一请求，摘要校验不变。
- 清理：删掉未被使用的 `downloadSourceLabels` / `hasMirror`；`DownloadSource::parse` 不再把空串当官方源（前端总是显式传值）；`install_runtime` 的 `source` 从 `Option<String>` 收紧为必填 `String`。
- 未完成：镜像域名写在代码里（换镜像需改代码 + ADR）；whisper.cpp 仍未进目录，所以还没有它的镜像条目；FFmpeg 已有镜像条目（ADR-026）。

## 1. 当前完成位置

### 0.11 Qwen3-4B 本机推理纵切（2026-11-30，Phase 4 后半第一刀）

- `src-tauri/src/llama.rs`：不链接 llama.cpp，而是启动用户从目录安装的 `llama-server`（端口由应用绑定 0 号端口取得，`-ngl 0` 强制 CPU，`--no-warmup` 避免无法归属的预热推理），轮询 `/health` 直到模型加载完；`/v1/chat/completions` 用 `stream: true` 读 SSE，首个 `delta.content` 即首 token；监控线程每 100 ms 采样子进程 RSS。失败时把 llama.cpp 日志末尾几行（剥掉模型目录）附在错误里，并 kill 子进程。
- 命令 `run_inference_test`（`lab_commands.rs`）：安装记录 → 文件大小 → llama.cpp 记录 → `llama-server` 存在性，全部对上才推理；成功才写 `test_runs`（`dataSource: "engine"`、真实 `loadMs` / `firstTokenMs` / `totalMs` / `peakMemoryMb`）。前置失败返回原因且不落库。
- 前端：`labService.runInferenceTest` 桥接；实验室把 `llm` 纳入可测类别，Qwen3-4B 的推理测试输入改为「翻译测试文本」，其余模型仍抛 `EngineUnavailableError`。
- 体检的「推理运行时」改为读真实安装状态：Qwen3 + `llama-server` 在盘上 → 通过（并注明体检不加载模型）；否则失败并指出安装位置。
- 实测（macOS arm64 / M2 Pro / CPU · 8 线程）：真实 2.33 GiB GGUF 经镜像下载，llama.cpp `b12843` 加载 11,215 ms，首 token 1,155 ms，总耗时 3,043 ms，峰值内存 4,772 MB，译文「早上好。今天也这么早啊。」
- 未做：Metal / Vulkan 后端（UI 已标不可用）、批量字幕翻译、取消正在生成的请求（当前只受超时保护）、真实窗口里的人工点检。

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
| 1.9 模型实验室 | 完成 | 配置、运行、日志、取消、历史；Qwen3-4B 可真实推理（§0.11），ASR 模型仍返回 `Missing runtime dependency` |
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

- 真实 ASR、VAD、对齐引擎与流水线里的批量翻译仍未实现（Phase 5–9）；模型实验室已能用 Qwen3-4B 真实生成单句译文（§0.11）。
- 基础运行环境：llama.cpp 已可一键安装（四个平台都钉了实测 SHA-256，macOS arm64 真实安装并执行过 `llama-server --version`）；FFmpeg `n8.1.2-2` 也进了目录（ADR-026），四个平台各两个裸可执行文件，macOS arm64 经镜像真实安装并跑过 `ffmpeg -version` / `ffprobe -version`。
- 模型下载器已实现（`download_model`）；**官方源的真实模型拉取未验证**：本机到 `huggingface.co` 超时。国内镜像（`hf-mirror.com`）已完成一次完整 2.33 GiB 下载并通过 SHA-256 校验（`TEST_REPORT.md` §21.4、§23）。Qwen3-4B 的实验室推理已打通。
- 体检的「下一步」已改为如实陈述：`sha256: null` 的变体（Kotoba Whisper 全部量化版本等）不再提示「去模型中心下载」，而是说明下载被禁用；「推理运行时」按模型家族区分 whisper.cpp 与 llama.cpp，并按安装记录说明 llama.cpp 是否已装（2026-11-29，`TEST_REPORT.md` §22）。
- 设备检测只有 macOS 实机验证；Windows 探测分支编译通过但未在 Windows 运行。
- 原生文件选择已接入（文件与目录），但未做人工点击验收：选择器在真实窗口中打开/取消需要人工确认一次。
- 项目、字幕、模型安装记录、设置（ADR-020）与测试记录（ADR-022）均已写入 SQLite；测试记录现在有 `inspection` 与 `engine` 两种来源。
- 模型实验室的推理只接了 Qwen3-4B 的 CPU 路径：Metal / Vulkan 未接；Whisper 既无 whisper.cpp 运行时也无适配器，副本条目的发布清单与 SHA-256 仍未核对。
- 导出：桌面应用用系统保存对话框（`dialog:allow-save` + `write_subtitle_file`）逐个另存，或选一个目录批量写入（`export_subtitles`，含文件名前缀与覆盖确认，ADR-023）；浏览器预览仍为下载。ASS / 纯文本与 CRLF 尚未实现。
- 自动化测试：Rust 87 项（含命令层端到端）+ 真实模型纵切 1 项（默认忽略）+ 前端 67 项；Playwright / 端到端与界面渲染仍未引入，真实窗口操作只能人工。
- macOS 公证、Windows 代码签名、自动更新未开始。

## 4. 当前阻塞

无代码阻塞。

唯一外部阻塞是 **人工验收**：需要用户实际启动应用查看与操作后，才能把 Phase 1 标记为 `COMPLETED`。

## 5. 下一次启动第一件事

0. **P0 数据诚实纠偏** —— 已于 2026-11-27 完成，见 §0.1。
1. ~~在有网络的环境里真实下载一次 `Qwen3-4B-Q4_K_M.gguf`~~ 与 ~~用已安装的 `llama-server` 接推理适配器~~ —— 已于 2026-11-30 完成（§0.11）：真实 2.33 GiB 权重 + llama.cpp `b12843` 跑出译文并写入 `engine` 记录。仍未做的是在应用窗口里点一次（模型需通过「模型中心」下载，写 `model_files` 行）。
2. **Phase 9：把纵切接进字幕流水线**：批量把 cue 的日语交给同一个已加载的 `llama-server`，处理超时、取消与重试，结果仍标 `dataSource: "engine"`；不要每句重启进程。
3. 用真实 `Qwen3-4B-Q4_K_M.gguf` 跑一次兼容性体检，确认真实 GGUF 的元数据规模（tokenizer 数组）不会触发 64 MB 上限。
4. 清理剩余未验证的模型来源：没有可核对 SHA-256 的条目必须标记「来源待验证」并禁止下载（当前除 Qwen3-4B 外全部如此）。
5. 有网络时用真实 `Qwen3-4B-Q4_K_M.gguf` 跑一次体检，确认真实 GGUF 的元数据规模（tokenizer 数组）不会触发 64 MB 上限。
6. Phase 11 剩余：ASS / 纯文本格式、CRLF 换行选项、导出报告落盘。批量目录导出、文件名前缀与覆盖确认已于 2026-11-29 完成（§0.10）。

## 6. 禁止事项提醒

- 不要把 Mock 结果改成「看起来像真实」。
- 不要为了赶进度跳过人工验收。
- 不要在没有自动化测试的情况下宣称后端功能完成。
