# CHANGELOG

所有重要变更记录在此。格式参考 Keep a Changelog，版本遵循语义化版本。

## [Unreleased] — 2026-12-04（补齐 7 项产品缺口；下一版 v0.2.0）

### 新增

- 项目回收站（迁移 v4）：`projects.deleted_at` 把删除变成软删除，字幕、译文与校对状态全部留在库里；新增 `list_deleted_projects` / `restore_project` 与 `db::projects::soft_delete` / `restore` / `list_deleted`，`list_projects` 只返回未删除的项目。工作台「视频项目」面板新增「回收站」，可逐个恢复；删除确认框改为说明「移到回收站，可以恢复」。
- 字幕导入：`src/domain/importSubtitles.ts` 解析 SRT / ASS，结果页「导入字幕」把文件写回项目（`read_subtitle_file` + `import_project_cues`，同一事务内替换字幕并置为 ready，不写识别模型）。语言由用户选日语 / 双语 / 中文，双语按「第一行日文、其余中文」拆分；读不出的块计数跳过，单行双语的中文留空，不推测也不补齐。
- 项目重命名与删除：`delete_project` / `rename_project` 命令与 `db::projects::delete` / `rename`；删除靠 schema 的 `ON DELETE CASCADE` 带走字幕，视频文件不动；空名与超过 120 字的名称先拒绝。工作台每行与结果页标题栏都可重命名/删除。
- 选择识别模型：`AppSettings.asrModelId`（`null` = 已安装的第一个），`asr::select_asr_file` 按它挑 `model_files` 里 `category == "asr"` 的行；设置里选的模型已卸载时回退到第一个已安装的，`asr_engine_status` 在 `hint` 里说明。设置 → 识别新增「识别模型」下拉，只列已校验的变体。
- 取消翻译：结果页在翻译进行中显示「取消翻译」，调用已有的 `cancel_translation`；当前批返回后停止，已写入的译文保留。
- 时间轴编辑：每行开始/结束时间可改，`src/domain/timeline.ts` 先校验（无法解析或结束不晚于开始则拒绝并还原）。
- 导出格式：新增 `src/domain/ass.ts`（ASS v4.00+，Default 样式、`\N` 换行、花括号中和、centisecond 时刻）与 `src/domain/exportReport.ts`（导出报告：条数、缺日语/中文、时间轴无效、重叠）。
- 导出对话框 `src/features/export/ExportModal.tsx`：格式 SRT / ASS / TXT，语言日语 / 中文 / 双语，UTF-8 BOM，换行 LF / CRLF，文件名前缀，逐个另存或同一目录批量，覆盖前先列出冲突再确认，可附 `report.txt`。取代原来的「导出双语 SRT」与「导出 TXT」两个按钮。
- 批量导出入口：工作台可勾选多个项目，读取各自字幕后在同一个导出对话框里预览文件名并写入同一目录。
- 设置新增「换行」「导出文件名前缀」；关于面板的版本号改为 `__APP_VERSION__`，由 `vite.config.ts` 从 `package.json` 注入，不再写死 `0.1.0`。
- `src/domain/subtitleText.ts`：两侧文本拼接与 LF/CRLF 重写（先归一化，重复应用不会产生 `\r\r\n`）；`src/domain/exportPlan.ts`：纯函数导出计划与重名检测。

### 测试

- 前端 23 文件 / 174 项（新增 `importSubtitles`（23 项）、`ass`、`timeline`、`exportReport`、`exportPlan`、`projectService` 与 `ProjectPage`、`ExportModal` 页面测试，扩展 `srt`、`projectStore`、`HomePage`）。
- Rust 106 passed / 4 ignored（删除/重命名 5 项、模型选择 1 项、软删除与恢复 5 项、字幕导入 8 项）。
- review 修正：字幕文件只 `metadata()` 一次（去掉 `exists()` + `is_dir()` 的重复检查与竞态）；SRT/ASS 统一的零长度时间轴规则；回收站列表改为删除后重新读库，读库失败与「回收站是空的」分开显示；导入对话框去掉冗余状态。
- `npx tsc -b` 0、`npm run build` 0（377.75 kB / gzip 118.18 kB）、`cargo build --lib` 0。

### 未验证

- 真实窗口里的目录选择、覆盖确认、重命名/删除确认、选择字幕文件与回收站恢复未人工点击；ASS / CRLF 未在真实播放器打开；批量导出未对真实多项目目录跑过。
- 字幕解析只用本应用导出与手写样例验证；第三方字幕文件未实测。迁移 v4 只在内存库上验证，没有对真实旧库做升级实测。
- 平台缺口未动（需要可量测的构建产物）：Windows / Linux whisper.cpp 预编译、CUDA 包、Windows DirectML、分离中途取消与离线 manifest。
- CI 的 `Test (windows-latest)` 仍红（同一 `Rust unit tests` 步骤）；本轮 macOS 全过，不能据此说 Windows 测试通过。

## [0.1.1] — 2026-12-04（修复 Windows CI：ort-sys 缺 build-dir）

### 修复

- `ort-sys` 2.0.0-rc.11（经 `stem-splitter-core` 1.2.0 引入）的构建脚本假定 cargo 的 `target/<profile>/build/{examples,deps}` 已存在，在当前 Rust 的 build-dir 布局下全新的 Windows runner 上没有任何东西创建它，链接 ONNX Runtime 时失败——`ci.yml` 的 `Test (windows-latest)` 停在 `cargo test --lib`，`build.yml` 的 `windows-exe` 从未产出 `.exe`。两个 workflow 现在都在 cargo 之前显式执行 `mkdir -p src-tauri/target/{debug,release}/build/{examples,deps}`（`shell: bash`，因为 Windows runner 的默认 PowerShell 不认 `-p` 与 brace 展开；`ci.yml` 里另加 `if: runner.os == 'Windows'`）。
- 版本号升到 `0.1.1`（`package.json`、`package-lock.json`、`src-tauri/Cargo.toml`、`Cargo.lock`、`tauri.conf.json`），与 tag `v0.1.1` 对齐；NSIS 产物因此预期名为 `KoeSub Studio_0.1.1_x64-setup.exe`。
- 本版本同时包含 2026-12-03 的 Windows 可执行文件名修复（`executable_name()` 加 `EXE_SUFFIX`），细节见下一条。

### 验证

- 本机：`npx tsc -b` 退出码 0；`npm run build` 退出码 0（347.08 kB / gzip 109.06 kB）。
- CI 打包：tag `v0.1.1` 的 `Build bundles` run `47254637677` 结论 **success**。`Windows exe` 的 `Pre-create ort-sys build dirs` / `Build NSIS installer` / `upload-artifact` 三步全部 success，artifact **`koesub-studio-windows-exe`（8,334,464 B）**；`macOS dmg` 同样 success（`koesub-studio-macos-dmg`，11,032,685 B）。v0.1.0 的 `Build bundles`（run `47115224909`）是 failure。

### 未验证 / 限制

- **CI 的 Windows 测试仍然红**：同 commit 的 `CI` run `47254628854` 里 `Test (windows-latest)` 仍停在 `Rust unit tests`（exit code 1），`Test (macos-latest)` success。release 编译 + NSIS 打包在同一 commit 上通过，所以链接层面的问题已不在，剩下的是 `cargo test --lib` 运行时某个测试在 Windows 上失败；日志需仓库权限（`403`），本轮没有定位到具体断言。
- NSIS 产物内的文件名未确认（artifact 下载需认证）：按 Tauri 命名规则预期 `KoeSub Studio_0.1.1_x64-setup.exe`。两个产物均未下载、未启动。
- `cargo test --lib` / `cargo build --lib` 本轮未在本机重跑：Rust 代码未改，只改了版本号与 workflow。

## [Unreleased] — 2026-12-03（修复 Windows 找不到已安装的可执行文件）

### 修复

- `src-tauri/src/asr.rs`：`find_binary` 原来用裸名拼候选目录与 PATH（`ffmpeg` / `ffprobe` / `whisper-cli` / `llama-server`），而 Windows 上装出来的是 `*.exe`，所以设置页装完 FFmpeg / llama.cpp 之后仍然报「找不到」。现在统一经 `executable_name()` 加上 `std::env::consts::EXE_SUFFIX`（macOS / Linux 为空，行为不变）。
- `whisper-cli` 缺失时的错误提示改用 `runtimes::WHISPER_INSTALL_HINT`，Windows 不再只得到 macOS 的 `brew` 建议。

### 验证

- `cargo test --lib` 89 passed / 4 ignored（新增 `asr::tests::a_bare_name_gains_the_platform_suffix`），`cargo build --lib` 退出码 0。
- **未在 Windows 实机验证**：本机无法运行 Windows，只验证了 macOS 上后缀为空时的原有行为。

## [Unreleased] — 2026-12-01（三处推理默认走 GPU）

### 变更

- `src-tauri/src/llama.rs`：`llama-server` 由 `-ngl 0`（纯 CPU）改为 `-ngl 99`，翻译全部层卸载到 GPU；macOS b12843 构建自带 Metal，CPU-only 构建会忽略该参数。
- `src-tauri/Cargo.toml`：macOS 目标为 `stem-splitter-core` 启用 `coreml` 特性，AI 人声分离优先在 GPU 上推理，失败时库自动回退 CPU。
- 设置页「CPU 线程数」的说明改为「有 GPU 后端时走 GPU，这里限制回退到 CPU 时的线程数」。
- 新增 `src-tauri/src/gpu.rs`：只回答一个问题——这台机器有没有可用显卡（Windows `Win32_VideoController`、Linux 的 PCI vendor ID）；macOS 恒为 Metal，不做探测。
- `runtimes.rs` 新增 `Backend`（Any / Metal / Vulkan / Cpu），`asset_for` 按检测到的后端选档（找不到对应档时回退 CPU 档），并为 Windows 加入已量测的 Vulkan 包；`list_runtimes` / `install_runtime` 使用探测结果，设置页显示将安装的后端。一份 Vulkan 包同时覆盖 NVIDIA / AMD / Intel，CUDA 包未量测、目录里没有 pin，因此不按厂商分派。
- FFmpeg 四个平台的资产标为 `Any`：它不依赖 GPU，检测到任何后端都装同一份已验证文件。

### 验证

- `--list-devices` 实测 `MTL0: Apple M2 Pro (12124 MiB)`，Metal 可用。
- HTDemucs 5 秒合成立体声：CoreML 被选中（`Execution provider selected: CoreML`），预热后 39.4 秒；同一音轨 CPU 32.4 秒；首次 CoreML 运行 106 秒（含模型特化）。
- `npx tsc -b`、`npm test`（8 文件 / 56 测试）、`npm run build`（346.97 kB / gzip 108.99 kB）、`cargo test --lib`（76 passed，4 ignored）、`cargo build --lib` 全部通过。

### 未验证 / 限制

- Qwen3-4B 仍未下载，Metal 上的真实翻译速度没有测过，不声称提速。
- Windows / Linux 的 Vulkan / CPU 包未在实机启动过；CUDA 包（763 MB）未量测，目录里没有它的 pin，NVIDIA 机器安装的是 Vulkan 包。
- CoreML 在本机比 CPU 慢约 21%（让出 CPU 的代价），可用 `STEMMER_EP_DISABLE=coreml` 回到 CPU。

## [Unreleased] — 2026-12-01（可选 ML 人声分离）

### 新增

- 模型类别 `separation` 与 HTDemucs（`htdemucs.ort`，209,884,896 B，SHA-256 `09dc1655…bec729`）；模型页第三组「人声分离」。
- 设置 → 识别里的 `mlSeparation` 开关，默认关闭；开启后识别前用 HTDemucs 分离 vocals，再交给 whisper.cpp。
- `src-tauri/src/separation.rs`：模型缓存准备、SHA-256 复核、44.1 kHz 立体声分离、vocals 转 16 kHz 单声道。

### 变更

- 新增依赖 `stem-splitter-core` 1.2.0（CPU-only）与 `directories` 5；分离模型 210 MB，首次使用前从模型页下载。
- 识别进度在分离阶段显示「正在用 AI 分离人声（首次加载模型较慢）」。

### 验证

- 独立 5 秒合成音轨：分离成功，debug 耗时 18.1 秒；220 Hz 音乐频段 −23.05 → −71.89 dB。
- `npx tsc -b`、`npm test`（8 文件 / 56 测试）、`npm run build`（346.91 kB / gzip 108.95 kB）、`cargo test --lib`（76 passed，4 ignored）、`cargo build --lib` 全部通过。

### 限制

- 分离阶段没有取消 API，取消在当前分离返回后生效。
- `stem-splitter-core` 每次运行拉取一份小 manifest，离线时即使模型已缓存也会失败。
- 长视频临时写出 4 个 44.1 kHz stem，磁盘占用较大；Windows / Linux 与 Tauri 打包后的 ONNX Runtime 动态库未验证。

## [Unreleased] — 2026-12-01（识别前人声加强）

### 新增

- `AppSettings.vocalEnhancement`（默认开启）：设置 → 识别里的「人声加强」开关。
- FFmpeg 提取阶段的对白提取与降噪链：≥2 声道用 `dialoguenhance`，之后统一 `highpass` / `lowpass` / `afftdn` / `speechnorm`；单声道跳过对白提取。

### 变更

- 识别进度文案在开关开启时显示「正在提取音轨并加强人声」。
- 识别仍为一次整轨运行，不引入应用层 30 秒切片。

### 验证

- 合成音轨滤镜链退出码 0；220 Hz 音乐频段 −6.5 dB、440 Hz 对白频段 −3.9 dB。
- `npx tsc -b`、`npm test`（8 文件 / 56 测试）、`npm run build`、`cargo test --lib`（74 passed，4 ignored）、`cargo build --lib` 全部通过。
- 未用真实视频对比开关前后的识别结果：Whisper 模型尚未下载。

## [Unreleased] — 2026-12-01（本地自动翻译：llama.cpp + Qwen3-4B）

### 新增

- `src-tauri/src/llama.rs`：复用单个 `llama-server` 会话，模型整项目只加载一次；CPU 路径（`-ngl 0`），非流式 chat completion。
- `src-tauri/src/translation.rs`：`translation_engine_status` / `translate_project` / `cancel_translation` 与 `translation-progress`；每批 8 条、要求等长 JSON 数组，任何一批失败或数量不符都不写入字幕。
- 运行时目录恢复 llama.cpp b12843（macOS / Linux tar.gz、Windows zip，四个平台均固定 SHA-256）；模型目录新增 Qwen3-4B Q4_K_M（2,497,280,256 B，SHA-256 `7485fe6f…4fdf5`）。
- 模型页按「识别模型 / 翻译模型」分组；项目页新增「自动翻译」按钮、真实批次进度与缺失环境提示。
- 项目页收敛为单条主流程：识别 → 翻译 → 双语编辑 → 校对 → 导出；移除质量面板、筛选、计数、保存指示与导出变体选择，删除 `domain/quality.ts`。

### 变更

- 译文写入 `chinese`，不修改日语原文与校对状态；自动翻译后仍可人工修改。
- `README.md` / `AGENTS.md` / `docs/PROJECT_SPEC.md` 的范围说明改为包含本地自动翻译。

### 验证

- `npx tsc -b`、`npm test`（8 文件 / 56 测试）、`npm run build`、`cargo test --lib`（73 passed，4 ignored）、`cargo build --lib` 全部通过。
- 未实测真实翻译：Qwen3-4B 权重尚未下载。

## [Unreleased] — 2026-12-01（恢复原文校对与日中双语字幕）

### 新增

- `SubtitleCue` 恢复 `chinese` 与 `status`；识别产出的字幕为空翻译、`needs_review`，`save_project_cues` 整表回写数据库的 `chinese` / `status` 列。
- 项目页恢复原文校对与双语编辑：日语原文可改、中文翻译可填、逐条或批量确认、自动保存与保存失败提示。
- `domain/srt.ts` 恢复 `japanese` / `chinese` / `bilingual` 三种 SRT 变体；TXT 仍输出日语原文。
- `domain/quality.ts`：空翻译、空原文、时长过短/过长、时间轴重叠、长句检查。

### 变更

- `AGENTS.md`、`README.md`、`docs/PROJECT_SPEC.md` 的范围说明改为保留原文校对与双语字幕；自动翻译仍不在范围内。

### 验证

- `npx tsc -b`、`npm test`（8 文件 / 56 测试）、`npm run build`、`cargo test --lib`（66 passed，4 ignored）、`cargo build --lib` 全部通过。

## [Unreleased] — 2026-12-01（基础运行环境补齐与跨平台模型路径）

### 新增

- 设置 → 基础运行环境新增 whisper.cpp 行：由系统提供、应用只检测 `whisper-cli` 路径与版本；缺失时给出 macOS / Windows / Linux 的安装方式。`RuntimeView` 新增 `managed` 字段，未托管项不出现安装/移除按钮。
- 命令 `default_model_directory`：按平台返回首次运行的模型目录绝对路径。

### 变更

- 模型目录默认值不再把 `~/KoeSubData/models` 当成 Windows 路径：首次运行使用平台绝对路径（macOS `/Users/…`、Windows `C:\Users\…`）；已保存的旧默认值在启动时迁移一次并写回，用户自定义路径保持不变。

### 验证

- `npx tsc -b`、`npm test`（8 文件 / 53 测试）、`npm run build`、`cargo test --lib`（66 passed，4 ignored）、`cargo build --lib` 全部通过。

## [Unreleased] — 2026-11-30（收敛为单一日语识别链路）

### 新增

- `src-tauri/src/asr.rs`：本机 whisper.cpp 适配器。检测 `whisper-cli`（应用 runtime 目录 → Homebrew → PATH），用应用安装的 FFmpeg 提取 16 kHz 单声道 WAV，按 `-l ja -oj -pp` 运行，解析 `transcription[].offsets`（毫秒），把真实 stderr 百分比作为进度，取消时 `kill` 子进程。
- 命令 `asr_engine_status` / `transcribe_project` / `cancel_transcription` 与 `transcription-progress` 事件。缺引擎、缺 FFmpeg、缺模型时分别返回原因与下一步，不写入字幕。
- 前端四个页面：工作台、项目结果、模型、设置；`src/services/asrService.ts`；日语 SRT 与 TXT 导出。

### 变更

- 删除模型实验室、原文校对、双语翻译、强制对齐、VAD、仪表盘、命令面板、播放器、演示数据与硬件检测（Rust 的 `llama.rs`、`gguf.rs`、`lab_commands.rs`、`hardware.rs`、`db/test_runs.rs`）。
- 模型目录只保留 `ggerganov/whisper.cpp` 的 `ggml-large-v3-turbo-q5_0.bin`（默认）与 `ggml-large-v3-q5_0.bin`；运行时目录只保留 FFmpeg，并删除已无组件使用的 `zip` 归档解压依赖。
- `SubtitleCue` 收敛为 id / order / startMs / endMs / japanese；`Project` 去掉 `reviewCount` / `audioTracks`；新增识别状态迁移 `mark_running` / `mark_failed` / `finish_transcription`。旧数据库列保留但不再读写。

### 实测

- 26.6 秒日语样本（kotoba-whisper 示例音频）：应用安装的 FFmpeg 提取 WAV，`whisper-cli` 1.9.5 + `ggml-large-v3-turbo-q5_0.bin` 在 M2 Pro 上总耗时 2.1 秒，输出 4 段、offset 单位确认为毫秒。
- turbo 权重 574,041,195 字节，SHA-256 `394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2`，已写入模型目录并开放下载。

## [Unreleased] — 2026-11-30（Qwen3-4B 接通本机 llama.cpp 推理）

### 新增

- `src-tauri/src/llama.rs`：启动已安装的 `llama-server` 加载 GGUF（`-ngl 0`，纯 CPU），轮询 `/health` 得到真实加载时间；用 SSE 读 `/v1/chat/completions`，第一个内容分块的时刻就是首 token 延迟；每 100 ms 采样子进程 RSS 得到峰值内存。结束与任何错误路径都会 `kill` + `wait`，临时日志只取末尾几行并剥掉模型目录（ADR-027）。
- 命令 `run_inference_test`：先核对 `model_files` 记录、磁盘文件大小、`llama.cpp` 安装记录与 `llama-server` 是否存在，再真正推理。成功后写入 `test_runs`：`dataSource: "engine"`、状态 `passed`、真实 `loadMs` / `firstTokenMs` / `totalMs` / `peakMemoryMb`，`transcript` 是模型输出。前置条件不满足时返回原因，**不写任何记录**。
- 模型实验室纳入 `llm` 类别：Qwen3-4B 的推理测试用「翻译测试文本（日语）」而不是音频；提示词模板固定在 Rust（日语 → 简体中文），同一句两次运行可比。
- Qwen3-4B 条目标为 `engineState: "available"`；顶栏、侧边栏与设置页的「引擎未接入」改为「本机推理 · Qwen3-4B / 本机 llama.cpp · CPU」，其余模型仍是 `coming_soon`。

### 变更

- 兼容性体检的「推理运行时」在 Qwen3 家族且 `llama-server` 在磁盘上时改为通过，并注明体检只读文件、不产生推理指标；缺运行时仍失败并说明去哪里安装。Qwen3-4B 的文件体检因此可以真实通过。

### 实测

- 真实 `Qwen3-4B-Q4_K_M.gguf`（2,497,280,256 字节，SHA-256 `7485fe6f…4fdf5`）经 `hf-mirror.com` 下载，由已安装的 llama.cpp `b12843` 加载：译文「早上好。今天也这么早啊。」，加载 11,215 ms、首 token 1,155 ms、总耗时 3,043 ms、峰值内存 4,772 MB（`TEST_REPORT.md` §23）。

## [Unreleased] — 2026-11-29（体检日志不再给出走不通的下一步）

### 修复

- 未安装变体的提示不再一律说「请在模型中心下载」：`sha256: null` 的条目（除 Qwen3-4B 外目前全部如此）应用内下载本来就禁用，现在如实说明「文件清单与 SHA-256 尚未核对，应用内下载保持禁用」。前端日志与 Rust 体检记录用的是同一判断（`CompatibilityRequest.downloadable`）。
- 「推理运行时」检查区分三种真实原因：Whisper 模型需要 whisper.cpp（本版本既无运行时也无适配器，llama.cpp 不能加载 Whisper）；GGUF 文本模型等待 llama.cpp 适配器，并按安装记录说明 llama.cpp 已安装 / 未安装 / 记录在但二进制丢失。

## [Unreleased] — 2026-11-29（FFmpeg 进运行环境目录）

### 新增

- FFmpeg `n8.1.2-2`（`shaka-project/static-ffmpeg-binaries`，GPL-3.0-or-later，可再分发）进入「基础运行环境」：macOS arm64/x64、Linux x64、Windows x64 各两个裸可执行文件（ffmpeg + ffprobe），每个文件钉住实测 SHA-256 与字节数，官方源与 `ghproxy.net` 镜像同一字节（ADR-026）。
- 目录模型支持多文件组件：`RuntimeAsset.files` + `ArchiveKind::Raw`；ffmpeg 与 ffprobe 必须都校验并安装成功，缺一个整次失败，失败不留暂存目录与下载文件。

### 变更

- `runtime_components.sha256` 记录该组件全部文件的摘要（逗号分隔）；面板的「下载」字节数是组件的总量。
- 真实网络验证：`hf-mirror.com` 完整下载 Qwen3-4B Q4_K_M 2.33 GiB，字节数与 SHA-256 均一致（336 s）；`ghproxy.net` 安装 FFmpeg 后两个程序都能跑。

## [Unreleased] — 2026-11-29（官方源 / 国内镜像）

### 新增

- `AppSettings.downloadSource`（`official` 默认 / `mirror`）：下载源只决定从哪取，取到的仍必须通过目录里钉住的 SHA-256，因此镜像无法替换内容（ADR-025）。
- `src/domain/downloadSource.ts`：`modelDownloadUrl(url, source)` 只把 `huggingface.co` 映射到 `hf-mirror.com`，未知地址原样返回。
- 运行时：`RuntimeAsset.mirror_url`（GitHub 归档经 `ghproxy.net`）；`install_runtime(componentId, source)` 按来源选 URL，未知来源报错而不退回官方源。
- 界面：模型中心与设置 → 基础运行环境各有一个「官方源 / 国内镜像」切换，写入同一份设置快照。

### 变更

- `modelStore.downloadVariant` 在发请求前按下载源重写模型 URL；摘要未核对的变体仍然禁用。
- 官方源失败后提供一键降级：运行时安装与模型下载在官方源上真实失败时出现「改用国内镜像」，点击才切换 `downloadSource` 并用镜像重跑同一请求；取消不出现。
- 清理未使用的导出与分支：删除 `downloadSourceLabels` / `hasMirror`；`DownloadSource::parse` 不再把空串当官方源；`install_runtime` 的 `source` 改为必填。

## [Unreleased] — 2026-11-29（基础运行环境一键安装）

### 新增

- `src-tauri/src/runtimes.rs`：运行时目录。llama.cpp 构建 `b12843` 固定了 macOS arm64/x64、Linux x64、Windows x64 四个归档的 URL、字节数与实测 SHA-256；没有归档的平台报原因并禁用安装。
- `src-tauri/src/runtime_commands.rs`：`install_runtime`（复用 `download_to_file` 的 Range 续传与摘要校验，解压到 `.staging-<version>`，确认 `llama-server` / `llama-cli` 齐全后 `rename` 并给 `0o755`）、`list_runtimes`（同时检查二进制是否仍在磁盘）、`cancel_runtime_install`、`remove_runtime`，进度事件 `runtime-install-progress`。
- 迁移 v3 `runtime_components`（`SCHEMA_VERSION = 3`）与 `db/runtimes.rs`；重复安装覆盖同一行，移除只删应用自己解压且位于 `app_data_dir()/runtimes` 内的目录。
- 依赖 `tar`、`flate2`、`zip`（纯 Rust，不调系统解压工具）；`unpack_in` / `enclosed_name` 拒绝绝对路径、`..` 与目录外链接（ADR-024）。
- 前端：`runtimeService` / `runtimeStore`，设置页新增「基础运行环境」面板（版本、许可、下载体积、占用、路径、一键安装 / 取消 / 重新安装 / 移除、真实字节进度）。

### 变更

- 模型权重与运行时彻底分开：模型仍由用户在模型中心选择下载，运行时由应用自己下载、校验、解压与记录；浏览器预览报 `unavailable`，不假装已安装。

## [Unreleased] — 2026-11-29（批量导出到同一目录）

### 新增

- `src-tauri/src/export_commands.rs`：`plan_subtitle_export(directory, files)` 只返回会被覆盖的文件名；`export_subtitles(directory, files, overwrite)` 把整批字幕写进用户选定的一个目录。每个文件先写成隐藏的 `.<name>.koesub-part` 再 `rename`，失败不留半截文件；文件名拒绝路径分隔符与 `..`、整批不允许重名、目录不存在时报错而不创建；已有同名文件且未确认时整批拒绝，确认后才覆盖（ADR-023 §6）。
- `src/services/exportService.ts`：`planSubtitleExport` / `exportSubtitleBatch`；浏览器预览没有目录选择器，改为逐个下载而不是假装选了目录。
- `AppSettings.exportFileNamePrefix`：批量导出的文件名前缀（例如 `EP01` → `EP01.japanese.srt`），随设置快照持久化，空值保留默认文件名。
- 测试：`export_commands::tests` 新增 5 项（整批写入与暂存文件清理、未确认不覆盖/确认后覆盖、`../` 被拒、重名与缺失目录零写入、空批次）；`exportService.test.ts` 新增 4 项；`subtitleFileName` 2 项。

### 变更

- `ExportModal` 新增「保存方式」：逐个另存（原行为）或同一目录。同一目录模式可选文件夹、编辑文件名前缀、并列出将要写入的文件名；检测到重名时先列出文件并等待「覆盖并导出」，前缀含 `/` 或 `\\` 时按钮禁用。

## [Unreleased] — 2026-11-28（字幕原生保存）

### 新增

- `src-tauri/src/export_commands.rs`：`write_subtitle_file(path, contents)` 把精确 UTF-8 字节写到用户选定的路径；父目录不存在或目标是目录时报错，不自动建目录。
- `src/services/exportService.ts`：桌面弹系统保存对话框（`dialog:allow-save`）后调命令；取消不写文件；浏览器预览回退下载。
- 测试：`export_commands::tests`（字节一致、BOM 来自内容、缺目录不建、目录/空路径拒绝）与 `exportService.test.ts`（下载 / 保存 / 取消 / 写失败）。

### 变更

- `ExportModal` 导出改为异步：逐个变体弹对话框，取消则停止后续；写入中按钮禁用；toast 区分「已保存 / 已下载 / 已取消」，底部说明不再声称「直接写入下载目录」（ADR-023）。

## [Unreleased] — 2026-11-28（模型兼容性体检）

### 新增

- `src-tauri/src/lab_commands.rs`：`run_compatibility_test` 对已安装变体做真实体检（安装记录、磁盘文件与大小、GGUF 头部、头部量化与目录是否一致、内存预算、后端是否在变体发布列表），结果写入 `test_runs`；`list_test_runs` / `clear_test_runs` 让历史不再只存在内存。
- `src-tauri/src/gguf.rs`：只读 GGUF 头部解析（magic / 版本 / 架构 / `general.file_type`），元数据 64 MB 与嵌套深度上限，无新依赖。
- `src-tauri/src/db/test_runs.rs` + 迁移 v2：`test_runs.data_source` 扩为 `mock | engine | inspection`，重建表时原样搬运已有行。
- 前端：`labService.runCompatibilityTest` / `listTestRuns` / `clearTestRuns`；浏览器预览抛 `LabDesktopRequiredError`，不假装已检查。`modelStore.hydrate()` 从数据库读取测试历史，「清空」会删除库里的行。

### 变更

- `TestRun.dataSource` 增加 `"inspection"`；历史与结果面板按来源显示「示例数据 / 真实推理 / 文件体检」，体检结果不再挂着 `NOT_IMPLEMENTED` 徽章。
- 推理测试路径不变：仍抛 `EngineUnavailableError` 且不写记录；兼容性体检以 `Missing runtime dependency` 失败结束，所有推理指标为 `null`。

## [Unreleased] — 2026-11-28（前端自动化测试）

### 新增

- 依赖 `vitest` + `jsdom`（devDependencies）与 `vitest.config.ts`；`npm test` 跑 `src/**/*.test.ts`，`tsc -b` 同时检查测试代码（ADR-021）。
- 前端测试 7 个文件 28 项：`src/lib/format.test.ts`（字节/时间码/截断）、`src/domain/srt.test.ts`（空行跳过、编号连续、双语拼接、BOM）、`src/store/appStore.test.ts`（设置读取合并、300 ms 合并写入、读写失败提示）、`src/store/modelStore.test.ts`（取消→已暂停 / 真错误→失败 / 无 SHA-256 不发请求）、`src/store/projectStore.test.ts`（写入合并、切项目前落盘、写失败状态）、`src/services/unavailable.test.ts`（非桌面环境抛各自错误）、`src/services/labService.test.ts`（不产出 `TestRun`）。
- Rust：`removing_a_variant_leaves_files_it_did_not_install` 固定「删除变体只删记录里的文件」。

### 变更

- `remove_model_files` 泛型到 `R: Runtime`（与 `download_model` 一致），以便 mock App 直接调用；发布配置仍由 `cargo build --lib` 验证。
- `TESTING.md`：B-01～B-07 转为 A-17～A-24，只剩 B-08（Phase 4）与 B-09（Phase 11）。

## [Unreleased] — 2026-11-28（设置持久化）

### 新增

- `src-tauri/src/settings_commands.rs` + `db/settings.rs`：`load_settings` / `save_settings` 把设置快照作为 JSON 写入 `settings` 表的 `app_settings` 行；没有记录时返回 `null`，不拿默认值冒充已保存。
- `src/services/settingsService.ts`：桌面端读写入数据库，浏览器预览用 `localStorage["koesub.settings"]`；读取时只保留当前 `AppSettings` 认识的键。
- `TESTING.md`：全项目测试清单，区分自动化（A）、待补自动化（B）与需人工验收（M），并把「怎么测、期望看到什么」写成可执行步骤。

### 变更

- `appStore` 不再用 zustand `persist` 写 `localStorage["koesub.app"]`：启动 `hydrate()` 读设置，改动 300 ms 合并写入；写失败在设置页顶部显示原因。窗口布局改存 `localStorage["koesub.layout"]`。
- 旧快照里清理 `llmApiKey` 的补丁式逻辑删除：`knownSettings` 只接受当前存在的键，遗留字段根本进不了 UI。
- 四处重复的 `DatabaseState` 匹配合并为 `DatabaseState::with`（`db/mod.rs`），`project_commands` 删掉本地副本。

## [Unreleased] — 2026-11-28（Phase 3 模型下载器）

### 新增

- `src-tauri/src/downloads.rs`：流式下载，支持 HTTP `Range` 续传（206 追加、200 从头重写、416 直接校验），边下边写 `.part`，完成后按 SHA-256 校验再 `rename` 原子落盘；不匹配删除 `.part` 并同时报告期望与实际摘要。
- 依赖 `ureq`（rustls）与 `sha2`；下载在 blocking 线程池执行，进度经 `model-download-progress` 事件推送（每 256 KiB 一次），不轮询、不伪造。
- 命令：`download_model`（开始/续传）、`cancel_download`（保留 `.part`）、`list_model_files`、`remove_model_files`；`DownloadRegistry` 阻止同一变体重复下载。
- `modelStore.hydrate()` 从 `model_files` 读取安装状态；`downloads` 保留真实字节进度；新增 `downloadVariant` / `cancelVariantDownload` / `uninstallVariant`。
- 磁盘空间预检：目标挂载点可用空间不足「模型大小 + 512 MB」时直接拒绝，不写半个文件。
- 路径防护：文件名不得包含 `/`、`\` 或 `..`；模型目录支持 `~` 展开并要求绝对路径。

### 变更

- 取消不再算失败：`download_model` 以 `DownloadFailure { kind, message }` 拒绝（`cancelled` / `failed`），`cancel_download` 保留 `.part` 并按磁盘上实际字节数上报进度；卡片与详情把取消显示为「已暂停 · 可继续」并提供「继续下载」，只有真错误才显示「上次下载失败」。
- 多文件变体在命令层拒绝：`DownloadRequest.fileName` 改为 `files: string[]`，`files.len() > 1` 时在传输前直接报错，不再只下第一个文件就写安装记录。
- 模型中心横幅、模型卡片与版本详情改为显示真实下载状态（进度、校验中、取消、重试、失败原因）；`installed` 只来自 `model_files` 行。
- `ModelVariant` 移除 `downloadState` / `downloadProgress`，进度统一放在 store 的 `downloads`，避免两份状态漂移。
- 设置页「模型占用」与侧边栏占用改为按已验证的安装记录统计。

### 未完成

- 下载队列、限速与分片并发（Phase 3 文档中的可选范围）未实现。
- 真实模型未在本机下载：`huggingface.co` 从本机不可达（`curl` 超时），网络检查测试保留为 `--ignored`。

## [Unreleased] — 2026-11-28（Phase 2 原生文件选择）

### 新增

- 依赖 `tauri-plugin-dialog` 2.x 与 `@tauri-apps/plugin-dialog`；`capabilities/default.json` 只新增 `dialog:allow-open`（ADR-012/018）。
- `src/services/dialogService.ts`：`pickMediaFile`（按视频/音频扩展名过滤）、`pickDirectory`、`canPickFiles`；浏览器内抛 `FilePickerUnavailableError`。

### 变更

- `NewProjectModal` 的媒体路径由手动输入改为系统文件选择器选择，路径只读展示；选择后若项目名为空则从文件名推导（兼容 `/` 与 `\`）。浏览器预览禁用选择按钮并说明原因。
- 设置页「存储 → 模型目录 → 浏览」接入原生目录选择，替换原「目录选择器将在 Phase 2 接入」提示。
- 新建项目提交前调用 Rust `inspect_media_path` 校验所选路径存在且为文件；不存在或选中目录时阻止创建并在表单内显示原因，不写库。
- 选择文件不再顺带改写项目名称：名称推导只由表单里的「根据文件名自动填写项目名称」触发，文件选择器只负责返回路径。

## [Unreleased] — 2026-11-28（Phase 2 SQLite 持久化）

### 新增

- `src-tauri/src/db/`：`rusqlite` 0.40.2（`bundled`）+ 版本化迁移。数据库为 `app_data_dir()/koesub.sqlite3`，开启 WAL 与 `synchronous = NORMAL`。
- v1 schema：`projects`、`cues`、`settings`、`test_runs`、`model_files`；`cues` 按 `project_id` 级联删除，`model_files.sha256` 可为 `NULL`，`test_runs.data_source` 受限为 `mock` / `engine`。
- 命令 `list_projects`、`create_project`、`load_project_cues`、`save_project_cues`：字幕整表替换与 `cue_count` / `review_count` 在同一事务内完成。
- `src/services/projectService.ts`：项目/字幕的 command 桥；浏览器内抛 `PersistenceUnavailableError`。

### 变更

- `projectStore` 启动 `hydrate()` 从 SQLite 读取项目与字幕，字幕编辑 300 ms 合并写入；切换项目会加载该项目自己的字幕集（ADR-006/017）。
- 新增 `persistence` / `persistenceError` / `cuesLoading` 状态；写失败或数据库不可用时项目页显示原因，不清空为「已保存」。
- `VITE_DEMO_FIXTURES=true` 的设计走查模式完全不读写数据库。

## [Unreleased] — 2026-11-27（Phase 2 设备检测）

### 新增

- Rust `get_hardware_profile`（`src-tauri/src/hardware.rs`）：`sysinfo` 读取 OS/CPU/内存/核心数，平台探测 GPU（macOS `system_profiler -json`，Windows `Win32_VideoController`），返回 `dataSource: "detected"`。
- `src/store/systemStore.ts`：检测状态 `idle / detecting / detected / unavailable / failed`，启动时自动探测一次，不持久化缓存。
- 工作台「当前设备」的「重新检测」真实生效；设置页「关于」新增「重新检测硬件」。

### 变更

- `HardwareProfile` 的 `osName` / `osVersion` / `cpuModel` / `gpuModel` 改为可空：平台没报告的字段为 `null`，界面显示「未检测」。
- `acceleration` 只列操作系统报告的**平台能力**（本机为 Metal），并注明「推理运行时未接入」；`platformRuntimeAvailability` 仍只有 CPU 可用。
- 浏览器预览无法调用 Tauri：状态为「无法检测」并给出原因，不回退任何缓存或推测值。
- `tracing` 过滤器同时匹配 `koesub_studio_lib`，Rust 日志不再被默认过滤器丢弃。

## [Unreleased] — 2026-11-27（P0 数据诚实纠偏）

按 `PROJECT_AUDIT.md` §6 的 P0 表清除以 Mock 冒充业务状态的实现；UI、设计系统、领域纯函数与失败语义保留。

### 变更

- 示例数据 `src/data/mockData.ts` → `src/fixtures/demoData.ts`，由 `demoFixturesEnabled`（`VITE_DEMO_FIXTURES`）控制，默认不加载；项目/任务/字幕/测试历史初始为空。
- `mockLabService.ts` → `labService.ts`：删除随机 RTF/内存/CER/WER 与写死识别文本，任何请求抛出 `Missing runtime dependency`，不产生指标或测试记录。
- `modelStore`：删除 `setInterval` 假下载、假 SHA-256 校验提示与暂停/续传/取消 action；测试历史默认为空。
- `modelCatalog`：`installed` 全部 `false`，删除预置 38% 暂停状态，兼容性全部 `not_tested`，未核对来源的 `sha256` 改为 `null` 并禁用下载。
- 硬件：删除 `mockHardware`，新增 `src/services/systemService.ts`（档案为 `null`）；Dashboard/Settings/实验室显示「未检测」，Metal/MLX/CoreML 不再声称可用。
- `NewProjectModal`：删除复制样片音轨的假检测与写死文件路径，改为 `NOT_IMPLEMENTED` 提示。
- 原文校对与字幕编辑的空状态：删除「打开样片项目」跳转按钮与样片文案，改为说明真实流水线未实现（Phase 6–8）。
- `engineState` 去掉 `"mock"`；`ModelVariant.sha256` 改为 `string | null`；`HardwareProfile.dataSource` 只剩 `"detected"`。
- 下载按钮在 `download_model` 实现前禁用并显示 `NOT_IMPLEMENTED`。

### 文档

- 消除 WORK_SPEC 第五节列出的冲突：`AGENTS.md` 阶段状态与 Mock 表述、`README.md` 能力表、`docs/architecture/MODEL_COMPATIBILITY.md` 的「远程 API 可用」与虚构兼容性表、`docs/development/PHASE_01_UI.md` 目标段、根 `PROJECT_SPEC.md` 与规格 24.5。
- 规格 24.5 改为「`docs/PROJECT_SPEC.md` 为唯一权威完整规格，根目录仅索引」，记录 ADR-015。
- 新增 `CLAUDE.md`（编码行为准则）；更新 `ARCHITECTURE.md`、`docs/architecture/{MODULES,DATA_FLOW,ERROR_HANDLING}.md`、`TASKS.md`、`DEVELOPMENT_PLAN.md`、`TEST_REPORT.md` §9。

### 验证

- `npx tsc -b` 退出码 0；`npm run build` 退出码 0（459.89 kB / gzip 138.46 kB）。

### 走查修复（同日）

- `ProjectsPage` / `DashboardPage`：0 个项目时不再显示「没有符合条件的项目」或空表头，改为独立空状态。
- `ModelCenterPage`：「可用运行时」改为从 `platformRuntimeAvailability` 派生（当前仅 CPU）；顶部横幅由「演示数据」改为「下载器未实现」。
- `labService` / `useLabRunner`：未实现的测试不再把进度推到 100%，保持 0% 以匹配「未执行」。
- `AGENTS.md`：顶部增加「第 0 步：先读 `CLAUDE.md`」。
- `ComparePanel`：多模型对比失败时把 `running`/`queued` 行改为「失败」并重置进度，不再停在「运行中」或显示 100%。

## [Unreleased] — 2026-11-27

规格合规性审查（依据修订后的 `docs/PROJECT_SPEC.md` 与 `docs/WORK_SPEC.md`），未改动业务代码。

### 新增

- `PROJECT_AUDIT.md`：当前进度、与规格第 1–24 章的差异、假数据与假状态清单（文件级）、代码质量问题、保护清单、P0–P3 纠偏方案。

### 变更

- `TASKS.md`：阶段状态改为「UI 与构建完成，但数据诚实不满足第 24.1 章」，下一次第一件事改为 P0 数据诚实纠偏。
- 审查结论：Phase 1 在 Mock 状态清除前不得标记 `COMPLETED`；模型目录中的假安装状态、假兼容性结论与截断 SHA-256 需先清理。

### 已知问题（未修复）

- 应用状态由 Mock 驱动（`src/data/mockData.ts`、`mockLabService.ts`、`modelStore.ts`、`labConfig.ts`）。
- 无 SQLite 持久化，项目/字幕/模型状态刷新即丢。
- 缺 `docs/` 下规格第 21 章要求的 6 份文档。

## [0.1.0] — 2026-11-26

Phase 1：完整 UI、交互与 Mock 引擎。

### 新增

**应用与设计系统**
- Tauri 2 + React 19 + TypeScript strict + Vite 7 + Tailwind CSS 4 工程骨架。
- 暗色优先的设计系统：CSS 变量、`@theme` 令牌、紫色 accent `#7c6df2`、语义色、动画与 `prefers-reduced-motion` 支持。
- 可折叠侧边栏、顶栏、命令面板（`⌘K`）、Toast、深浅主题、密度切换、减少动画。
- 全局 ErrorBoundary：渲染异常时显示错误摘要与重新加载入口，不白屏。
- HashRouter 路由，适配桌面打包后无服务器场景。

**领域与数据层**
- `domain/types.ts`：模型、变体、兼容性、项目、任务、字幕、ASR 候选、测试记录、硬件、设置等完整契约。
- 6 个模型条目（Kotoba Whisper v2.2、Qwen3-ASR-1.7B/0.6B、Qwen3-ForcedAligner-0.6B、Silero VAD、Qwen3-4B GGUF），含多量化、运行时、许可证与来源。
- 5 个 Mock 项目、3 个后台任务、15 条日中样片字幕、3 条历史测试记录、Mock 硬件画像。
- `domain/quality.ts`：字幕质量检查（时长、重叠、空文本、长句）。
- `domain/srt.ts`：日语 / 中文 / 日中双语 SRT 生成，可选 UTF-8 BOM。
- `lib/format.ts`：时间码、相对时间、字节、clock、`parseTimecode`。

**状态管理**
- `appStore`：设置、主题、侧边栏、Toast、命令面板；设置持久化到 `localStorage`。
- `projectStore`：项目、字幕、任务；字幕撤销/重做（50 步）、编辑历史（120 条）、拆分/合并/插入/删除、批量确认。
- `modelStore`：模型安装状态、模拟下载（开始/暂停/续传/取消/删除）、测试记录。

**页面**
- 工作台：统计卡、任务队列与暂停/续传/取消、硬件卡、最近项目、模型状态、处理记录。
- 项目：搜索、状态筛选、排序、网格/列表、新建项目（模拟音轨检测）。
- 模型中心：分类筛选、已安装筛选、下载队列、详情弹窗、删除确认、跳转实验室。
- 模型实验室：兼容性/推理测试、实时进度与日志、取消、指标、结果、多模型串行对比、历史记录、单条/全部 JSON 导出。
- 原文校对中心：双模型差异高亮、最终日语编辑、确认/忽略/无法辨认、批量确认、队列筛选、虚拟播放器、波形、快捷键、修改历史。
- 字幕编辑器：日中双语内联编辑、时间码编辑、拆分/合并/插入/删除、撤销/重做、质量检查、时间轴、SRT 导出弹窗与预览。
- 设置：外观、存储、推理与内存、本地翻译模型、隐私与输出、关于；恢复默认。

**Tauri 外壳**
- `get_build_info` 命令：版本、OS、架构、逻辑核数、debug 标记。
- `desktopBridge.ts`：仅在 Tauri 环境调用命令，浏览器预览返回 `null`。
- 应用图标生成脚本与全部平台图标；macOS 15+ 最低版本；Windows 下载式 WebView2 安装策略。

### 变更

- `projectStore.addProject` 不再切换 `activeProjectId`：新建项目后不会误显示样片字幕。
- 移除未配置依赖的 `lint` 脚本，避免提供无法执行的命令。
- 模型实验室对 `engineState: "coming_soon"` 的模型故意失败，返回 `Missing runtime dependency`，避免假成功。

### 修复

- 修正 Vite 缺少 `@` 别名导致生产构建失败的问题。
- 清理未使用 import 与 `ModelRecord | undefined` 类型错误。
- 修正波形时间刻度使用错误时长的问题。
- 统一下载进度为 0–100：修复 38% 的暂停下载被显示为 0% 的问题。
- 允许下载引擎尚未接入（`coming_soon`）的模型权重，并单独标记「引擎未接入」；测试仍会如实失败。
- 修复校对波形在没有扩展播放区间时整条被着色的问题。
- 编辑器移除右侧列因过窄而逐字换行的小时钟。
- 改为全本地模型路线：删除远程 OpenAI-compatible 端点、API Base URL、API Key 与上传授权开关（ADR-014）。
- 用官方 Qwen3-4B GGUF 替换虚构的 35B / Strata 条目，大小与 SHA-256 取自 Hugging Face LFS 元数据；兼容性如实标为 `not_tested`。

### 已知限制

- 未实现真实 FFmpeg / ASR / VAD / 对齐 / 翻译。
- 项目与字幕仅存于内存。
- 无自动化测试套件。
- SRT 通过浏览器下载导出。

### 安全

- 不读取 API Key，不提供远程上传通道。
- Tauri 能力仅授予 `core:default`，未开放文件系统或 shell。
