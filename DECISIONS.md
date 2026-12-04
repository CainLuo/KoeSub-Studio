# DECISIONS

记录影响架构、数据诚实与跨平台行为的决策。格式：背景 → 决策 → 影响。

---

## ADR-001：Phase 1 只做 UI，不做 ASR 命令行 PoC

- **背景**：规格明确要求「先把 UI 做完整，尤其是 Model Manager 与 Model Test Center」，完成后由用户实际查看再进入下一阶段。
- **决策**：Phase 1 不接入任何真实推理，不写独立 CLI。Rust 只提供 `get_build_info`。
- **影响**：UI 与数据契约先稳定；后续替换 Mock 引擎时不需要重写页面。代价是当前无法评估真实识别质量。

## ADR-002：Mock 结果必须可视标注，失败必须真实

- **背景**：模型测试最容易出现「假成功」——随机数伪装成精度指标。
- **决策**：
  - 每个 `TestRun` 带 `dataSource: "mock"`，界面显示 `MOCK` 徽章与说明。
  - 未安装 → `Missing model file`；运行时与变体不匹配 → `Runtime mismatch`；引擎未接入 → `Missing runtime dependency`。
  - 缺失指标保持 `null`，不补零、不伪造置信度。
- **影响**：用户能明确区分演示与真实能力；后续真实引擎只需返回同样结构并将 `dataSource` 改为 `"engine"`。

## ADR-003：兼容性只来自实测

- **背景**：产品规格禁止宣传式兼容性。
- **决策**：兼容性使用 `supported | supported_cpu | supported_accelerated | experimental | unsupported | not_tested | missing_dependency | insufficient_memory | coming_soon`；默认未验证为 `not_tested`。
- **影响**：模型中心与实验室的徽章语义一致；新增模型必须显式填写状态与备注。

## ADR-004：使用 HashRouter

- **背景**：Tauri 打包后加载 `file://` 或内置协议，BrowerRouter 需要服务器回退规则。
- **决策**：使用 `HashRouter`。
- **影响**：路由在桌面壳与浏览器预览中行为一致；URL 带 `#` 是可接受代价。

## ADR-005：zustand 而非 Redux / Context 树

- **背景**：状态分为设置、项目/字幕、模型三域，规模中等。
- **决策**：使用 zustand。`appStore` 使用 `persist`，仅持久化设置与侧边栏；`projectStore` / `modelStore` 保持内存态。
- **影响**：无 Provider 嵌套，页面按字段订阅；Phase 2 接入 SQLite 时替换 store 的持久化实现，不改 UI。
- **后续（ADR-017）**：`projectStore` 已改为 SQLite 持久化（内存仍负责编辑与撤销），`modelStore` 保持内存态直到 Phase 4。

## ADR-006：样片字幕只属于 `p-002`

- **背景**：Mock 项目列表有 5 个项目，但只准备了一套 15 条字幕。
- **决策**：`activeProjectId` 默认为 `p-002`，只有该项目显示字幕；Review / Editor 对其他项目显示明确的空状态，并提供「打开样片项目」。`addProject` 不切换 activeProject。
- **影响**：避免新项目显示不属于它的字幕，保持数据语义诚实。Phase 2 每个项目将拥有独立字幕集。
- **后续（ADR-017）**：`cues` 表按 `project_id` 归属，切换项目会加载该项目自己的字幕；新建项目仍不自动切换，避免打断当前编辑。

## ADR-007：字幕编辑以「快照历史」实现撤销

- **背景**：需要支持拆分、合并、插入、删除后的整体回退，逐字段 diff 难以覆盖结构变更。
- **决策**：每次变更前把整个 `cues` 数组压入 `past`（上限 50），`future` 保存重做；另用 `cueEditLog` 记录字段级修改用于「修改历史」展示。
- **影响**：实现简单、行为可靠；15–500 条字幕规模下内存可接受。超过千条后改为命令日志或结构共享。

## ADR-008：播放器与波形使用确定性 Mock

- **背景**：Phase 1 没有 FFmpeg，也没有真实媒体文件。
- **决策**：`useMockPlayer` 以 100 ms 步进推进虚拟播放头；`WaveformStrip` 使用固定几何生成波形。UI 明确标注「占位画面 / Phase 5 接入」。
- **影响**：播放、定位、字幕高亮、拆分定位等交互可以完整开发与验收；Phase 5 替换为真实 `HTMLVideoElement` + 峰值数据。

## ADR-009：SRT 导出使用浏览器下载

- **背景**：Tauri 原生「另存为」需要额外插件与权限。
- **决策**：Phase 1 用 `Blob` + `<a download>` 导出，UI 说明「文件直接写入下载目录」。编码固定 UTF-8，可选 BOM。
- **影响**：浏览器与桌面均可验证；Phase 11 改为 Tauri dialog + 文件系统写入，并支持批量目录导出。

## ADR-010：根目录 `PROJECT_SPEC.md` 作为索引而非副本

- **背景**：WORK_SPEC 14.1 要求根目录维护 `PROJECT_SPEC.md`，但已有权威长文 `docs/PROJECT_SPEC.md`。
- **决策**：根目录文件只放定位、阶段、不可变约束与权威链接，不复制 1766 行正文。
- **影响**：避免两份规格漂移；冲突时明确以 `docs/PROJECT_SPEC.md` 为准。
- **修订（2026-11-27，ADR-015）**：`docs/PROJECT_SPEC.md` 第 24.5 章原先要求根文件保持完整正文，已改为指向唯一权威文件，本 ADR 的索引式做法成为规格本身。

## ADR-011：模型实验室默认串行对比

- **背景**：目标设备 16 GB 内存，同时加载多个 ASR 模型可能 OOM。
- **决策**：多模型对比按顺序逐个 `runLabTest`，每次完成后写入历史。
- **影响**：总耗时更长，但结果稳定且与即将实现的真实内存策略一致。

## ADR-012：Tauri 权限最小化

- **背景**：Phase 1 不需要读写任意文件。
- **决策**：`capabilities/default.json` 仅授予 `core:default`；CSP 暂为 `null`，仅因本地资源与 Vite HMR。
- **影响**：接入模型下载器或文件系统前，必须显式增加权限并配置 CSP 白名单，记录到本文件。
- **后续（ADR-018）**：已首次扩权，仅增加 `dialog:allow-open`（原生文件/目录选择），CSP 仍为 `null`。

## ADR-013：Phase 1 的 API Key 只存内存（已被 ADR-014 取代）

- **背景**：设置页与 `docs/PROJECT_SPEC.md` 最终要求 API Key 写入系统安全存储，但 Phase 1 没有 Tauri 密钥链命令。
- **决策**：`appStore` 的 `persist.partialize` 在写入 `localStorage` 前把 `llmApiKey` 置空；界面上明确写「仅保留在本次会话内存中」。`resetSettings` 同时清空该字段。
- **影响**：刷新或重启后需要重新输入 Key，但绝不会把明文密钥落到 `localStorage`；另行记录：Phase 9 接入桌面端 Keychain / Credential Manager 后再恢复持久化，并保留本次迁移时的清理逻辑。
- **后续**：产品方向改为全本地推理后，设置项与 API Key 一并删除（ADR-014）；旧快照中的明文 Key 仍会在加载时清除。

## ADR-014：只做本地模型，不接外部 LLM API

- **背景**：原规格为「第一版优先支持外部 OpenAI-compatible API」，因此设置页出现过 Base URL / API Key / 远程端点模型。产品负责人明确要求应用自己下载模型、自己调用模型，不做需要外部 LLM 的中间层。
- **决策**：
  1. 删除远程端点模型、API Base URL、API Key 与上传授权开关；类型、默认设置、持久化迁移同步清理。
  2. 翻译模型默认使用官方 Qwen3-4B GGUF Q4_K_M（2,497,280,256 字节，SHA-256 来自 Hugging Face LFS 元数据），适配 16 GB 统一内存。
  3. 后续所有模型必须由应用下载、校验并本地加载；运行时不可用要如实失败，禁止回退到远程服务。
- **影响**：需要新增真实下载器（断点、SHA-256 校验）与 llama.cpp 运行时；在它们完成前，设置页明确标注「引擎未接入」，不会假装能翻译。`PROJECT_SPEC`、Phase 9 文档与模型兼容性表已同步。

## ADR-015：`docs/PROJECT_SPEC.md` 是唯一完整规格，根目录文件仅作索引

- **背景**：修订后的 `docs/PROJECT_SPEC.md` 第 24.5 章要求「根目录 `PROJECT_SPEC.md` 保持完整内容同步」，与 ADR-010 的索引式做法及实际文件（53 行索引）冲突。WORK_SPEC 第五节要求消除冲突而不是追加说明。
- **决策**：把规格第 24.5 章改为「`docs/PROJECT_SPEC.md` 为唯一权威完整规格，根目录 `PROJECT_SPEC.md` 只是索引，不复制正文」。根索引保留定位、阶段、不可变约束与冲突处理规则，并显式引用本 ADR。
- **影响**：不再存在两份正文需要同步，也就不会漂移；任何规格修订只改 `docs/PROJECT_SPEC.md`，并在 `CHANGELOG.md` 记录。
- **替代方案（未采用）**：把 1865 行正文复制到根目录，会立即出现双份维护和漂移风险。

## ADR-016：设备检测用 `sysinfo` + 平台命令，平台能力与运行时可用性分开

- **背景**：Phase 2 需要真实设备档案；规格要求兼容性只来自实测，禁止把平台能力当成可用后端。
- **决策**：
  1. 依赖 `sysinfo`（MIT）读取操作系统、CPU 型号与核心数、内存总量；macOS 用 `system_profiler -json` 取芯片名与 GPU，Windows 用 `Get-CimInstance Win32_VideoController` 取 GPU 名（`CREATE_NO_WINDOW`，不闪控制台）。
  2. `HardwareProfile.acceleration` 只列操作系统自报的能力（本机为 Metal），字段含义是「平台能力」，不是运行时可用性；实验室与模型中心的「可用运行时」仍只有 CPU，直到 Phase 4 有真实引擎。
  3. 平台没报告的字段序列化为 `null`，UI 显示「未检测」；浏览器预览抛 `HardwareProbeUnavailableError`，不回退缓存或 Mock。
  4. 探测状态放在 `systemStore` 且不持久化：缓存的档案会脱离它描述的机器。
- **影响**：新增依赖 `sysinfo` 与系统命令调用；`get_hardware_profile` 契约由 `src-tauri/src/hardware.rs` 与 `DesktopHardwareProfile` 双向镜像，字段变更需同步两处。
- **替代方案（未采用）**：`wgpu` 枚举适配器（跨平台但编译体积大）；`metal` crate（只覆盖 macOS）。

## ADR-017：SQLite 持久化使用 `rusqlite`，迁移按版本号顺序应用

- **背景**：规格第 15 章要求用 SQLite 保存项目、视频引用、音轨、ASR 结果、校对、时间戳、翻译、模型配置、任务状态与质量报告，并支持断点恢复；Phase 1 结束时这些状态只在内存里，刷新即丢失。
- **决策**：
  1. 依赖 `rusqlite` 0.40.2，启用 `bundled`（SQLite 自带编译，MIT / Public Domain）：三平台不依赖系统 SQLite 版本。代价是首次编译更慢、二进制更大。
  2. 数据库位于 `app_data_dir()/koesub.sqlite3`，开启 WAL 与 `synchronous = NORMAL`，读写不互相阻塞。
  3. 迁移文件为 `src-tauri/src/db/migrations/NNN_*.sql`，经 `schema_migrations(version, applied_at)` 记录；启动时只应用未记录的版本，每步在事务内完成。**已发布的迁移不得修改，只能追加新文件。**
  4. v1 建五张表：`projects`、`cues`、`settings`、`test_runs`、`model_files`。结构化列表（`audio_tracks`、`asr_candidates`、`issues`、`metrics`、`logs`）以 JSON 文本整列存储：它们总是整体读写，拆表只增加 join。
  5. 字幕按项目整体替换（`save_project_cues`），同一事务内刷新 `cue_count` / `review_count`；`cues.project_id` 带 `ON DELETE CASCADE`。
  6. `model_files.sha256` 允许 `NULL`（未校验就是 `NULL`，下载保持禁用）；`test_runs.data_source` 由 `CHECK` 限制为 `mock` / `engine`，Mock 结果永远不会被写成实测。
  7. 前端 `src/services/projectService.ts` 只做 `invoke` 桥接；`projectStore` 启动 `hydrate()`，字幕变更 300 ms 合并成一次写入，写失败与浏览器预览分别报 `persistence: "error"` / `"unavailable"`，界面显示真实原因，绝不清空成「已保存」。撤销/重做仍是内存快照（ADR-007），刷新后只保留已落库内容。
  8. `VITE_DEMO_FIXTURES=true` 的设计走查模式完全不读写数据库。
- **影响**：重启后项目与字幕保留；`settings` / `test_runs` / `model_files` 已建表但命令留到 Phase 3–4 接入；schema 变更必须新增迁移文件并提升 `SCHEMA_VERSION`；Rust 与 TS 两侧结构体/接口需同步修改。
- **替代方案（未采用）**：`tauri-plugin-sql`（仍要手写 SQL，且多一层插件权限与异步封装）；JSON 文件存储（无事务与索引，并发写风险高）。

## ADR-018：原生文件选择只授予 `dialog:allow-open`

- **背景**：Phase 2 要求用原生文件选择替换手动输入路径（新建项目导入媒体）与目录选择（设置页模型目录）；ADR-012 规定新增权限必须显式声明并记录。
- **决策**：
  1. 依赖 `tauri-plugin-dialog` 2.x（MIT），Rust 侧 `tauri_plugin_dialog::init()` 注册，前端 `@tauri-apps/plugin-dialog`。
  2. `capabilities/default.json` 只增加 `dialog:allow-open`：不开 `dialog:default`，不授予 save / message / ask / confirm，也不引入 fs 插件。选择器只返回路径，读写仍由后续命令负责。
  3. 文件与目录两个入口都在 `src/services/dialogService.ts`：`pickMediaFile` 按扩展名过滤视频/音频容器，`pickDirectory` 供设置页模型目录使用；取消返回 `null`，两者都不伪造路径。
  4. 浏览器预览抛 `FilePickerUnavailableError`，界面禁用选择按钮并说明「浏览器预览没有系统文件选择器」，不提供手动输入路径作为退路。
  5. `NewProjectModal` 的媒体路径改为只读展示，项目名可从所选文件名推导（同时处理 `/` 与 `\` 分隔符）；推导由显式按钮触发，选文件本身不改写名称。
  6. 提交创建前调用 `inspect_media_path`（`src-tauri/src/media.rs`）校验路径存在且是文件：WebView 无法 stat 路径，只有 Rust 能回答。不存在、是目录或无法校验时阻止创建，并在表单内显示原因，不写入数据库。
- **影响**：新建项目必须在桌面应用中完成；Phase 11 的「另存为」需要另行申请 `dialog:allow-save` 与 fs 权限，不能复用本 ADR 的开放范围。
- **替代方案（未采用）**：HTML `<input type="file">`（WebView 只给 `File` 对象，拿不到可持久化的绝对路径，且无法做原生目录选择）；`tauri-plugin-fs` + 手写路径输入（既不合规也不诚实）。

## ADR-025：下载源可选「官方」或「国内镜像」，镜像只换传输

- **背景**：运行时归档在 GitHub Releases、模型权重在 Hugging Face。本机实测 `huggingface.co` 直接超时、GitHub 时通时断，用户很可能卡在「下载不了」；应用此前只有原始地址。
- **决策**：
  1. 设置新增 `downloadSource: "official" | "mirror"`（默认 `official`）。来源只影响**从哪取**，不影响**取到什么**：两者都必须通过对目录里钉住的 SHA-256 才落盘或解压，镜像因此无法替换内容。
  2. 运行时：`RuntimeAsset` 同时带 `url` 与 `mirror_url`（GitHub 归档经 `ghproxy.net` 代理）；`install_runtime(component_id, source)` 按来源选 URL，未知来源报错而不是退回官方源。
  3. 模型：`src/domain/downloadSource.ts` 只把 `https://huggingface.co/…` 映射到 `https://hf-mirror.com/…`；其他地址原样返回，不为没验证过的地址编一个镜像。
  4. 界面在两处暴露同一个设置：模型中心（作用于模型下载）与设置 → 基础运行环境（作用于运行时安装），切换即写入设置快照。
  5. 镜像地址与版本一起写在代码里（不在运行时拼 URL）；换镜像要改代码并改 ADR，避免悄悄把一个不可信的域名塞进下载链路。
  6. 官方源失败后的降级是**显式的一键动作**，不是自动重试：安装/下载在官方源上真实失败后，界面出现「改用国内镜像」，点了才切换 `downloadSource` 并重跑同一请求；取消（用户自己停的）不出现这个按钮，因为它不是网络故障。切换后摘要校验规则不变。
- **实测（2026-11-29，同一台机器）**：
  - `https://ghproxy.net/<github release url>`：macOS arm64 归档 16.2 MiB 完整下载，SHA-256 `4804463f…` 与官方一致；应用内安装路径（`install_runtime` + 摘要校验 + 解压 + `--version`）跑通（93.7s，代理较慢）。
  - `https://hf-mirror.com/Qwen/Qwen3-4B-GGUF/resolve/main/Qwen3-4B-Q4_K_M.gguf`：302 到 xet CAS，带 `Range` 返回 206；应用内下载器的「取消 → 再续传」测试通过（4.02s）。
  - 官方 Hugging Face 在本机仍超时、官方 GitHub 时通时断 —— 这正是需要镜像的原因。
- **影响**：`AppSettings` 增加一个字段（设置是 JSON 快照，无迁移）；`install_runtime` 多一个参数；`modelStore.downloadVariant` 在发请求前重写 URL。`sha256` 未核对的变体仍然禁用，镜像不改变这一点。
- **替代方案（未采用）**：自动探测或失败后自动切换（镜像失败会变成静默重试，用户不知道自己在用第三方代理）；把镜像域名做成可编辑设置（等于让用户把任意 URL 塞进下载链路）；只换模型不换运行时（运行时同样在 GitHub，卡住的原因一样）。

## ADR-027：推理走本机 `llama-server` 子进程 + loopback HTTP，只接 CPU

- **背景**：ADR-024 让应用自己安装 llama.cpp，但实验室仍只会体检文件（ADR-022）。要在不链接 C 库、不引入新依赖的前提下拿到真实推理输出与真实耗时。
- **决策**：
  1. 不链接 `llama` C API，也不引入 `llama-cpp` crate：启动目录里的 `llama-server`，用已有 `ureq` 发 loopback HTTP。运行时升级只换二进制，不动编译产物。
  2. 端口由应用绑定 `127.0.0.1:0` 取得空闲端口后关闭、再传给 `--port`；不解析日志。竞态导致的失败会在启动阶段报错，不会静默连到别的进程。
  3. 加载时间 = 从 `spawn` 到 `/health` 返回 200（llama.cpp 加载期间返回 503）；首 token = 发出请求到 SSE 第一个 `delta.content`；总耗时 = 整次请求；峰值内存 = 监控线程每 100 ms 读子进程 RSS（`sysinfo`，已有依赖）。没有一项是估算。
  4. `-ngl 0` 固定 CPU（即使构建带 Metal），`-np 1` 单槽，`--no-warmup`：预热会多出一次无法归属的推理，并让 KV 预留翻倍。
  5. 子进程由 RAII 结构管理，`Drop` 里 `kill` + `wait` 并删临时日志，错误路径同样适用；错误信息只带 llama.cpp 日志末 6 行且剥掉模型目录，符合「日志不含绝对路径」。
  6. 提示词模板写在 Rust（`translation_prompt`）而不是 UI，保证同一句两次运行可比；`max_tokens` 固定 256。
  7. 只有成功生成才写 `test_runs`（`engine`）；缺模型 / 缺运行时 / 家族无适配器 / 后端不是 CPU 时直接返回原因，不落库。命令用 `spawn_blocking`，不阻塞 UI 线程。
- **影响**：文本模型的 `audioDurationMs` / `realTimeFactor` / CER / WER 仍为 `null`；`audioName` 为空，`referenceText` 存源句。取消正在生成的请求未实现（只有超时保护）；Metal / Vulkan 需要各自的实测与 ADR；Whisper 仍需 whisper.cpp 运行时与适配器。
- **替代方案（未采用）**：FFI 链接 llama.cpp（编译与分发成本高，且与「运行时由用户安装」冲突）；同步阻塞的 Tauri 命令（会卡 UI 线程）；解析 llama-server 日志拿 timings（脆弱，也拿不到首 token 在子进程内的时刻）。

## ADR-026：FFmpeg 从 shaka 的 GPL 静态构建下载，与 llama.cpp 同目录管理

- **背景**：Phase 5 音频管线要 `ffmpeg`（解码、重采样到 16 kHz 单声道）与 `ffprobe`（时长、声道探查）。ADR-024 已定「运行时随包不分发、应用内一键安装」。FFmpeg 官方不发布二进制，第三方构建的许可差异很大：带 `--enable-nonfree` 的产物不可再分发，不能进下载目录。
- **决策**：
  1. 来源固定为 `shaka-project/static-ffmpeg-binaries`，标签 `n8.1.2-2`（FFmpeg 8.1.2，2026 年构建）。它给每个平台发布**裸可执行文件**（无归档）：`ffmpeg-osx-arm64`、`ffprobe-osx-arm64`、`ffmpeg-osx-x64`、`ffprobe-osx-x64`、`ffmpeg-linux-x64`、`ffprobe-linux-x64`、`ffmpeg-win-x64.exe`、`ffprobe-win-x64.exe`，全部在 GitHub Releases 上，因此现有的 `ghproxy.net` 镜像直接适用。
  2. 许可为 **GPL-3.0-or-later**：实测 `ffmpeg -version` 的 configuration 含 `--enable-gpl --enable-version3`，不含 `--enable-nonfree`。可再分发，但带 GPL 义务。
  3. 本项目**不打包、不链接、不修改** FFmpeg：二进制不入仓、不进安装包，由用户点「一键安装」后从上游下载；应用只以子进程执行 `ffmpeg` / `ffprobe`，属于独立程序的聚合（mere aggregation），项目自身代码不受 GPL 传染。面板已经显示 `GPL-3.0-or-later` 与上游发布页链接，用户能看到自己在装什么、从哪来。
  4. 每个平台的两个文件各自钉住**实测** SHA-256 与字节数；官方源与镜像指向同一字节，摘要相同，镜像只换传输（同 ADR-025）。一个组件可以包含多个文件（`RuntimeAsset.files`），ffmpeg 与 ffprobe 必须都装好，缺一个整次失败，不留半套。
  5. 新增 `ArchiveKind::Raw`：下载完直接落到 `runtimes/ffmpeg/<version>/<name>`，unix 补 0755；仍然走 `.part` + Range 续传 + 摘要校验 + staging 目录 rename，和归档路径同一套保证。
  6. 若将来要在安装包里内置 FFmpeg，或改成链接 libav*，必须重新评估：那时 GPLv3 的源码提供义务会落到本项目，应改用 LGPL-only 构建或自建。
- **实测**（2026-11-29，darwin arm64 下载与校验，其余平台下载后在 Mac 上计算 SHA-256）：

  | 平台 | 文件 | 字节 | SHA-256 |
  | --- | --- | --- | --- |
  | macos-aarch64 | `ffmpeg-osx-arm64` | 34,833,592 | `bae78d9849a6e99eadcc83872f4de68adbd149d0847290bbada612d25c12f15e` |
  | macos-aarch64 | `ffprobe-osx-arm64` | 34,641,944 | `e510a6099182ab55ab062f7e29d3662e587a954a39d0bbae0c6aa3ad110b5478` |
  | macos-x86_64 | `ffmpeg-osx-x64` | 42,745,472 | `241c8d5718ceb8b6741887cc13b70cf2b07bf5393356407c83fafe798d0b0930` |
  | macos-x86_64 | `ffprobe-osx-x64` | 42,555,344 | `c5a93f563e7b3e27b73af99aaa1b06db4140c6ed2ae0e1baa2819f648b0dc87e` |
  | linux-x86_64 | `ffmpeg-linux-x64` | 48,299,480 | `9eac5b2b5076db5ff853a6fa0dcd6b8de7d0cac8481eadda6c47cd935825f1ee` |
  | linux-x86_64 | `ffprobe-linux-x64` | 48,090,488 | `065d3c56926052a76e884c4e4b51b7d95248da9391ab7effdcca6b94ceab98cf` |
  | windows-x86_64 | `ffmpeg-win-x64.exe` | 53,738,496 | `e86f2793c73ae6ab4256428a7b5a75a3d323fcd743a7272a948e77f916a87da0` |
  | windows-x86_64 | `ffprobe-win-x64.exe` | 53,534,208 | `ec5099f30ff7b151ef6db4b2d4e7fcc97660c8b82a184567daa4c8eb6ed2eb5a` |

- **备选方案（未采用）**：
  - `eugeneware/ffmpeg-static`：macOS 构建的 configuration 含 `--enable-nonfree`，产物不可再分发（实测 b6.1.1）——直接排除。
  - `evermeet.cx`：macOS 静态构建质量好，但只有官方直链、没有 GitHub 镜像，且只有 macOS，满足不了「官方源 + 国内镜像」。
  - `BtbN/FFmpeg-Builds`：许可干净的 LGPL 变体，但只发 Linux/Windows，没有 macOS。
  - `ffbinaries-prebuilt`：GitHub 托管，但 macOS 只有 x64、版本停在 6.1（2023），Apple Silicon 要 Rosetta。
  - Homebrew / Conda：动态依赖一串 dylib，不是单文件，塞不进 `runtimes/` 目录模型。
- **影响**：FFmpeg 是当前目录里最大的下载（macOS arm64 约 66 MiB）。上游删除该 tag 时安装会以 HTTP 4xx 失败并说明原因；升级要重新实测摘要并改本 ADR。本次只交付「装得上」，音频抽取仍未实现，Phase 5 接入时直接执行 `runtimes/ffmpeg/<version>/ffmpeg`。

## ADR-024：基础运行环境由应用一键下载安装，不随包分发

- **背景**：Phase 4/5 需要 llama.cpp（GGUF 推理）与 FFmpeg（音频管线）。此前实际上的做法等于让用户自己去 GitHub 找构建、解压、放到 PATH，或者在应用里手工指路径：模型已经有应用内下载器（ADR-019），运行时却没有，界面上的 `Missing runtime dependency` 因此长期无法消除。规格 §1327 也把「模型权重、FFmpeg 和大型推理运行时独立管理」写成要求。
- **决策**：
  1. 运行时**不随包分发，首次使用时一键安装**：`runtimes.rs` 的目录固定上游构建号、每个平台的归档 URL、归档字节数与 SHA-256。目录里没有该平台归档就显示「该平台未提供」并禁用按钮，不退化成猜测或别的构建。
  2. 安装复用模型下载器（ADR-019）：`Range` 续传、下载中写 `.part`、按钉住的摘要校验、成功后 `rename`。校验失败删归档且不写安装记录，取消保留 `.part` 以便继续。
  3. 解压只写**暂存目录** `runtimes/<component>/.staging-<version>`：tar.gz 用 `tar` + `flate2`，zip 用 `zip`；`unpack_in` / `enclosed_name` 拒绝绝对路径、`..` 与指向目录外的链接，一次拒绝就整次安装失败。上游归档若只包一层版本目录就摊平，二进制落在安装根目录。
  4. 只有 `llama-server` / `llama-cli`（Windows 为 `.exe`）全部存在时才把暂存目录 `rename` 成 `runtimes/<component>/<version>`，并给它们 `0o755`。缺一个就是失败，不记录、不留半套。
  5. 安装记录写入新表 `runtime_components`（迁移 v3，`SCHEMA_VERSION = 3`）；`list_runtimes` 同时检查二进制仍在磁盘上，记录在而文件没了显示「文件缺失」，不显示「已安装」。
  6. 移除只删应用自己安装、且路径位于 `app_data_dir()/runtimes` 内的目录，然后删记录；模型目录不受影响。
  7. 许可与来源随界面展示：llama.cpp 为 MIT，归档里的 `LICENSE` 一并解压；`source_url` 指向固定 tag。
  8. FFmpeg 暂不进目录：官方不发布 macOS 二进制，常见静态包是 GPL 构建，需要单独的许可与来源决定。机制已经通用，补 FFmpeg 是「加一个目录条目 + 一份 ADR」，不是改代码。
- **影响**：新依赖 `tar`、`flate2`、`zip`（均 MIT/Apache，纯 Rust，不调系统解压工具）。新增命令 `list_runtimes` / `install_runtime` / `cancel_runtime_install` / `remove_runtime` 与进度事件 `runtime-install-progress`；迁移 v3。设置页新增「基础运行环境」面板。实验室的推理检查仍报 `Missing runtime dependency`，因为缺的是**适配器**（加载模型与生成字幕的代码），不是二进制。
- **替代方案（未采用）**：把 llama.cpp 打进安装包（体积、每个架构一份、签名与公证成本高）；让用户填二进制路径（就是现状，要求用户自己找构建）；安装时执行上游脚本（不可审计、跨平台不可控）。

## ADR-023：字幕保存走系统对话框 + Rust 写入，只授予 `dialog:allow-save`

- **背景**：导出一直用浏览器 `Blob` 下载，桌面应用里不会弹保存对话框，文件去向由 WebView 决定；`TESTING.md` B-09（原生保存后的编码/文件名）因此一直无法验证。
- **决策**：
  1. 前端用 `@tauri-apps/plugin-dialog` 的 `save()` 选路径，取消返回 `null`，不写任何文件。
  2. 新命令 `write_subtitle_file(path, contents)` 只做「把给出的 UTF-8 字节写到路径」：不拼接扩展名、不改换行、不增删 BOM——BOM 已经在 `buildSrt` 里定好，预览与磁盘字节一致。
  3. 父目录不存在或目标是目录时直接报错，不自动建目录（用户找不到自己没选过的目录）。
  4. 能力文件只新增 `dialog:allow-save`，不引入 `fs` 插件：写文件走我们自己的命令，权限面比开放 `fs:allow-write` 小。
  5. 浏览器预览没有系统对话框，仍然下载；界面文案区分「已保存」与「已下载」。
  6. 批量导出（后续补充）：`export_subtitles(directory, files, overwrite)` 一次写同一目录；每个文件先写成隐藏的 `.<name>.koesub-part` 再 `rename`，中途失败不会留下半截字幕；文件名必须是裸名（拒绝 `/`、`\\`、`..`），整批不允许重名（忽略大小写），目录不存在时不自动创建；目录里已有同名文件且未确认时整批拒绝，确认后才覆盖。`plan_subtitle_export` 只返回会被覆盖的名字，不写任何东西。
  7. 批量导出的文件名前缀存进设置快照（`exportFileNamePrefix`），`settings` 表是 key/value JSON，不需要新迁移；前缀只在前端拼接，含 `/` 或 `\\` 时禁用导出按钮，后端仍会独立拒绝。
- **影响**：`ExportModal` 的导出变为异步（逐个变体弹对话框，取消则停止后续），按钮在写入时禁用；新增 `src/services/exportService.ts`。批量写到同一目录由 `export_subtitles` 承担，未实现部分只剩 ASS / 纯文本与 CRLF。
- **替代方案（未采用）**：`@tauri-apps/plugin-fs` 的 `writeTextFile`（需要更宽的 `fs` 权限）；前端直接 `Blob` + `download`（就是现状，无法选位置）。

## ADR-022：兼容性体检只报告实测，`test_runs` 增加 `inspection` 来源

- **背景**：Phase 4 要求模型测试中心把结果写入 `test_runs`。但本版本没有可用的推理运行时（llama.cpp / ONNX Runtime 适配器尚未接入），而规格同时禁止伪造指标。若把「没跑成」当记录写，历史里就会出现在没有测量的数据；若完全不写，测试中心永远没有真实记录。
- **决策**：
  1. 拆出**兼容性体检**：检查 `model_files` 安装记录、文件是否在磁盘上、文件大小是否与记录一致、GGUF 头部（magic / 版本 / 架构 / 张量数）、头部 `general.file_type` 与目录量化是否对应、模型大小与本机内存、请求的后端是否在变体发布列表里。全部来自真实文件与真实平台事实。
  2. 推理运行时缺失作为**一条明确的失败检查**返回（`Missing runtime dependency: …`），因此当前体检结果状态总是 `failed`；没有加载模型，也没有任何推理指标，`metrics` 全部为 `null`。
  3. `test_runs.data_source` 扩为 `mock | engine | inspection`，迁移 v2 重建表并原样搬运已有行。体检记录标 `inspection`，界面显示「文件体检」，不会被读成真实推理。
  4. 记录由后端写入并回读（`list_test_runs` / `clear_test_runs`），历史不再只存在内存。日志按检查项逐条写入，包含文件名而**不**包含绝对路径。
  5. GGUF 头部解析自己写（`src-tauri/src/gguf.rs`），不引入新依赖：只读头部，跳过不用的元数据，设有 64 MB 元数据上限与数组深度上限。无法命名的 `file_type` 保留原始数字，不猜名字。
- **影响**：`SCHEMA_VERSION` 升到 2；`TestRun.dataSource` 增加一个取值，`HistoryPanel` / `LabResultPanel` 按来源显示徽章；体检记录里 `audioName` 为空、`transcript` 为空。推理测试路径不变（仍抛 `EngineUnavailableError`，不写记录）。
- **替代方案（未采用）**：把体检结果标成 `engine`（会在历史里冒充真实推理）；只返回不落库（历史仍是内存态，B-08 无法关闭）；在体检里伪造加载时间与 RTF（直接违反数据诚实）。

## ADR-021：前端单元测试用 Vitest + jsdom，不引入浏览器端到端

- **背景**：`TESTING.md` 的 B-01～B-06 都是前端分支（设置读写失败、下载失败分类、项目合并写入、纯函数、非桌面环境报错、实验室桩），此前只能靠人工点。ADR-019 §11 当时明确「不引入前端测试框架」，于是这些分支一直没有断言。
- **决策**：
  1. 依赖 `vitest` + `jsdom`（均为 devDependencies，MIT）：跑在真实 ESM 与 Vite 解析下，`@/*` 别名与 `tsconfig.app.json` 一致；`environment: "jsdom"` 是因为 store 会读 `window.localStorage`，service 会问 `isTauri()`。
  2. 独立 `vitest.config.ts`，不合并进 `vite.config.ts`：测试不需要 React/Tailwind 插件，避免测试环境与打包配置互相牵连。
  3. 测试文件与被测模块同目录（`src/**/*.test.ts`），`npm test` 跑一次全量；`tsc -b` 也检查它们，所以测试代码的严格类型与源码一致。
  4. 断言落在真实产物上：zustand store 最终 state、写入参数、抛出的错误类型与文案；只 mock `src/services/` 这一层（系统能力的边界），不 mock 被测逻辑。
  5. 不引入 Playwright/Cypress：真实窗口点击、系统文件对话框与下载链路仍按 `TESTING.md` 的 M 项人工验收，不做合成输入。
- **影响**：B-01～B-06 变为 A-17～A-23；`remove_model_files` 的 B-07 由 Rust 侧 A-24 覆盖。前端测试增加约 1 个 devDependency 树，只在开发期安装，不进构建产物（`npm run build` 产物体积未变）。
- **替代方案（未采用）**：`node --test` + Node 原生类型剥离（无法解析 `@/*` 别名，也不提供 DOM 全局，store 与 service 一导入就报错）；Playwright 组件测试（为几个纯逻辑分支引入浏览器与下载量，代价过大）。

## ADR-020：设置存 SQLite 的 `settings` 表，不再用 zustand `persist`

- **背景**：Phase 1 把设置写进 `localStorage["koesub.app"]`；Phase 2 建了 `settings` 表却一直没用（`TASKS.md` §3 列为限制）。清浏览器数据或换机器就丢配置，旧快照里还可能残留已删除的 `llmApiKey`。
- **决策**：
  1. 桌面端：`load_settings` / `save_settings` 把整份 UI 快照作为一个 JSON 值存在 `settings` 表的 `app_settings` 行；key/value 表可按 key 扩展，不需要新迁移。
  2. Rust 不镜像 `AppSettings` 的形状：新增一个设置只改前端，不动 SQL 与 Rust。
  3. 浏览器预览没有数据库，`settingsService` 用 `localStorage["koesub.settings"]`：真实存储，但不是应用数据目录，界面不声称「已存到数据库」。
  4. 读取时只保留当前 `AppSettings` 认识的键（`knownSettings`），旧构建的字段与 `llmApiKey` 自然被丢弃，不再需要写回清理逻辑。
  5. 窗口布局（侧边栏折叠）属于本机 UI 状态，留在 `localStorage["koesub.layout"]`，不占设置行。
  6. 改动 300 ms 合并写入；写失败在设置页顶部显示原因，并说明「只在本次运行有效」，不假装已保存。
- **影响**：设置首次真正落库；升级后旧 `koesub.app` 快照被删除且不再读取（浏览器预览的旧设置因此回到默认一次）。`test_runs` 仍未接入命令（等 Phase 4 有真实引擎）。
- **替代方案（未采用）**：继续用 `localStorage`（与「本地优先、数据在应用目录」冲突）；每个设置一列（每次新增都要迁移）；把设置塞进 `projects` 表（概念混淆）。

## ADR-019：模型下载用 `ureq` + `sha2`，`.part` 校验通过后才原子落盘

- **背景**：模型中心此前只有元数据，下载按钮是 `NOT_IMPLEMENTED`；规格要求应用自己下载模型、校验完整性并支持断点续传（ADR-014）。
- **决策**：
  1. HTTP 客户端用 `ureq` 2（rustls，MIT/Apache-2.0），跑在 blocking 线程池。不引入 `reqwest` + tokio：下载是单流顺序写盘，不需要 async 生态，体积与编译时间都更小。
  2. 哈希用 `sha2`（MIT/Apache-2.0），流式读取，2.3 GiB 也不需要整块进内存。
  3. 目标路径 `settings.modelDirectory/<fileName>`（支持 `~` 展开、必须是绝对路径）；临时文件放同目录 `<fileName>.part`，所以 `rename` 是原子的，崩溃不会留下半个「已安装」文件。
  4. 续传：有 `.part` 时发 `Range: bytes=<len>-`；206 追加，200 说明服务器忽略了 Range → 截断重写，416 视为已下完直接校验。
  5. 校验：SHA-256 不匹配删除 `.part` 并返回期望与实际摘要；`sha256` 为 `null` 的变体在命令层直接拒绝。
  6. 安装状态以 `model_files` 行为准（`installed_at` / `verified_at` 由 SQL 生成）；删除变体同时删文件与行。推理运行时不在模型目录内，因此不会被误删。
  7. 取消 = 保留 `.part` 的暂停，下次 `download_model` 接着下。不另设 pause/resume 命令，避免两条状态机。
  8. 进度用 `model-download-progress` 事件（每 256 KiB 一次），前端 store 不做定时器推算。
  9. 取消与失败必须可区分：`download_model` 拒绝 `DownloadFailure { kind: cancelled | failed, message }`，前端按 `kind` 显示「已暂停 · 可续传」（`.part` 保留，进度按磁盘长度上报）或「下载失败」。不用错误文案匹配来判断，也不把取消当成失败。
  10. 只安装单文件变体：`DownloadRequest.files` 为完整文件列表，`len() != 1` 在传输前拒绝，避免只下第一个文件就写入 `model_files` 行。
  11. 命令层测试用 `tauri` 的 `test` feature（只写在 dev-dependencies，不进发布包）：`MockRuntime` + 内存 SQLite 建无窗口 App，直接 `block_on(download_model(...))`，把失败分类、`.part` 保留与 `model_files` 行都变成可断言的事实。代价是 `download_model`、`resolve_directory` 与 `remove_model_files` 泛型到 `R: Runtime`；用 `cargo build --lib` 单独确认发布配置仍编译。当时未引入前端测试框架，该缺口已由 ADR-021 补齐。
- **影响**：下载需要真实网络；本机到 `huggingface.co` 超时，实际拉取未验证（见 `TEST_REPORT.md` §13）。下载队列、限速、分片并发未实现。
- **替代方案（未采用）**：`reqwest`（async + tokio，功能过剩）；`tauri-plugin-http`（大文件流经前端，内存与可靠性更差）；shell 调 `curl`（跨平台与错误处理不可控）。

## ADR-028：产品收敛为「本机 whisper.cpp 日语识别」单一链路

- **背景**：项目原有的实验室、原文校对、双语翻译、强制对齐、VAD、仪表盘与演示数据把界面和后端撑得很大，但用户真正需要的只是「下载模型 + 基础环境 → 识别视频里的日语人声 → 转成文字」。与此同时 ASR 本身完全没有适配器，核心功能反而是空的。
- **决策**：
  1. 删除实验室、校对、翻译、对齐、VAD、仪表盘、命令面板、播放器、fixtures 与硬件检测；只保留工作台、项目结果、模型、设置四个路由。
  2. ASR 通过**用户本机安装的 `whisper-cli` 子进程**接入：不新增 Rust 依赖、不链接 C API、不在应用内执行 `brew install`（系统级改动）。检测顺序为应用 runtime 目录 → Homebrew → `/usr/local/bin` → PATH；缺失时给出可复制的安装命令与重新检测按钮，绝不显示为已安装。
  3. 音频抽取复用已有的 FFmpeg 运行时（16 kHz 单声道 PCM WAV），`runtimes.rs` 删除 llama.cpp，只保留 FFmpeg。
  4. 模型改为 `ggerganov/whisper.cpp` 的 GGML：turbo Q5_0（默认，574,041,195 B）与 large-v3 Q5_0（1,081,140,203 B）。Kotoba 仓库没有 GGML 权重，已核实后从目录移除。
  5. `SubtitleCue` 收敛为 id / order / startMs / endMs / japanese；`Project` 去掉 `reviewCount` 与 `audioTracks`。数据库保留旧列不删：迁移历史必须保持可重放，删除列需要重建表且没有收益。
  6. 旧 ADR（模型实验室、llama.cpp 推理、多模型兼容性体检、双语导出）在与其冲突处由本 ADR 取代；ADR-019（下载器）、ADR-024/025（运行时与镜像）继续有效。
- **影响**：代码量与界面面积显著下降；识别质量取决于用户安装的 whisper.cpp 版本与所选 GGML 权重。没有 whisper.cpp 的机器只能看到检测结果和安装指引，无法识别。模型哈希只在本地实测后启用下载，因此目录中 `sha256: null` 的变体保持禁用。
- **替代方案（未采用）**：把 whisper.cpp 作为 vendored C 依赖链接（增加构建复杂度与分发许可负担）；通过 Homebrew 自动安装（未经允许修改用户系统）；继续用 llama.cpp 做翻译（与本轮只做识别的目标无关）。

## ADR-029：恢复本地自动翻译与日中双语校对（补记）

- **背景**：ADR-028 为收敛删除了翻译与校对，但用户随后明确核心链路是「识别日语人声 → 翻译 → 中日双字幕 → 字幕校正」，只保留识别并不完整。
- **决策**：
  1. 保留逐条原文校对与日中双语编辑；`SubtitleCue` 恢复 `chinese` 与 `status`。
  2. 翻译使用本机 `llama-server`（llama.cpp b12843）+ Qwen3-4B Q4_K_M，不接远程翻译 API；每个项目只加载一次模型，8 条一批，要求等长 JSON 数组。
  3. 任何一批失败或条数不符，整次翻译不写入；成功时只写 `chinese`，不修改日语原文与校对状态，之后仍可人工改。
  4. 导出保留日中双语 SRT 与 TXT；识别、翻译、校对都只在本机完成。
- **影响**：需要额外下载约 2.3 GB 的翻译模型；翻译质量与速度取决于本机 CPU。真实翻译尚未在本机实测（见 `TASKS.md`）。
- **替代方案（未采用）**：远程翻译 API（上传字幕、需要网络与密钥，违背本地优先）；每条字幕单独起一次 llama-server（模型重复加载，慢一个数量级）。

## ADR-030：识别前可选人声加强，默认开启

- **背景**：动画、影视与会议音轨常带背景音乐和环境噪音，直接影响 Whisper 的日语识别；用户要求能在设置里控制，并尽量排除背景音干扰。
- **决策**：
  1. `AppSettings` 新增 `vocalEnhancement`（设置以 JSON 保存，无 schema 迁移），默认 `true`；老设置快照缺少该键时按开启处理。
  2. FFmpeg 提取阶段按声道数处理：≥2 声道先用 `dialoguenhance=original=0.2:enhance=1:voice=2` 提取对白，单声道跳过；随后统一接 `highpass=f=90,lowpass=f=8000,afftdn=nr=18:nf=-30:tn=1,speechnorm=e=6.25:r=0.0001:l=1`。
  3. 关闭开关时不加任何 `-af`，与原行为一致；识别仍是一次整轨运行，不按 30 秒切片（30 秒是 Whisper 内部窗口）。
  4. 不引入 ML 源分离、不新增运行时或模型；这意味着与对白同时出现的音乐可能仍有残留，界面与文档不承诺完全消除。
- **影响**：长音轨多一次滤波开销，但仍在同一次 FFmpeg 提取里完成；对白提取会改变送入 Whisper 的音频，因此默认开启但可关闭对照。
- **替代方案（未采用）**：Demucs / MDX 等人声分离模型（需额外 Python 或 ONNX 运行时与数百 MB 权重，超出当前核心链路）；`arnndn`（需要额外 RNNoise 模型文件，当前无来源与哈希）；应用层 30 秒切片（引入偏移合并与跨段断句，收益不明确）。

## ADR-031：可选的 HTDemucs 人声分离（ONNX Runtime）

- **背景**：ADR-030 的 FFmpeg 链只能压制噪声和宽声场音乐，无法处理与对白重叠的音乐。用户明确要求提供 ML 人声分离，是否启用由用户决定。
- **决策**：
  1. 引入 `stem-splitter-core` 1.2.0（MIT / Apache-2.0，纯 Rust 封装 ONNX Runtime），关闭默认 GPU 特性，只跑 CPU。
  2. 模型为 `gentij/htdemucs-ort` 的 `htdemucs.ort`（209,884,896 B，SHA-256 `09dc1655…bec729`），作为模型目录的第三类 `separation`，走现有下载器、镜像与哈希校验。
  3. 设置项 `mlSeparation` 默认关闭。开启后先提取 44.1 kHz 立体声，分离出 vocals，再转 16 kHz 单声道并接降噪链；关闭时完全走原有路径。
  4. 模型文件由应用下载并校验后，硬链接（跨卷则复制）到 `stem-splitter-core` 的缓存名 `HTDemucs-ORT-<sha8>.ort`；每次使用前再次校验 SHA-256。
  5. 分离失败不回退到普通音轨，直接报告真实原因并提示关闭 AI 分离；不静默降级。
- **影响**：新增约 210 MB 模型下载与 ONNX Runtime 动态库，应用体积和构建时间增加；htdemucs 会临时写出四个 44.1 kHz stem，长视频磁盘占用高；分离阶段没有中断 API，取消要等当前分离返回。`stem-splitter-core` 每次运行仍需拉取一份小 manifest，离线时即使模型已缓存也会失败。
- **替代方案（未采用）**：MDX-Net 63 MB 模型（体积更小，但 Rust 侧没有现成封装，需要自己实现 STFT/iSTFT 与分块）；Python Demucs（引入 Python 运行时，违背单机无额外环境的目标）；`sherpa-onnx` C API（Rust crate 尚未暴露 source separation，需要手写 FFI）。

## ADR-032：三处推理默认走 GPU；macOS 不用 MLX

- **背景**：用户明确表示不接受推理长期占用 CPU（会妨碍同时做别的事），要求识别、翻译与 AI 分离都尽量跑在 GPU 上，并质疑 macOS 是否应该改用 MLX。
- **决策**：
  1. **翻译**：`llama-server` 启动参数由 `-ngl 0` 改为 `-ngl 99`，把全部层卸载到 GPU；macOS 的 b12843 构建自带 Metal 后端（`--list-devices` 实测 `MTL0: Apple M2 Pro`）。CPU-only 构建会忽略该参数，因此 Windows / Linux 的 CPU 包行为不变。
  2. **识别**：`whisper-cli` 本来就不传 `-ng`，默认启用 GPU 后端；本轮不新增参数，只在文档里把事实写清。
  3. **AI 分离**：`stem-splitter-core` 在 macOS 上编入 `coreml` 特性（`[target.'cfg(target_os = "macos")'.dependencies]`），库按 `CoreML → XNNPACK → CPU` 顺序探测，探测失败会写入 7 天的 EP 健康缓存并回退 CPU，不会让一次分离直接失败。
  4. **不使用 MLX**：MLX 是 Apple 自有的数组框架，可用的推理实现都在 Python（`mlx-lm`、`mlx-whisper`、`demucs-mlx`）或 Swift（`demucs-mlx-swift`），权重是另一套 safetensors；llama.cpp 没有 MLX 后端。改用 MLX 意味着三个模型各接一套 Python / Swift 运行时与权重格式，与本项目「单个原生二进制的本地工具」边界冲突，而 Metal 已经覆盖同一块 GPU。
  5. **Windows / Linux 的 GPU 构建暂不加入目录**：官方 b12843 提供 CUDA 12.4 / CUDA 13.5、Vulkan、ROCm、SYCL、OpenVINO 等包，但要按显卡厂商（NVIDIA→CUDA、AMD/Intel→Vulkan）分派，必须先在本机按项目规则实测每个归档的大小与 SHA-256，并在 Windows 实机确认 `llama-server` 能启动；本轮只完成 macOS 与「不宣称未验证」的记录。
- **影响**：macOS 上三条链路都不再抢 CPU 核；显存 / 统一内存需要容纳 2.3 GB 的 Qwen3-4B 与 210 MB 的 HTDemucs。实测 HTDemucs 走 CoreML 比 4 线程 CPU 略慢（5 秒合成立体声：CoreML 预热后 39.4 秒，CPU 32.4 秒，首次 CoreML 还要 106 秒做模型特化），这是「让出 CPU」的代价，不是速度优化；需要更快时可设 `STEMMER_EP_DISABLE=coreml` 回到 CPU。
- **Windows / Linux 按需下载（2026-12-01 补记）**：`src-tauri/src/gpu.rs` 按 OS 探测显卡（Windows `Win32_VideoController`、Linux `/sys/class/drm/*/device/vendor` 的 PCI ID、macOS `system_profiler`），优先离散卡：NVIDIA→CUDA，AMD/Intel→Vulkan，无识别卡→CPU 包。`runtimes.rs` 的 `asset_for(component, os, arch, backend)` 会把 GPU 构建当成优化：目录里没有对应 pin 时退到下一级（Vulkan→CPU），所以不会把平台报成「不支持」。Vulkan 包已实测并 pin（39,399,534 B，SHA-256 `36c21a6…826`）；CUDA 包（763 MB）尚未本地量测，NVIDIA 机器暂时走 Vulkan，量测完成后再加。混合卡机器只装一个后端（Vulkan 也能给 NVIDIA 用，必要时用 `-dev` 选卡）；不下载每个卡各一套，避免 800 MB 重复下载与两套引擎。
- **替代方案（未采用）**：把翻译换成 `mlx-lm`（需 Python 与 MLX 权重）；为 Windows 直接填入 release 页面公布的摘要而不本地实测（违反 §3.1 数据诚实）；用 `-ngl 0` 保持 CPU（正是用户拒绝的行为）。

## ADR-033：测试分层与 GitHub Actions（macOS + Windows）

- **背景**：项目此前只有 `cargo test --lib` 与 8 个 Vitest 纯逻辑测试，没有任何组件/页面测试，也没有 CI；`TESTING.md` 的 A 表仍指向已删除的实验室测试，Windows 侧从未编译或运行过。用户要求补齐 UI Test、单元测试与自动化测试，并要一个能产出 macOS `.dmg` 与 Windows `.exe` 的 GitHub Action。
- **决策**：
  1. **组件测试用 Testing Library + jsdom**：新增 `@testing-library/react` 16、`@testing-library/user-event` 14、`@testing-library/jest-dom` 6，`vitest.config.ts` 的 `include` 扩到 `*.test.tsx` 并加 `src/test/setup.ts`（jest-dom 匹配器 + `cleanup`）。测试只断言真实渲染出的文案与 `aria-*` 状态，不 mock 组件本身。
  2. **不 mock 产品逻辑**：组件测试 mock 的是服务层（`asrService`、`projectService`、`modelService`、`runtimeService`、`dialogService`、`mediaService`、`settingsService`），store 与页面用真实实现，因此测试同时覆盖 store 的状态迁移。
  3. **桌面选择器不绕过**：`NewProjectModal` 的路径输入是只读的，测试 mock `pickMediaFile` 并点击「选择文件」，不向只读输入框伪造 `change` 事件，否则测到的是用户做不到的操作。
  4. **Rust 补命令层测试**：`project_commands` 用 `mock_app!` 的内存 SQLite 走「建项目 → 存 cues → 读回 → 计数」整条命令链；`asr` 补未知声道数按立体声处理。没有为真实进程（`whisper-cli` / `llama-server`）加假引擎，仍由人工验收。
  5. **CI 分两个 workflow**：`.github/workflows/ci.yml` 在 `macos-latest` 与 `windows-latest` 上跑 `npm ci`、`npm test`、`npm run build`（含 `tsc -b`）、`cargo test --lib`、`cargo build --lib`；`.github/workflows/build.yml` 在手工触发或 `v*` 标签时分别产出 macOS `.dmg` 与 Windows NSIS `.exe`，用 `actions/upload-artifact` 上传。
  6. **构建产物保持未签名**：没有签名身份与公证凭据，`.dmg` / `.exe` 不签名；macOS 首次打开需右键 → 打开。workflow 不注入任何密钥。
  7. **覆盖率只接前端**：`@vitest/coverage-v8` + `npm run test:coverage`。Rust 行覆盖率需要 `cargo-llvm-cov`，未安装也不进 CI（避免拖慢矩阵），需要时本地运行。
- **影响**：新增 29 个 dev 依赖包（均只用于测试）、5 个 `.test.tsx`、2 个 store 测试、CI 与打包 workflow；前端测试从 56 增至 90、Rust 从 92 个测试属性中 88 个本地跑到。CI 会在 Windows 上真实编译 `cfg(windows)` 分支，但本机无法预先验证，因此 Windows 结果以第一次 CI 日志为准。macOS 的 WebView 无法用 tauri-driver 自动化，macOS 界面验证仍是 jsdom 组件测试 + 人工走查（与 ADR-020 的验证边界一致）。
- **替代方案（未采用）**：Playwright / Cypress（Tauri 的 WebView 不在浏览器里，macOS 没有 WebDriver，只能测 `npm run dev` 的浏览器预览，测不到桌面能力）；把 `TESTING.md` 的旧 A 项直接标成已通过（那些文件已删，等于伪造结果）；用 `cargo test` 全量跑 Windows 打包（需要额外工具链与更长 CI 时间，先用 `--lib` 守住逻辑）。

## ADR-034：补齐导出/项目管理缺口时的取舍

- **背景**：2026-12-04 的只读审计列出 7 项产品缺口（删项目、选 Whisper 模型、取消翻译、时间轴编辑、单语 SRT、批量导出入口、ASS/CRLF/导出报告）。用户要求全部补齐，并同时补 UI、自动化与单元测试。
- **决策**：
  1. **删除/重命名只动数据库**：`delete_project` 依赖 schema 的 `ON DELETE CASCADE` 带走字幕，视频文件永远不动；确认框同时说明这两点。`rename_project` 只改 `title` 与 `updatedAt`，`originalTitle` 保留导入时的文件信息。空名与超 120 字在写库前拒绝。
  2. **识别模型存 `asrModelId`，`null` = 第一个已安装**：`model_files` 行仍是唯一证据，设置里选的模型被卸载时回退到第一个已安装的并在 `asr_engine_status.hint` 里说明，不让一个过期设置让识别变成不可用。设置里只列已校验的变体。
  3. **取消翻译复用已有命令**：只提示「当前这批返回后停止」，已写入的译文保留，不删除、不回滚。
  4. **时间轴编辑先校验后写**：`readCueTiming` 接受 `HH:MM:SS,mmm` 与 `MM:SS.mmm`，结束不晚于开始时拒绝并还原输入。不自动重排相邻字幕。
  5. **ASS 用最小实现**：一个 `Default` 样式、一条字幕一个 `Dialogue`；换行写成 `\N`，`{`/`}` 中和为全角，否则 libass 会把它当成 override 块并悄悄丢样式。时刻四舍五入到 10 ms（ASS 只有 centisecond）。不做 karaoke、特效或逐字定位。
  6. **换行与前缀进设置快照**：`exportLineEnding`、`exportFileNamePrefix`、`asrModelId` 都存进 `settings` 的 JSON，不需要新迁移；`settings_commands` 原样读写，旧快照缺键时由前端默认值补齐。这一条刻意不改变 `settings` 表结构。
  7. **导出对话框取代两个按钮**：格式（SRT/ASS/TXT）× 语言 × BOM × 换行 × 前缀 × 逐个另存/同一目录 × 报告；文件名与冲突在写之前由 `planExportFiles` / `duplicateFileNames` 算出，重名整批先拒绝，覆盖仍由界面先问、后端再独立拒绝。报告只统计已保存的字幕，不补语言、不修时间轴。
  8. **版本号从 `package.json` 注入**：关于面板原来写死 `0.1.0`，与 `0.1.1` 不符；改为 `vite.config.ts` 的 `define` 注入 `__APP_VERSION__`，不再手写。
- **影响**：新增 5 个 domain 模块、1 个 feature 目录、2 个 Rust 命令与 6 项 Rust 测试；`AppSettings` 新增 3 个字段（无迁移）；前端测试 90 → 141、Rust 89 → 95。ASS 与 CRLF 只验证了生成字节，未在真实播放器打开；目录选择、覆盖确认、重命名/删除确认仍需人工点击。
- **替代方案（未采用）**：用 ffmpeg 转码成 ASS（引入运行时依赖，且转码会丢原来没有的样式）；把 `asrModelId` 存成新的 `settings` 行/迁移（JSON 快照已够，避免 schema 变更）；在删除时同时删视频文件（用户没有要求，且不可恢复）；批量导出自动在项目名重复时加序号（会悄悄改文件名，不如先拒绝并让用户改前缀）。

## ADR-035：删除进回收站，字幕从文件导入

- **背景**：项目删掉后再想「再校验一遍」只能重跑识别：`delete_project` 是硬删除，`cues` 由 `ON DELETE CASCADE` 带走，应用也没有任何字幕导入路径。用户要求补两条回来的路。
- **决策**：
  1. **删除 = 软删除 + 回收站**：迁移 v4 给 `projects` 加 `deleted_at`，`list` 过滤它，新增 `list_deleted` / `restore`。不改成「`DELETE` 之后再留一份副本表」：字幕、译文与 `status` 必须和项目一起回来，schema 的级联正好保证它们同生共死，软删除让「同生」不变成「同死」。
  2. **状态由后端说，界面不猜**：`restore_project` 只在 `deleted_at IS NOT NULL` 时返回成功；恢复后 store 重新 `list_projects` + `list_deleted_projects`，而不是把项目从本地 `trash` 数组挪回 `projects`。
  3. **不做彻底删除与自动清理**：本轮没有要求，且删数据不可逆；宁可占空间，回收站的行会一直保留（写进 README 的已知限制）。
  4. **解析放在前端 domain**：SRT / ASS 是纯文本，`parseSrt` / `parseAss` / `importSubtitleFile` 都是纯函数，能在 Vitest 里直接驱动；Rust 只负责读文件与写库。解析规则不散落在组件里。
  5. **语言由用户显式选择**：SRT 的行没有「这是日文还是中文」的标记。双语按「第一行日文、其余中文」（与本应用导出的双语文件一致）；只有一行时中文留空并计数，绝不把日文复制到中文侧。ASS 用 `Format:` 的列名取 Start/End/Text，`Text` 不在最后一列时拒绝而不是猜。
  6. **导入后一律 `needs_review`**：字幕文件不携带审核状态。声称「已确认」就是把文件里没有的事实写进数据库。
  7. **导入与识别共用同一张表、不同的入口**：`import_project_cues` 在一个事务里替换字幕并 `mark_ready`，但不写 `asr_models_json`、不改 `duration_ms`；`durationMs` 仍只来自真实媒体探测。
  8. **编码只收 UTF-8**：UTF-16 以 BOM 识别后直接报错并提示另存为 UTF-8；不做编码猜测，因为猜错会静默改字。
- **影响**：迁移 v4（`SCHEMA_VERSION = 4`）、2 个新命令（`list_deleted_projects` / `restore_project`）、新模块 `subtitle_import.rs`（`read_subtitle_file` / `import_project_cues`）、前端 1 个 domain 模块与 2 个对话框；前端 141 → 174、Rust 95 → 106。未验证：真实窗口点击、第三方字幕文件、真实旧库的 v4 升级。
- **替代方案（未采用）**：删除时把字幕导出到固定目录再靠导入找回（会在用户没选的地方写文件，且删除本身仍不可撤销）；把 `deleted_at` 放进 `settings`（项目级状态属于 `projects` 行）；`DELETE` + `deleted_projects` 副本表（要复制全部字幕，且两份数据会不同步）；自动把导入的字幕标成 `confirmed`（伪造审核状态）；按文件内容猜语言（中日常共用汉字，猜错就是错译）。
