# TASKS

> 更新时间：2026-12-04
> 当前阶段：**v0.1 核心识别链路**
> 状态：**IN_PROGRESS**（代码完成，构建与测试通过；真实日语识别已实测；macOS 上识别与翻译的 GPU 路径已用真实权重实测；自动化测试 23 文件 / 174 项前端 + 106 项 Rust；**v0.1.1 的 `Build bundles` 两个 job 全绿：Windows `.exe` artifact 8.33 MB、macOS `.dmg` 11.03 MB**；CI 的 `Test (windows-latest)` 仍停在 `cargo test --lib`，日志需认证未定位；Windows 可执行文件名已修，等待实机；界面等待人工走查）
> 验收状态（已验证 / 待人工）：见 [`docs/verification/MACOS_V0_1.md`](docs/verification/MACOS_V0_1.md)

## 当前结论

产品已收敛为一条链路：**导入视频 → FFmpeg 提取并加强人声（可关）或 AI 分离人声（可选）→ 本机 whisper.cpp 识别日语 → 本机 Qwen3-4B 翻译 → 人工校对 → 导出日中双语字幕**。
实验室、强制对齐、VAD、仪表盘、命令面板、播放器与演示数据已删除。

## 2026-12-04 回收站与字幕导入：删掉的已校验项目可以找回（未发布，下一版 v0.2.0）

回答「校验完的项目被删掉后怎么再校验」：原来删项目是硬删除，`cues` 由 schema 级联带走，应用里也没有任何字幕导入路径，只能重跑识别。本轮补两条回来的路。

- 软删除 + 回收站（迁移 v4）：新增 `projects.deleted_at`；`db::projects::soft_delete` / `restore` / `list_deleted`，`list` 只返回 `deleted_at IS NULL`。删除项目改成打时间戳，字幕、译文与 `confirmed` 状态全部留在库里；`delete_project` 的文案改为「移到回收站」，工作台与结果页的确认框都说明可以恢复。工作台「视频项目」面板新增「回收站」入口（`TrashModal`），列出被删项目并逐个恢复；恢复后 `refreshProjects` + `loadTrash` 重新读库，不用本地列表猜。
- 导入字幕：`domain/importSubtitles.ts` 解析 SRT（BOM/CRLF、缺省序号、行尾设置、多行文本）与 ASS/SSA（按 `[Events]` 的 `Format:` 行列名取 Start/End/Text，`Text` 必须是最后一列；`\N` 换行、`{}` override 块剔除）。语言由用户显式选择（仅日语 / 日中双语 / 仅中文）；双语按「第一行日文、其余中文」拆分，只有一行的双语块中文留空并计数，不复制日文冒充译文；时间码读不出的块计入 `skipped`，不修也不猜。结果页「导入字幕」对话框给出已读条数、跳过数、缺中文数与前 4 条预览，并在替换现有字幕前警告。
- Rust：`subtitle_import::read_subtitle_file`（UTF-8，上限 8 MiB；UTF-16 与非 UTF-8 文件直接报错并给出「另存为 UTF-8」的下一步）与 `import_project_cues`（事务内先确认项目存在，再整表替换并 `mark_ready`；不写 `asr_models_json`，因为这次没有识别）。空导入被拒绝，缺项目报错且不写入。
- 导入后的字幕一律 `needs_review`：字幕文件不携带审核状态，应用不替用户判定。
- 测试：前端 22/141 → **23 文件 / 174 项**（新增 `importSubtitles.test.ts` 23 项；`projectStore` +5、`ProjectPage` +1、`HomePage` +2、`projectService` +2）；Rust 95 → **106 passed / 4 ignored**（软删除/恢复 2、回收站与恢复命令 2、`subtitle_import` 8）。
- 验证：`npx tsc -b` 0、`npm run build` 0（`dist/assets/index-xryWsTQS.js` 377.69 kB / gzip 118.14 kB，CSS 37.96 / 7.56 kB）、`npx vitest run` 23 文件 / 174 项全过、`cargo test --lib` 106 passed / 4 ignored、`cargo build --lib` 0。
- review（同日，直接改了代码）：`read_subtitle_file` 原来 `exists()` → `is_dir()` → `metadata()` 三次看同一个文件（还有 TOCTOU），改成一次 `metadata()`，按 `NotFound` 分派错误；SRT 与 ASS 对零长度字幕的判断原本不一致（ASS 允许 `end == start`），抽出 `cueRange` 统一跳过并计入 `skipped`；SRT 用 `textLines.every(trim)` 判空改为 `length === 0`（`trimmedLines` 已保证首尾无空行）；`projectStore.removeProject` 原来把刚删掉的本地对象塞进 `trash`（注释还写成「后端已经放好了」），改成删完重新 `loadTrash()` 读库；`trashError` 原来没有任何界面显示，读库失败会被画成「回收站是空的」，现在分开显示；导入对话框去掉多余的 `fileName` 状态（`detectSubtitleFormat` 只看路径后缀），两段警告从嵌套三元改成数组 join；Rust 侧删掉一条重复测试（手写事务的那条，命令测试走同一路径），并把「替换而非追加、不写 `asr_models_json`、不改 `duration_ms`」并进命令测试。
- review 补的边界测试：SRT 短小数与点分隔（`,5` = 500 ms）、`00:60:00` 这类不可能的时钟、零长度块；ASS 厘秒与一位小数（`1.5` = 1500 ms）、零长度与读不出的时间、`Dialogue` 出现在 `Format` 之前、只有 `Format` 没有 `Dialogue`；双语三行时其余行全归中文；空列表导出空数组；Rust 侧 8 MiB 上限（超限不读）与 GBK 等非 UTF-8 文件报错并提示另存 UTF-8。
- 未验证（review 后仍如此）：真实窗口里的文件选择、导入与回收站恢复未人工点击；只用本应用导出与手写的样例字幕验证过解析，没有用第三方字幕站的文件实测；ASS 的 `Text` 不在最后一列时明确拒绝，这类文件需先用 Aegisub 另存。
- 仍未做：回收站没有「彻底删除」与自动清理，行会一直保留（字幕也一直在）；这是有意的，宁可占空间也不擅自删数据。

## 2026-12-04 功能补齐：删项目、选模型、取消翻译、改时间轴、ASS / CRLF / 报告、批量导出（未发布，下一版 v0.2.0）

把上一轮审计列出的 7 项产品缺口补齐；平台缺口中的 4 项仍受限于「没有可量测的构建产物」，见文末。

- 删项目 / 重命名：`db::projects::delete` / `rename` + `project_commands::delete_project` / `rename_project`（空名与超 120 字先拒绝，删不存在的行报错）。删除靠 schema 的 `ON DELETE CASCADE` 带走字幕；视频文件不动。工作台每行有重命名与删除按钮，结果页标题栏也有；两个确认框都说清楚删的是数据库记录与 N 条字幕。
- 选识别模型：`AppSettings.asrModelId`（`null` = 已安装的第一个），`asr::select_asr_file` 按它选 `model_files` 里 `category == "asr"` 的行；设置里选了但已卸载的模型回退到第一个已安装的，`asr_engine_status` 在 `hint` 里说明回退。设置 → 识别新增「识别模型」下拉，只列已校验的变体。
- 取消翻译：结果页在翻译时显示「取消翻译」，调已有的 `cancel_translation`；当前批返回后停止，已写入的译文保留。
- 时间轴编辑：每行开始/结束时间可改（`00:00:01,500` 或 `01:02.300`），`domain/timeline.ts` 先校验再写；无法解析或结束不晚于开始时提示原因并还原输入。
- 导出：新 `ExportModal` 取代原来两个按钮。格式 SRT / ASS / TXT，语言日语 / 中文 / 双语，UTF-8 BOM，换行 LF / CRLF（默认取设置），文件名前缀（取设置），逐个另存或同一目录批量，覆盖前用 `plan_subtitle_export` 列出冲突再确认，可附 `report.txt`（条数、缺日语/中文、时间轴无效、重叠，全部实测自保存的字幕）。
- 设置：新增「识别模型」「换行」「导出文件名前缀」；关于面板的版本号改为 `__APP_VERSION__`（由 `vite.config.ts` 从 `package.json` 注入，不再写死 `0.1.0`）。
- 测试：前端 90 → **141 项 / 22 文件**（新增 `ass`、`timeline`、`exportReport`、`exportPlan`、`projectService` 与 `ProjectPage`、`ExportModal` 两个 jsdom 页面测试，扩展 `srt`、`projectStore`、`HomePage`）；Rust 89 → **95 项**（`db::projects` 删除/重命名 2、`project_commands` 删除/重命名/拒绝空名 3、`asr` 模型选择与回退 1）。
- 验证：`npx tsc -b` 0、`npm run build` 0（`dist/assets/index-Cv5TTysc.js` 365.86 kB / gzip 114.78 kB）、`npx vitest run` **22 文件 / 141 项全过**、`cargo test --lib` **95 passed / 4 ignored**、`cargo build --lib` 0。
- 未验证：真实窗口里点击目录选择 / 覆盖确认 / 重命名 / 删除（jsdom 只验证逻辑，不做合成输入）；ASS / CRLF 文件未在真实播放器打开；批量导出未对真实多项目目录跑过。

## 2026-12-04 v0.1.1：Windows CI 补 ort-sys 的 build-dir

- 定位（按 `ort-sys` 2.0.0-rc.11 + 当前 Rust build-dir 布局的已知问题）：`ort-sys`（由 `stem-splitter-core` 1.2.0 引入）的构建脚本假定 `src-tauri/target/<profile>/build/{examples,deps}` 已存在，全新 Windows runner 上没人创建，链接 ONNX Runtime 时失败。**这个结论来自该 crate 的已知问题，不是本轮从 CI 日志确认的**——`gh auth status` 仍是未登录，`Test (windows-latest)` 的失败断言依旧没读到。
- 改动：`ci.yml`（`cargo test --lib` 之前，`if: runner.os == 'Windows'`）与 `build.yml`（`windows-exe` job，`tauri:build` 之前）各加一步 `mkdir -p src-tauri/target/{debug,release}/build/{examples,deps}`；两步都 `shell: bash`，因为 Windows runner 默认的 PowerShell 不认 `-p` 与 brace 展开。macOS 分支不加这一步，行为不变。
- 版本升到 `0.1.1`：`package.json` / `package-lock.json`、`src-tauri/Cargo.toml` / `Cargo.lock`、`src-tauri/tauri.conf.json`，让 tag `v0.1.1` 打出来的 NSIS 文件名也是 `0.1.1`（预期 `KoeSub Studio_0.1.1_x64-setup.exe`）。
- 验证：`npx tsc -b` 退出码 0、`npm run build` 退出码 0（347.08 kB / gzip 109.06 kB）。
- **CI 打包实测通过**：tag `v0.1.1` 触发的 `Build bundles` run `47254637677` 结论 **success**。`Windows exe` 的 `Pre-create ort-sys build dirs`（success）→ `Build NSIS installer`（success）→ `upload-artifact`（success），artifact **`koesub-studio-windows-exe`（8,334,464 B）**；`macOS dmg` 也 success（`koesub-studio-macos-dmg`，11,032,685 B）。v0.1.0 同 tag 的 `Build bundles`（run `47115224909`）当时是 failure。
- **但 CI 的 Windows 测试仍然红**：同 commit 的 `CI` run `47254628854` 的 `Test (windows-latest)` 仍停在 `Rust unit tests`（`Process completed with exit code 1`），而 `Pre-create ort-sys build dirs` 在这一步之前是 success。同一个 commit 的 release 编译 + NSIS 打包在 `Windows exe` job 里通过，所以 ort-sys / ONNX Runtime 的链接失败已经不在；剩下的是 `cargo test --lib` 运行时某个测试在 Windows 上失败，**具体是哪一项未定位**（job 日志 403、artifact 下载 401、annotations 只有 exit code 1，`gh` 未登录）。
- 未验证：NSIS 产物内文件名（预期 `KoeSub Studio_0.1.1_x64-setup.exe`，要登录才能下载确认）；产物未在 Windows 上安装或启动；`cargo test --lib` / `cargo build --lib` 本轮未在本机重跑。
- 下一次第一件事：`gh auth login` 后 `gh run view 47254628854 --log-failed` 读出 `Test (windows-latest)` 的失败断言，再决定改代码还是改测试；不要在黑灯里猜。

## 2026-12-03 CI 第二次跑 + Windows 可执行文件名修复

- run `47058075381`（commit `14c17b4`）：**`Test (macos-latest)` 全绿**——`npm test` 90 项、`tsc -b`+`vite build`、`cargo test --lib`、`cargo build --lib` 全部 success。Node 22 的修复有效。
- **`Test (windows-latest)` 停在 `Rust unit tests`**，第 10 步 `cargo build --lib` 与打包因此未跑。日志正文要仓库管理权限（未认证 REST 返回 `403 Must have admin rights`），尚无结论；本机用 `--target x86_64-pc-windows-msvc` 交叉检查也在 `ring` 的 C 编译阶段因缺 Windows SDK 头文件失败，那是本机工具链问题，不能当成项目结论。下一次第一件事：装 `gh` 认证后 `gh run view 47058075381 --log-failed` 读 Windows 的失败断言。
- 顺手修掉一个 Windows 必现阻塞：`asr::find_binary` 用裸名（`ffmpeg` / `whisper-cli` / `llama-server`）拼接候选目录与 PATH，而 Windows 上安装出来的是 `*.exe`，于是「设置页装好 FFmpeg / llama.cpp、模型页下完权重」之后仍然报找不到——因为 `is_file()` 永远为 false。现在统一经 `executable_name()` 加 `std::env::consts::EXE_SUFFIX`，macOS/Linux 后缀为空、行为不变。`whisper-cli` 缺失的提示也改用 `runtimes::WHISPER_INSTALL_HINT`，不再只教 macOS 的 `brew`。
- 验证：`cargo test --lib` **89 passed / 4 ignored**（新增 `a_bare_name_gains_the_platform_suffix`）、`cargo build --lib` 退出码 0。Windows 实机仍未跑。

## 2026-12-03 CI 首跑：`npm test` 在两个平台同时崩，已定位并修复

- GitHub Actions `CI` 首跑（run `47026476985`，commit `f346b10`）两个平台都失败，且都停在 `Frontend unit tests`，后面的类型检查、`cargo test`、`cargo build` 全被跳过——所以 Windows 的 Rust 编译与 NSIS 打包仍无任何结论。
- 根因不是测试代码：CI 用 Node 20，而 `jsdom@31` 依赖的 `undici@8.14` 在 import 阶段调用 `zlib.createZstdDecompress`（Node 22.15+ 才存在），报 `TypeError: Cannot read properties of undefined (reading 'bind')`，于是 15 个测试文件全部 `Failed to start forks worker`、`Tests no tests`。
- 复现方式：干净 clone + `npm ci` + 用 Node 20 跑 vitest（本机默认 Node 24，所以本地一直是绿的）；同一份代码换 Node 22 立刻 **15 文件 / 90 passed**。
- 修复：`ci.yml` 与 `build.yml` 的 `node-version` 由 20 改为 22，`package.json` 加 `engines.node: "^22.22.2 || ^24.15.0 || >=26.0.0"`（取 `jsdom@31` 声明的下界，比 `undici` 要求的 22.15 更严）。
- 取日志的办法：`brew install gh` 后 `gh auth login`，即可用 `gh run view <run-id> --log-failed` 把失败步骤日志落到本地，`gh run download <run-id>` 取 artifact。

## 2026-12-03 测试基建：UI 测试 + macOS/Windows CI

- 前端新增 5 个 jsdom 页面测试（`HomePage` 4、`ModelCenterPage` 3、`RuntimesPanel` 4、`NewProjectModal` 4、`SettingsPage` 3），并补回 `modelStore`（8）与 `projectStore`（8）两份被删掉的 store 测试；`vitest.config.ts` 扩到 `*.test.tsx` + `src/test/setup.ts`。
- Rust 补 `project_commands`（4：建项目 → 列表、存 cues 刷新计数、短列表删除、无字幕空列表）与 `asr`（未知声道按立体声）。
- 新增 `.github/workflows/ci.yml`（mac + Windows 矩阵跑测试/类型/构建/`cargo test --lib`/`cargo build --lib`）与 `.github/workflows/build.yml`（macOS `.dmg` + Windows NSIS `.exe`，未签名）。
- 新增 `npm run test:coverage`（`@vitest/coverage-v8`）：All files 71.64% stmts / 71.19% lines。
- 验证：`npx tsc -b` 0、`npm test` **15 文件 / 90 passed**、`npm run build` 0（347.08 kB / gzip 109.06 kB）、`cargo test --lib` **88 passed / 4 ignored**、`cargo build --lib` 0。
- 未验证：**workflows 尚未在 GitHub 上运行**（Windows 编译/测试与 `.exe`/`.dmg` 打包结果未知）；打包产物未打开；Rust 行覆盖率未测。细节见 `TEST_REPORT.md` §24。

## 2026-12-02 复审：GPU 改动收敛成一个 commit

- 去掉不可达的分支：目录里没有 CUDA pin，`Backend::Cuda` 与 `asset_for` 的三段候选链只能永远回退，于是删掉该枚举成员，改成「按后端查档，查不到回退 CPU 档」。
- `gpu.rs` 收到约 170 行：macOS 不再跑 `system_profiler`（`choose_backend` 本就不看探测结果），`GpuInfo` / `Vendor` 收成「有没有可用显卡」；一份 Vulkan 包同时覆盖三家显卡后，厂商分类不再影响结果。
- `separation.rs` 删掉自带的 `sha256_file`，改用 `downloads::sha256_file`。
- 行为未变：macOS 恒为 Metal；Windows/Linux 有显卡装 Vulkan、无显卡装 CPU；FFmpeg 仍标 `Any`，与后端无关。
- 验证：`npx tsc -b` 0、`npm test` 56 passed、`npm run build` 347.02 kB（gzip 109.00 kB）、`cargo test --lib` 83 passed / 4 ignored、`cargo build --lib` 0 warning。

## 2026-12-02 补记：macOS 端 GPU 实测（权重已下载）

- 本机下载了两份权重并本地实测 SHA-256，都与 `modelCatalog.ts` 钉住的值一致：`ggml-large-v3-turbo-q5_0.bin`（574,041,195 B，`39422170…fa7e2`）、`Qwen3-4B-Q4_K_M.gguf`（2,497,280,256 B，`7485fe6f…4fdf5`）。下载走 Hugging Face 直连（约 10 MB/s）；`hf-mirror.com` 在 453 MB 处挂死，后续改用直连续传完成。
- 识别：`whisper-cli` + turbo，`say -v Kyoko` 合成 8.5 秒日语。不传 `-ng` 时日志出现 `ggml_metal_library_init: using embedded metal library`、JSON 里 `MTL : EMBED_LIBRARY = 1`，encode 793.8 ms、总 1.32 s；加 `-ng` 走 CPU 4 线程，encode 8,493.1 ms、总 9.57 s，**快 10.7 倍**，3 段文本与合成句子一致。
- 翻译：应用目录里的 `llama-cpp/b12843` + Qwen3-4B，参数与 `llama.rs` 相同。`-ngl 99` 日志为 `offloaded 37/37 layers to GPU`、37 层全部 `assigned to device MTL0`，prompt 489.0 tok/s、生成 47.3 tok/s、8 条一批 1.98 s；`-ngl 0` 为 `offloaded 0/37`、82.5 / 26.0 tok/s、5.23 s。两次都返回等长 JSON 数组（8/8），按 `parse_translations` 口径通过。
- 第一轮对比曾因为子 shell 被 kill 而没杀掉 server，第二轮 `-ngl 0` 打到同一个进程（`prompt_n=1`、缓存命中 185）；修正 kill 方式后重跑才是上表数值。
- 验证：`npx tsc -b` 0、`npm test`（8 文件 / 56 测试）、`npm run build`（347.02 kB / gzip 109.00 kB）、`cargo test --lib`（83 passed，4 ignored）、`cargo build --lib` 0 warning；本轮只改了文档。
- 未做：桌面壳内点击走查。应用数据库里还没有安装记录，因此两份权重已按应用的命名习惯改名为 `*.part`：在模型页点一次下载，服务端会对完整偏移返回 416，`download_to_file` 走 `Fetch::AlreadyComplete`，只做一次 SHA-256 复核并写入 `model_files`（不重新传输 3 GB）。

## 2026-12-01 补记：三处推理默认走 GPU

- 翻译：`llama.rs` 由 `-ngl 0` 改为 `-ngl 99`（常量 `GPU_LAYERS`），全部层卸载到 GPU；macOS b12843 自带 Metal，CPU-only 构建会忽略该参数。
- 识别：确认 `whisper-cli` 未收到 `-ng`，即默认启用 GPU 后端（macOS 为 Metal），本轮只补文档事实。
- AI 分离：`Cargo.toml` 为 macOS 目标启用 `stem-splitter-core` 的 `coreml` 特性；库按 CoreML → XNNPACK → CPU 探测，失败写 7 天健康缓存并回退 CPU，不会因 GPU 不可用而让分离直接失败。
- 实测（HTDemucs，5 秒合成立体声 220/440 Hz，debug 构建，仅比较相对开销）：日志 `Configured EP candidates: ["CoreML"]`、`Execution provider selected: CoreML`；预热后 39.4 秒，CPU（`STEMMER_EP_DISABLE=coreml`）32.4 秒，首次 CoreML 106.0 秒。CoreML 慢约 21%，换来 CPU 空闲；需要更快时可回退 CPU。
- 未做：Qwen3-4B 仍未下载（已于 2026-12-02 下载并实测，见上一条补记）
- PC GPU 分派（2026-12-01 补记；2026-12-02 复审简化）：已实测 Vulkan 包（Windows，39,399,534 B，SHA-256 `36c21a6f…90826`）并 pin 入目录。`gpu.rs` 只回答「这台机器有没有可用显卡」（Windows `Win32_VideoController`、Linux `/sys/class/drm/*/device/vendor`）：有就装 Vulkan 包，没有就装 CPU 包；macOS 恒为 Metal，不做探测。一份 Vulkan 包同时覆盖 NVIDIA / AMD / Intel，所以不再按厂商分派，也去掉了目录里没有 pin 的 CUDA 分支（763 MB 的 CUDA 包仍未量测）。目录缺对应 pin 时回退 CPU 包（有单元测试）。
- 未验证：Windows / Linux 只在本机验证过后端选择逻辑，未在实机跑 `llama-server.exe`。（Metal 上的翻译速度已在 2026-12-02 补记里实测。）
- 未采用 MLX：`mlx-lm` / `mlx-whisper` / `demucs-mlx` 都是 Python（或 Swift）实现与另一套权重格式，llama.cpp 没有 MLX 后端；改用 MLX 等于给三个模型各接一套运行时，超出「单个原生二进制」边界。理由见 `DECISIONS.md` ADR-032。
- 验证（最终）：`npx tsc -b` 0、`npm test`（8 文件 / 56 测试）、`npm run build`（347.02 kB / gzip 109.00 kB）、`cargo test --lib`（83 passed，4 ignored；含 `gpu` 后端选择与 `runtimes` 回退档测试）、`cargo build --lib` 通过（0 warning）。

## 2026-12-01 补记：可选 ML 人声分离（HTDemucs）

- 新增模型类别 `separation` 与 HTDemucs（`htdemucs.ort`，209,884,896 B，SHA-256 `09dc1655…bec729`，来自 `gentij/htdemucs-ort`）；模型页第三组「人声分离」，走现有下载器与镜像。
- 设置 → 识别新增 `mlSeparation`，默认关闭。开启后：FFmpeg 先提取 44.1 kHz 立体声 → `stem-splitter-core` 1.2.0（ONNX Runtime，CPU）分离 → 只保留 vocals → 转 16 kHz 单声道并接降噪链 → whisper.cpp。
- 分离模型的 210 MB 文件由应用下载到模型目录，再硬链接（失败则复制）到 `stem-splitter-core` 的缓存名 `HTDemucs-ORT-09dc1655.ort`，使用前按 SHA-256 复核。
- 独立验证：5 秒合成音轨分离成功（debug 构建 18.1 秒），220 Hz 音乐频段 −71.9 dB（原始 −23.1 dB），440 Hz 对白 −56.9 dB；只保留 vocals，其余三个 stem 删除。
- 验证：`npx tsc -b`、`npm test`（8 文件 / 56 测试）、`npm run build`（346.91 kB / gzip 108.95 kB）、`cargo test --lib`（76 passed，4 ignored）、`cargo build --lib` 全部通过。
- 限制：`stem-splitter-core` 每次运行都要拉取一份小 manifest，离线时即使模型已缓存也会失败；分离阶段无法中途取消，取消会在分离返回后生效；htdemucs 会临时写出 4 个 44.1 kHz stem，长视频占用磁盘较大；macOS 之外未实测。
- 未验证：尚未在桌面壳内用真实视频跑「AI 分离 → 识别」，Whisper 模型仍未下载；设置页开关未人工点检。

## 2026-12-01 补记：识别前人声加强

- `AppSettings` 新增 `vocalEnhancement`，默认开启；设置 → 识别里提供开关。老设置快照缺少该键时按开启处理，设置仍是 JSON，无 schema 迁移。
- FFmpeg 提取阶段按声道数处理：≥2 声道先用 `dialoguenhance=original=0.2:enhance=1:voice=2` 提取对白，单声道跳过；两路都接 `highpass=f=90,lowpass=f=8000,afftdn=nr=18:nf=-30:tn=1,speechnorm=e=6.25:r=0.0001:l=1`。关闭开关时不加 `-af`。
- 识别仍是一次整轨运行，不按 30 秒切片；30 秒是 Whisper 内部窗口。
- 合成音轨验证：滤镜链退出码 0；音乐频段（220 Hz）−6.5 dB、对白频段（440 Hz）−3.9 dB，相对改善约 2.6 dB。这是信号处理，不是 ML 源分离，与对白重叠的音乐可能仍有残留。
- 验证：`npx tsc -b`、`npm test`（8 文件 / 56 测试）、`npm run build`（345.15 kB / gzip 108.38 kB）、`cargo test --lib`（74 passed，4 ignored）、`cargo build --lib` 全部通过。
- 未验证：尚未用真实视频对比开关前后的识别结果（Whisper 模型未下载）。

## 2026-12-01 补记：运行环境面板与模型路径

- 设置 → 基础运行环境现在列出模型之外的全部运行时：FFmpeg（应用下载安装）与 whisper.cpp（系统提供，只检测 `whisper-cli` 路径/版本）。`RuntimeView` 新增 `managed` 字段；未托管项不显示安装/移除按钮，缺失时直接给出平台安装命令。
- 新增 `default_model_directory` 命令：首次运行按平台返回绝对路径（macOS `/Users/…/KoeSubData/models`，Windows `C:\Users\…\KoeSubData\models`）。已保存的旧默认值 `~/KoeSubData/models` 在启动时迁移一次并写回；用户自定义路径不改。
- 验证：`npx tsc -b`、`npm test`（8 文件 / 53 测试）、`npm run build`、`cargo test --lib`（66 passed，4 ignored）、`cargo build --lib` 全部通过。
- 未人工点检设置页：新增的 whisper.cpp 行只在桌面壳里出现，走查仍需人工确认。

## 2026-12-01 补记：恢复原文校对与日中双语字幕

- `SubtitleCue` 恢复 `chinese` 与 `status`（`needs_review` / `confirmed` / `unintelligible` / `rejected`）；ASR 新建字幕为空翻译、待校对，`save_project_cues` 整表回写。
- 项目页恢复原文校对与双语编辑：日语原文可改、中文翻译可填、逐条确认。
- 导出为日中双语 SRT（可带 BOM）与日语 TXT。
- 当时中文翻译仍为人工填写；后续补记恢复了本地自动翻译。
- 文档同步：`AGENTS.md`、`README.md`、`docs/PROJECT_SPEC.md` 的范围说明改为保留校对与双语字幕。
- 验证：`npx tsc -b`、`npm test`（8 文件 / 56 测试）、`npm run build`、`cargo test --lib`（66 passed，4 ignored）、`cargo build --lib` 全部通过。
- 未人工点检：编辑、确认、自动保存与导出未在桌面壳内点击验证。

## 2026-12-01 补记：本地自动翻译（llama.cpp + Qwen3-4B）

- 恢复 llama.cpp 运行时目录（b12843：macOS / Linux tar.gz、Windows zip）与 Qwen3-4B Q4_K_M 下载项；模型页按「识别模型 / 翻译模型」分组。
- 新增 `llama.rs`：复用同一个 `llama-server` 会话（模型只加载一次）；`translation.rs` 提供 `translation_engine_status` / `translate_project` / `cancel_translation` 与 `translation-progress`。
- 翻译按 8 条一批，要求模型返回等长 JSON 数组；任何一批失败或数量不符都不写入字幕。
- 项目页新增「自动翻译」按钮、真实进度与缺失环境提示；译文写入 `chinese`，可继续人工修改。
- 项目页收敛为单条主流程（识别 → 翻译 → 双语编辑 → 校对 → 导出），移除质量面板、筛选项、计数、保存指示与导出变体选择；删除 `domain/quality.ts`。
- 验证：`npx tsc -b`、`npm test`（8 文件 / 56 测试）、`npm run build`、`cargo test --lib`（73 passed，4 ignored）、`cargo build --lib` 全部通过。
- 未验证：本机尚未下载 Qwen3-4B 权重，真实翻译未跑过；llama-server 路径与模型加载时间未实测。

## 本轮完成

- `src-tauri/src/asr.rs`：检测系统 `whisper-cli`、FFmpeg 提音轨、whisper.cpp `-oj` 解析、进度事件、取消（kill 子进程）、失败/取消状态落库。
- 命令：`asr_engine_status` / `transcribe_project` / `cancel_transcription`；注册 `transcription-progress` 事件。
- 删除 Rust 外围：`llama.rs`、`gguf.rs`、`lab_commands.rs`、`hardware.rs`、`db/test_runs.rs`；`runtimes.rs` 只保留 FFmpeg。
- 数据库读写收敛：`SubtitleCue` 只保留 id / order / startMs / endMs / japanese；`Project` 去掉 reviewCount / audioTracks；新增 `mark_running` / `mark_failed` / `finish_transcription`。旧列保留以兼容既有迁移。
- 前端：四个路由（`/`、`/project/:id`、`/models`、`/settings`）、新 `asrService`、精简 store、日语 SRT / TXT 导出。
- 模型目录只保留两个 Whisper GGML：large-v3-turbo（默认）与 large-v3，两者 SHA-256 均已本地实测。

## 阻塞 / 限制

- 只在 macOS arm64 + brew whisper.cpp 1.9.5 上实测过识别；Windows / Linux 只有系统二进制检测与提示，没有预编译安装。
- 界面未做人工点击走查（本轮只做了类型检查、构建、单元测试与一次真实命令行识别）。

## 仍未做（本轮未动）

- 平台缺口（需要先有可量测的构建产物，不能凭空 pin）：Windows / Linux 的 whisper.cpp 预编译安装、CUDA 包、Windows DirectML；HTDemucs 分离阶段的中途取消与离线 manifest 由 `stem-splitter-core` 内部决定，应用层只能在进/出检查。
- CI `Test (windows-latest)` 的 `Rust unit tests` 仍旧红（run `47256634125` 仍是 exit code 1，macOS 全绿），日志需 `gh auth login`。本轮新增的 6 项 Rust 测试本机 macOS 全过，但没有 Windows 结论。
- macOS 公证、Windows 代码签名、自动更新。

## 下一次第一件事

1. 在桌面壳中导入日语视频，走完识别 → 翻译 → 校对 → 导出；先从模型页点一次下载，把两份 `*.part` 收成正式文件并建立 `model_files` 安装记录。
2. 实测 large-v3 权重的 SHA-256 并写入 `src/data/modelCatalog.ts`。
3. PC（Windows / Linux）验证与 CUDA pin 暂缓：目录里没有 CUDA pin，有显卡的机器目前装 Vulkan 包（2026-12-02 复审结论）；要做 CUDA 需先下 bin + cudart 两个包本地量测，再改 `gpu.rs` 与 Windows 实机验证。

---

> 以下为历史阶段记录（Phase 1–4），保留用于追溯；其中实验室、校对、翻译、硬件检测、仪表盘等能力已于 2026-11-30 删除。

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
