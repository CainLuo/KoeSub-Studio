# TEST REPORT

## 2026-12-04 — 回收站与字幕导入的测试（未发布，下一版 v0.2.0）

本轮改动：项目软删除 + 回收站恢复（迁移 v4）、SRT / ASS 字幕导入（解析 → 写库 → 标为待校对）。

### 前端单元测试（Vitest + jsdom）

| 文件 | 项数 | 覆盖 |
| --- | --- | --- |
| `src/domain/importSubtitles.test.ts` | 15 | 扩展名识别；SRT 毫秒、BOM/CRLF、缺省序号、多行文本、坏时间码计入 `skipped`、行尾设置；ASS 按列名取 Start/End、逗号进文本、`\N` 与 override 剔除、缺 Format / Text 不在最后一列拒绝、与本应用导出的 ASS 互逆；双语拆分与单行缺中文；未知扩展名与空文件拒绝；`toSubtitleCues` 编号与 `needs_review` |
| `src/store/projectStore.test.ts` | 17 | 本轮 +5：删除后项目进 `trash`、回收站读库与失败提示、恢复后两边列表刷新、导入后以读回的库内容为准、空导入不写 |
| `src/services/projectService.test.ts` | 6 | 本轮 +2：`restore_project` / `list_deleted_projects`、`read_subtitle_file` / `import_project_cues` 参数；浏览器预览拒绝新增命令 |

### 页面（jsdom）测试

| 文件 | 项数 | 覆盖 |
| --- | --- | --- |
| `src/features/project/ProjectPage.test.tsx` | 6 | 本轮 +1：打开导入对话框 → 选文件 → 显示「已读入 1 条字幕」→ 导入后写入的时间码、两侧文本与 `needs_review`；替换前警告现有 1 条 |
| `src/features/home/HomePage.test.tsx` | 8 | 本轮 +1：回收站列出被删项目并恢复（`restore_project` 被调用，返回列表，回收站清空） |

### Rust 单元测试（`cargo test --lib`）

| 新增 | 覆盖 |
| --- | --- |
| `db::projects::a_deleted_project_leaves_the_list_but_keeps_its_cues` | 软删除后不在活动列表、在回收站，字幕仍在；重复删除报 `false` |
| `db::projects::a_restore_brings_the_project_and_its_reviewed_cues_back` | 恢复后标题、译文、`confirmed` 状态原样；重复恢复报 `false` |
| `db::projects::an_import_marks_the_project_ready_without_claiming_a_model` | `mark_ready` 置 `ready/done/cue_count`，`asr_models` 保持空 |
| `project_commands::deleting_a_project_moves_it_to_the_trash_with_its_cues` | 命令层端到端：列表为空、回收站有 1 条、字幕仍可读、二次删除报错 |
| `project_commands::a_restore_returns_the_project_with_its_cues` | 恢复后回到列表且计数正确、回收站清空、二次恢复报「不在回收站」 |
| `subtitle_import::reads_the_exact_utf8_text_and_reports_its_real_size` | 原样返回 UTF-8 与真实字节；BOM 不在这里剥离 |
| `subtitle_import::a_missing_file_and_a_directory_are_reported_with_a_next_step` | 缺文件 / 目录 / 空路径各自的错误 |
| `subtitle_import::an_unsupported_encoding_names_utf8_instead_of_guessing` | UTF-16 被拒绝并提示另存 UTF-8 |
| `subtitle_import::importing_writes_the_cues_and_marks_the_project_ready` | 整表替换 + 就绪状态 + 不写模型 |
| `subtitle_import::an_empty_import_is_refused_before_the_database_is_touched` | 空导入拒绝 |
| `subtitle_import::importing_into_a_missing_project_reports_it_and_writes_nothing` | 缺项目报错 |
| `subtitle_import::the_command_stores_the_cues_and_the_new_count` | 命令层：3 条写入、`cue_count` 跟随 |

### 验证

- `npx tsc -b` 退出码 0。
- `npm run build` 退出码 0（`dist/assets/index-xryWsTQS.js` 377.69 kB / gzip 118.14 kB，CSS 37.96 kB / gzip 7.56 kB）。
- `npx vitest run` **23 文件 / 174 项全过**（本轮从 22 / 141 增加；review 后补了 8 项边界测试）。
- `cargo test --lib` **106 passed / 4 ignored / 0 failed**（本轮从 95 增加 11 项；review 删掉 1 条重复测试、补了 2 条文件边界测试）。

### Review 修正（同日）

- 修掉的问题：`read_subtitle_file` 的 `exists()`/`is_dir()`/`metadata()` 三次查询合并为一次（顺带消除 TOCTOU）；SRT 与 ASS 的零长度字幕规则统一（此前只有 ASS 接受 `end == start`）；SRT 判空改用 `length === 0`；`projectStore.removeProject` 不再往 `trash` 塞本地对象，改为删后重新读库；回收站读库失败不再显示为「回收站是空的」；导入对话框去掉 `fileName` 冗余状态。
- 新增边界用例：SRT 短小数 / 点分隔 / 不可能的时钟 / 零长度；ASS 厘秒与一位小数 / 零长度 / 读不出的时间 / `Dialogue` 早于 `Format` / 无 `Dialogue`；双语多行拆分；空导入；8 MiB 上限；GBK 文件。
- `cargo build --lib` 退出码 0。

### 未验证 / 限制

- 真实窗口里的「选择字幕文件 → 导入」与「回收站 → 恢复」未人工点击；jsdom 里文件选择与文件读取都用 mock，没有真的读写磁盘（Rust 侧的文件读取由 `subtitle_import` 的测试用临时目录覆盖）。
- 解析只用本应用导出的 SRT / ASS 与手写样例验证过；第三方字幕站的文件（不同换行、HTML 标签、SSA v4、`Text` 不在最后一列）未实测，最后一类会明确报错。
- 迁移 v4 只在内存库上验证：没有用真实 `app_data_dir()/koesub.sqlite3` 做「旧库打开 → 加列 → 数据仍在」的升级实测。
- 回收站没有彻底删除，因此没有「删干净后磁盘/库变小」的验证。

## 2026-12-04 — 7 项产品缺口补齐后的测试（未发布，下一版 v0.2.0）

本轮改动：删项目/重命名、选识别模型、取消翻译、时间轴编辑、ASS / CRLF / 导出报告、批量导出入口、导出对话框。

### 前端单元测试（Vitest + jsdom）

| 文件 | 项数 | 覆盖 |
| --- | --- | --- |
| `src/domain/srt.test.ts` | 13 | SRT 变体、空行跳号、BOM、LF/CRLF 重写与幂等、纯文本、文件名 |
| `src/domain/ass.test.ts` | 7 | ASS 头部与样式、centisecond 时刻与四舍五入、`\N` 换行、花括号中和、变体跳过、BOM/CRLF、文件名 |
| `src/domain/timeline.test.ts` | 3 | 两种时间格式解析、非时间文本拒绝、结束不晚于开始拒绝 |
| `src/domain/exportReport.test.ts` | 6 | 计数（双语/缺语言/时间轴无效/重叠）、报告正文与警告、CRLF、文件名 |
| `src/domain/exportPlan.test.ts` | 8 | 单项目/批量文件名、前缀、ASS/TXT、报告文件、换行落入每个文件、重名检测 |
| `src/services/projectService.test.ts` | 4 | `delete_project` / `rename_project` 参数、后端错误透传、浏览器预览拒绝 |
| `src/store/projectStore.test.ts` | 12 | 原有项 + 删除清除字幕与 active id、删除失败保留行、重命名保留原始标题、空名先拒绝 |

### 页面（jsdom）测试

| 文件 | 项数 | 覆盖 |
| --- | --- | --- |
| `src/features/project/ProjectPage.test.tsx` | 5 | 翻译环境显示、翻译中取消按钮与 toast、改开始时间生效、非法结束时间被拒绝并还原、导出对话框列出文件 |
| `src/features/export/ExportModal.test.tsx` | 6 | 文件名预览、切换格式、报告开关、单文件写入、重名先拒绝、目录冲突二次确认后整批写入 |
| `src/features/home/HomePage.test.tsx` | 7 | 原有 4 项 + 重命名、删除确认、勾选后批量导出读取字幕 |

### Rust 单元测试（`cargo test --lib`）

| 新增 | 覆盖 |
| --- | --- |
| `db::projects::a_deleted_project_takes_its_cues_with_it` | 删除项目级联删字幕、再删报错 |
| `db::projects::a_rename_keeps_the_original_title_and_path` | 只改标题与 `updated_at` |
| `project_commands::deleting_a_project_removes_its_cues_from_the_database` | 命令层端到端：建 → 存字幕 → 删 → 空列表 → 再删报错 |
| `project_commands::renaming_a_project_keeps_its_cues_and_original_title` | 名称去空白、字幕与原始标题保留 |
| `project_commands::an_empty_name_is_refused_before_the_database_is_touched` | 空名不写库 |
| `asr::the_settings_model_wins_and_a_missing_one_falls_back` | `asrModelId` 选中第二份权重、已卸载时回退第一个、无 asr 行返回 `None` |

### 验证

- `npx tsc -b` 退出码 0。
- `npm run build` 退出码 0（`dist/assets/index-Cv5TTysc.js` 365.86 kB / gzip 114.78 kB，CSS 37.90 kB / gzip 7.54 kB）。
- `npx vitest run` **22 文件 / 141 项全过**（本轮从 15 / 90 增加）。
- `cargo test --lib` **95 passed / 4 ignored / 0 failed**（本轮从 89 增加 6 项）。
- `cargo build --lib` 退出码 0。

### 未验证 / 限制

- 页面测试是 jsdom：目录选择、覆盖确认、重命名与删除的确认按钮均未在真实窗口里点击（`TESTING.md` 的 M-19 / M-20 / M-21 仍需人工）。
- ASS / CRLF 只验证了生成字节，未在 Jellyfin / Plex / VLC 等真实播放器中打开，播放器兼容性无结论。
- 批量导出未对真实的多项目目录跑过，Windows / Linux 上的路径行为也未实测。
- 本轮新增的 Rust 测试只在 macOS 上跑过；`Test (windows-latest)` 的 `Rust unit tests` 仍红（run `47256634125`，同一失败步骤，日志需认证），不能据此说 Windows 测试通过。
- 设置页的版本号改为构建时注入，没有自动化测试校验面板文字（只靠类型检查与构建）。

## 2026-12-04 — Windows CI：预建 ort-sys 的 build-dir（v0.1.1）

- 问题：`ci.yml` 的 `Test (windows-latest)` 第二次跑（run `47058075381`）停在 `cargo test --lib`，`build.yml` 的 `windows-exe` 从未产出 `.exe`。按 `ort-sys` 2.0.0-rc.11 的已知问题定位：它的构建脚本（经 `stem-splitter-core` 1.2.0 引入）在当前 Rust 的 build-dir 布局下假定 `target/<profile>/build/{examples,deps}` 已经存在，全新 Windows runner 上没有任何东西创建它们，链接 ONNX Runtime 时失败。
- 修复：`ci.yml` 在 `cargo test --lib` 之前、`build.yml` 在 `tauri:build` 之前各加一步 `mkdir -p src-tauri/target/{debug,release}/build/{examples,deps}`。两步都显式 `shell: bash`（Windows runner 默认 PowerShell，`-p` 和 brace 展开都不认）；`ci.yml` 的这一步加 `if: runner.os == 'Windows'`，macOS 分支行为不变。
- 版本：`package.json`、`package-lock.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src-tauri/tauri.conf.json` 由 `0.1.0` 升到 `0.1.1`，与发布 tag 对齐；否则 NSIS 产物文件名仍是 `0.1.0`。
- 本机验证：`npx tsc -b` 退出码 0；`npm run build` 退出码 0（`dist/assets/index--b4VkPdM.js` 347.08 kB / gzip 109.06 kB）。
- CI 打包结果（tag `v0.1.1` → `Build bundles` run `47254637677`，commit `0881e04`）：**run 结论 success，两个 job 全绿**。`Windows exe`：第 7 步 `Pre-create ort-sys build dirs` success（`shell: bash` 的 `mkdir -p` 与 brace 展开在 `windows-latest` 上可用），第 8 步 `Build NSIS installer` success，第 9 步 `upload-artifact` success，artifact **`koesub-studio-windows-exe` 8,334,464 B**；`macOS dmg` success，artifact `koesub-studio-macos-dmg` 11,032,685 B。同一个 tag 下的 v0.1.0（run `47115224909`）当时是 failure，本轮唯一改动就是这一步和版本号。
- **CI 的 Windows 测试仍然红**：同 commit 的 `CI` run `47254628854` 里 `Test (macos-latest)` success，`Test (windows-latest)` 仍 failure，停在 `Rust unit tests`（`Process completed with exit code 1`），而 `Pre-create ort-sys build dirs` 在该 job 里也是 success。同一个 commit 在 `Windows exe` job 里 release 编译加 NSIS 打包都通过，说明 `ort-sys` / ONNX Runtime 的链接失败已经不再出现；剩下的失败发生在 `cargo test --lib` 的 **运行**阶段，是某个测试在 Windows 上断言失败。**具体是哪一个仍未定位**：`GET /repos/.../actions/jobs/<id>/logs` 未认证返回 `403 Must have admin rights`，artifact 下载返回 `401 Requires authentication`，job 的 annotations 只有一句 `Process completed with exit code 1`（`gh auth status` 仍是未登录）。
- 未验证：NSIS 产物里的文件名（artifact 要认证才能下载；按 Tauri 命名规则预期 `KoeSub Studio_0.1.1_x64-setup.exe`）；两个产物都没有解压或启动过；`cargo test --lib` / `cargo build --lib` 本轮没在本机重跑（Rust 代码未改）。

## 2026-12-02 — large-v3 权重 SHA-256 实测

- 来源：`https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-q5_0.bin`（`curl -fL`，退出码 0）
- 实测大小 **1,081,140,203 B**，与 `src/data/modelCatalog.ts` 的 `sizeBytes` 一致
- `shasum -a 256` = `d75795ecff3f83b5faa89d1900604ad8c780abd5739fae406de19f23ecd98ad1`
- 已写入 `modelCatalog.ts`，该变体不再因 `sha256: null` 被禁用
- 未验证：用该权重跑一次识别（本轮只校验文件完整性）

## 2026-12-02 — macOS 打包验证（.app / .dmg）

`npm run tauri:build` 退出码 0（release 增量编译 1 分 36 秒）：

| 产物 | 大小 |
| --- | --- |
| `src-tauri/target/release/bundle/macos/KoeSub Studio.app` | 24.30 MiB |
| `src-tauri/target/release/bundle/dmg/KoeSub Studio_0.1.0_aarch64.dmg` | 10.55 MiB |

- ONNX Runtime 是**静态链接**：调试产物 `libkoesub_studio_lib.dylib` 存在本地符号 `t _OrtGetApiBase`；发布二进制的 `otool -L` 没有任何 onnxruntime 或 `@rpath` 依赖，App 内不存在 `libonnxruntime*.dylib`，也没有 `Contents/Frameworks`。因此 `tauri.conf.json` 不需要增加 `resources` / `externalBin`，macOS 打包版跑分离不依赖额外动态库。
- 发布 profile 开了 `strip = true`（`src-tauri/Cargo.toml`），所以在发布二进制上用 `nm` 查不到任何符号属预期，不能据此判断链接方式。
- 未验证：在打包版 App 窗口里实际跑一次 AI 分离（需人工点击）；未代码签名 / 未公证，dmg 仅本机可用。

## 2026-12-02 — GPU 改动复审（简化后重跑最低验证）

复审范围：`gpu.rs`、`runtimes.rs` 的 `Backend` / `asset_for`、`runtime_commands.rs` 的后端字段、`llama.rs` 的 `-ngl`、`separation.rs` 的模型准备、`Cargo.toml` 的 coreml 特性。

简化内容：

- 删除 `Backend::Cuda`：目录里只有 macOS Metal、Windows Vulkan / CPU、Linux CPU 的 pin，CUDA 分支永远走 fallback，属于不可达代码。
- `asset_for` 由候选链 `[backend, Vulkan, Cpu]` 改为「按后端查档，查不到回退 CPU 档」。
- macOS 不再调用 `system_profiler` 解析显卡：平台本身就决定 Metal，原先的探测结果从未被读取；`GpuInfo` / `Vendor` 收成布尔判断。
- `separation.rs` 不再复制 `sha256_file`，改用 `downloads::sha256_file`。

| 命令 | 结果 |
| --- | --- |
| `npx tsc -b` | 退出码 0 |
| `npm test` | 8 文件 / **56 passed** |
| `npm run build` | 退出码 0（`index-DECRGYkg.js` 347.02 kB / gzip 109.00 kB） |
| `cargo test --lib` | **83 passed / 4 ignored**（`gpu` 4 项，`runtimes` 含 CPU 回退档 1 项） |
| `cargo build --lib` | 退出码 0，0 warning |

未验证：Windows / Linux 实机（按用户指示本轮不碰）；桌面壳内点击走查仍未做。

## 2026-12-02 — macOS 端 GPU 实测：识别与翻译

环境：macOS 27.2.1 / Apple M2 Pro / 16 GB / arm64。运行时全部是本机应用目录里的：`runtimes/llama-cpp/b12843`、`runtimes/ffmpeg/n8.1.2-2`；识别用系统 `whisper-cli`（`/opt/homebrew/bin/whisper-cli`）。

### 权重：本机下载后实测

| 文件 | 大小 | SHA-256（实测） | 与 `modelCatalog.ts` 一致 |
| --- | --- | --- | --- |
| `ggml-large-v3-turbo-q5_0.bin` | 574,041,195 | `394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2` | 是 |
| `Qwen3-4B-Q4_K_M.gguf` | 2,497,280,256 | `7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5` | 是 |

### 识别：`whisper-cli` 走 Metal

音频：`say -v Kyoko` 合成 8.5 秒日语四句，FFmpeg 转 16 kHz 单声道。参数与 `asr.rs` 一致：`-m <ggml> -f <wav> -l ja -oj -of <base> -pp -t 4`。

| 运行 | 后端 | encode time | total time |
| --- | --- | --- | --- |
| 默认（应用不传 `-ng`） | Metal | 793.8 ms | 1.32 s |
| 加 `-ng` | CPU（4 线程） | 8,493.1 ms | 9.57 s |

- 后端证据：`ggml_metal_library_init: using embedded metal library`，输出 JSON 的 `systeminfo` 带 `MTL : EMBED_LIBRARY = 1`；`-ng` 运行没有这些行，encode 慢 10.7 倍。
- 识别结果 3 段，偏移为毫秒（`0–1100`、`1560–6240`、`6580–8520`），文本与合成句子一致（`九時` 归一成 `9時`）。

### 翻译：`llama-server` b12843 + Qwen3-4B

参数与 `llama.rs` 完全相同：`-m <gguf> -c 4096 -t 4 -ngl <99|0> -np 1 --no-warmup --host 127.0.0.1`。请求用 `translation.rs` 的同一段提示词 + 8 条日语字幕，`temperature 0.2`、`max_tokens 1024`、`chat_template_kwargs.enable_thinking=false`，每个 `-ngl` 各自启动独立进程（第二轮曾因端口未释放打到同一进程，已修正后重跑）。

| `-ngl` | 层卸载（日志实测） | prompt eval | 生成 | 整批耗时 | JSON 解析 |
| --- | --- | --- | --- | --- | --- |
| 99 | `offloaded 37/37 layers to GPU`，37 层逐条 `assigned to device MTL0` | 186 tok / 380 ms = **489.0 tok/s** | 76 tok / 1586 ms = **47.3 tok/s** | **1.98 s** | 8/8 |
| 0 | `offloaded 0/37 layers to GPU` | 186 tok / 2254 ms = 82.5 tok/s | 78 tok / 2960 ms = 26.0 tok/s | 5.23 s | 8/8 |

两次都返回等长 JSON 数组，按 `parse_translations` 的口径 8/8 通过；译文正确，例如 `おはよう、今日もいい天気だね。` → `早上好，今天天气真好啊。`、`そんなこと言われても困るなあ。` → `听到这种话真让人困扰。`。

### 本轮未验证

- 桌面壳内的点击走查（导入视频 → 识别 → 自动翻译 → 校对 → 导出）仍未做。应用数据库里还没有模型安装记录：这两份权重是命令行放到 `~/KoeSubData/models` 并本地校验的，界面仍会显示未安装。两个文件已改名为应用的 `*.part` 命名（`Qwen3-4B-Q4_K_M.gguf.part`、`ggml-large-v3-turbo-q5_0.bin.part`，字节未变、哈希仍一致），在模型页点一次下载会走 `Fetch::AlreadyComplete`（服务端对完整偏移回 416），只重新做一次 SHA-256 校验并写入 `model_files`，不重新传输。这一步没在本轮验证。
- HTDemucs / CoreML 分离本轮未重跑，数值仍以 2026-12-01 段落为准。
- Windows / Linux 全部未验证（本轮按用户要求只做 macOS）。

## 2026-12-01 — 三处推理默认走 GPU（Metal / CoreML）

环境同上（macOS 27.2.1 / Apple M2 Pro / 16 GB / arm64）。

| 检查项 | 命令 | 结果 |
| --- | --- | --- |
| TypeScript 严格检查 | `npx tsc -b` | **通过**（退出码 0） |
| 前端单元测试 | `npm test` | **通过**（8 文件 / 56 测试） |
| 前端构建 | `npm run build` | **通过**（JS 346.97 kB / gzip 108.99 kB） |
| Rust 单元测试 | `cargo test --lib` | **通过**（83 passed，4 ignored；4 条为联网下载测试，需手动 `--ignored` 运行） |
| Rust 库构建 | `cargo build --lib` | **通过**，0 warning |

### Metal 设备

- `llama-server --list-devices`（b12843）：`MTL0: Apple M2 Pro (12124 MiB, 12123 MiB free)`。
- `llama.rs` 现在传 `-ngl 99`；本机未下载 Qwen3-4B，因此没有 Metal 下的真实翻译耗时，不声称提速。
- `whisper-cli --help`：`-ng, --no-gpu [false]`，应用不传该参数，识别默认走 GPU。

### HTDemucs 执行提供者（实测）

5 秒合成立体声（FFmpeg `amerge`，左 220 Hz、右 440 Hz），同一份代码与音轨。**注意：以下数字来自 debug 构建（`cargo test`，未优化）**，release 会快很多；它们只用于比较两种 EP 的相对开销，不能当作产品性能：

| 运行 | 选中 EP | 耗时 | vocals 大小 |
| --- | --- | --- | --- |
| CPU 基准（`STEMMER_EP_DISABLE=coreml`） | CPU | 32.4 s | 882,044 B |
| CoreML 首次 | CoreML | 106.0 s | 882,044 B |
| CoreML 预热后 | CoreML（`attempt #1`） | 39.4 s | 882,044 B |

- 日志：`Configured EP candidates: ["CoreML"]`、`✅ Execution provider selected: CoreML (attempt #1)`。
- 结论：CoreML 路径可用，但比 4 线程 CPU 慢约 21%；首次运行还要为模型特化多付约 70 秒。保留 CoreML 是因为用户要求推理不占用 CPU，不是因为它更快；`STEMMER_EP_DISABLE=coreml` 可回到 CPU。

未验证：Metal 下的真实翻译速度（模型未下载）；CUDA 包尚未本地量测；Vulkan 已 pin 但 Windows 实机未跑过。

## 2026-12-01 — 可选 ML 人声分离（HTDemucs / ONNX Runtime）

环境同上（macOS 27.2.1 / Apple M2 Pro / arm64）。`stem-splitter-core` 1.2.0，CPU-only（`default-features = false`），模型 209,884,896 B。

| 检查项 | 命令 | 结果 |
| --- | --- | --- |
| TypeScript 严格检查 | `npx tsc -b` | **通过**（退出码 0） |
| 前端单元测试 | `npm test` | **通过**（8 文件 / 56 测试） |
| 前端构建 | `npm run build` | **通过**（JS 346.91 kB / gzip 108.95 kB） |
| Rust 单元测试 | `cargo test --lib` | **通过**（76 passed，4 ignored；新增 2 条分离缓存/镜像测试） |
| Rust 库构建 | `cargo build --lib` | **通过**，无 warning |
| 模型 SHA-256 | `shasum -a 256 htdemucs.ort` | `09dc165512d8ef7480bcb2cacea9dda82d571f8dbf421d8c44a2ca5568bec729` |

独立分离验证（5 s 合成立体声：中央 440 Hz 对白 + 两侧 180/260 Hz 音乐）：

- `split_file` 返回 `sep-in_vocals.wav`，退出码 0，debug 构建耗时 18.1 秒。
- 原始 220 Hz 频段 −23.05 dB；vocals 中 220 Hz −71.89 dB（音乐被压制约 49 dB）。
- 原始 440 Hz 频段 −13.47 dB；vocals 中 440 Hz −56.92 dB（绝对电平低，后续 `speechnorm` 会拉回）。
- 对白/音乐相对差从 9.6 dB 提升到 15.0 dB。

未验证：桌面壳内的「AI 分离 → 识别」全链路（Whisper 模型未下载）；Windows / Linux 构建与运行；Tauri 打包后 ONNX Runtime 动态库是否随包分发。

## 2026-12-01 — 识别前人声加强

环境同上（macOS 27.2.1 / Apple M2 Pro / arm64）。FFmpeg n8.1.2 由应用 runtime 提供。

| 检查项 | 命令 | 结果 |
| --- | --- | --- |
| TypeScript 严格检查 | `npx tsc -b` | **通过**（退出码 0） |
| 前端单元测试 | `npm test` | **通过**（8 文件 / 56 测试） |
| 前端构建 | `npm run build` | **通过**（JS 345.15 kB / gzip 108.38 kB） |
| Rust 单元测试 | `cargo test --lib` | **通过**（74 passed，4 ignored；新增 1 条人声加强滤镜测试） |
| Rust 库构建 | `cargo build --lib` | **通过**，无 warning |

合成音轨验证（10 s，立体声：中央 440 Hz 对白 + 两侧 180/260 Hz 音乐）：

- 完整滤镜链退出码 0。
- 220 Hz 音乐频段 −6.5 dB，440 Hz 对白频段 −3.9 dB；相对改善约 2.6 dB。
- 这是带通 + 对白提取 + FFT 降噪 + 语音归一化，不是 ML 源分离；与对白重叠的音乐可能仍有残留。

未验证：尚未用真实视频对比开关前后的识别结果（Whisper 模型未下载）；未人工点检设置页开关。

## 2026-12-01 — 本地自动翻译（llama.cpp + Qwen3-4B）

环境同下（macOS 27.2.1 / Apple M2 Pro / arm64）。`llama-server` b12843 已安装在应用 runtime 目录。

| 检查项 | 命令 | 结果 |
| --- | --- | --- |
| TypeScript 严格检查 | `npx tsc -b` | **通过**（退出码 0） |
| 前端单元测试 | `npm test` | **通过**（8 文件 / 56 测试） |
| 前端构建 | `npm run build` | **通过**（项目页收敛后重新构建：JS 344.62 kB / gzip 108.25 kB） |
| Rust 单元测试 | `cargo test --lib` | **通过**（73 passed，4 ignored；新增 5 条翻译 JSON 解析测试） |
| Rust 库构建 | `cargo build --lib` | **通过**，无 warning |

未验证：Qwen3-4B 权重尚未下载，真实翻译未运行；`llama-server` 路径检测与模型加载时间未实测。

## 2026-12-01 — 恢复原文校对与日中双语字幕

环境同上（macOS 27.2.1 / Apple M2 Pro / arm64）。

| 检查项 | 命令 | 结果 |
| --- | --- | --- |
| TypeScript 严格检查 | `npx tsc -b` | **通过**（退出码 0） |
| 前端单元测试 | `npm test` | **通过**（8 文件 / 56 测试；SRT 覆盖日语/中文/双语三种变体与空翻译跳过） |
| 前端构建 | `npm run build` | **通过**（JS 345.96 kB / gzip 108.87 kB） |
| Rust 单元测试 | `cargo test --lib` | **通过**（66 passed，4 ignored；字幕往返测试覆盖 `chinese` / `status`） |
| Rust 库构建 | `cargo build --lib` | **通过**，无 warning |

未验证：未在桌面壳内实际编辑、确认、等待自动保存或执行三种导出；未导入真实项目验证回写后的 `chinese` / `status`。

## 2026-12-01 — 基础运行环境补齐与模型路径

环境同下（macOS 27.2.1 / Apple M2 Pro / arm64，whisper.cpp 1.9.5）。

| 检查项 | 命令 | 结果 |
| --- | --- | --- |
| TypeScript 严格检查 | `npx tsc -b` | **通过**（退出码 0） |
| 前端单元测试 | `npm test` | **通过**（8 文件 / 53 测试；新增 3 条：平台默认目录、旧默认值迁移、保存路径不被覆盖） |
| 前端构建 | `npm run build` | **通过**（JS 338.92 kB / gzip 106.68 kB） |
| Rust 单元测试 | `cargo test --lib` | **通过**（66 passed，4 ignored；新增 `the_default_model_directory_is_absolute_and_named`、`the_system_whisper_runtime_is_listed_but_not_managed`） |
| Rust 库构建 | `cargo build --lib` | **通过**，无 warning |

未验证：Windows 实机上的路径展开与 `list_runtimes` 输出；设置页新增的 whisper.cpp 行未人工点检。

## 0. 2026-11-30 — 收敛后验证（v0.1 核心识别链路）

环境：macOS 27.2.1 / Apple M2 Pro / arm64，whisper.cpp 1.9.5（Homebrew），FFmpeg `n8.1.2-2`（应用安装）。

| 检查项 | 命令 | 结果 |
| --- | --- | --- |
| TypeScript 严格检查 | `npx tsc -b` | **通过**（退出码 0） |
| 前端构建 | `npm run build` | **通过**（1748 模块，JS 338.12 kB / gzip 106.40 kB） |
| 前端单元测试 | `npm test -- --run` | **通过**（8 文件 / 50 测试） |
| Rust 单元测试 | `cargo test --lib` | **通过**（64 passed，4 ignored 网络测试） |
| Rust 库构建 | `cargo build --lib` | 见下方补记 |

### 0.1 真实识别验证

以 `kotoba-tech/kotoba-whisper-v2.2` 的 26.6 秒日语示例音频，使用应用自己的 FFmpeg：

```bash
ffprobe ... jp-sample.mp3                # 26.644898 秒
ffmpeg ... -ac 1 -ar 16000 -c:a pcm_s16le jp-sample.wav
whisper-cli -m ggml-large-v3-turbo-q5_0.bin -f jp-sample.wav -l ja -oj -of /tmp/jp-out -pp -t 8
```

结果：退出码 0，4 段日语字幕，stderr `total time = 2115.35 ms`；JSON 中 `offsets.from/to` 为 `0 / 5040` 等整毫秒值，与 `asr.rs` 的解析一致。

### 0.2 未验证

- 未启动桌面壳，未人工点击导入、识别、取消与导出；本轮只验证了构建、逻辑与真实命令行识别。
- Windows / Linux 的 whisper-cli 与 FFmpeg 路径未验证。
- 未验证 large-v3 权重（下载与哈希尚未完成）。

---

> 批次：Phase 1 — UI Preview
> 日期：2026-11-26
> 环境：macOS 27.2.1（本机，arm64）、Node v24.22.3、npm 11.19.1、Rust 1.100.0

## 1. 结论

| 检查项 | 结果 |
| --- | --- |
| TypeScript 严格类型检查 | **通过** |
| 前端生产构建 | **通过** |
| Tauri 桌面打包 | **通过** |
| 桌面应用启动冒烟 | **通过** |
| 7 个页面交互走查 | **通过** |
| 控制台未捕获错误 | **无** |
| 自动化单元/端到端测试 | **尚未引入（见 §6）** |

Phase 1 功能层面满足验收标准，状态为 `NEEDS_REVIEW`，等待用户人工验收。

## 2. 静态检查与构建

### 2.1 类型检查

```bash
npx tsc -b        # 0 输出，退出码 0
npm run typecheck # tsc -b --noEmit，通过
```

修复前存在 7 个错误：未使用 import、`ModelRecord | undefined`、Vite 配置缺 Node 类型、`@` 别名缺失。均已修复。

### 2.2 前端构建

```bash
npm run build
```

```text
dist/index.html                   0.47 kB │ gzip:   0.30 kB
dist/assets/index-*.css          55.85 kB │ gzip:   9.77 kB
dist/assets/index-*.js          486.83 kB │ gzip: 146.34 kB
✓ built in 1.26s
```

### 2.3 Tauri 桌面构建

```bash
npm run tauri build -- --bundles app
```

```text
Finished `release` profile [optimized] target(s) in 3m 38s
Built application at: src-tauri/target/release/koesub-studio
Bundling KoeSub Studio.app
Finished 1 bundle at:
  src-tauri/target/release/bundle/macos/KoeSub Studio.app (4.47 MiB)
```

- 无 Rust 编译警告导致的失败。
- 图标、能力声明、`tauri.conf.json` 均被正确解析。
- 加入 ErrorBoundary 后再次增量构建（40.34s），产物同为 4.47 MiB，已重新启动并保持存活。

### 2.4 桌面启动冒烟

```bash
open "src-tauri/target/release/bundle/macos/KoeSub Studio.app"
pgrep -fl koesub-studio
```

进程持续存活（>15s），无崩溃。当前执行环境无显示访问权限，无法自动截图原生窗口；请人工确认窗口渲染。

## 3. 浏览器交互走查

开发服务器：`npm run dev` → `http://localhost:1420`。逐页访问并操作，读取控制台错误。

| 页面 | 操作 | 结果 |
| --- | --- | --- |
| 工作台 `#/` | 加载、读取统计与任务 | 渲染正常，无错误 |
| 项目 `#/projects` | 搜索、筛选、新建项目 | 新建后项目数 5 → 6；`activeProject` 保持样片项目 |
| 模型中心 `#/models` | 分类、详情、删除确认、下载控制 | 交互正常；删除弹窗只影响已安装变体 |
| 模型中心 `#/models` | 断点续传演示（38% 暂停） | 继续 → 进度推进；暂停 → 状态恢复；取消 → 回到未安装，`downloadProgress=0` |
| 实验室 `#/lab` | 运行兼容性测试 | 进度 0 → 100%，状态「通过」；记录 3 → 4；指标与日志正确；无错误 |
| 实验室 `#/lab` | 多模型对比未选音频 | 被拦截，Toast「缺少测试音频」；无假运行 |
| 实验室 `#/lab` | 历史记录导出 | 触发 JSON 下载（未逐字节比对） |
| 校对 `#/review` | 确认当前字幕 | 待确认 4 → 3，已确认 10 → 11，自动跳到下一条待校对 |
| 校对 `#/review` | 队列筛选、搜索、快捷键 | 正常；无控制台错误 |
| 编辑器 `#/editor` | 波形定位到字幕中部后拆分 | 15 → 16 条；播放头 00:26.2 |
| 编辑器 `#/editor` | 导出 3 种 SRT | 生成 3 个文件，见 §4 |
| 编辑器 `#/editor` | 撤销/重做、时间码非法输入 | 行为符合预期（非法时间回退，不写坏数据） |
| 设置 `#/settings` | 切换浅色主题 | `data-theme="light"`，`localStorage` 写入 `theme: "light"` |
| 设置 `#/settings` | 本地翻译模型参数 | 上下文、温度、超时均可修改并持久化；未发起任何网络请求 |
| 设置 `#/settings` | 本地翻译模型选择 | 仅有 Qwen3-4B GGUF 选项；显示「引擎未接入」、未安装大小 2.33 GiB 与模型中心入口 |
| 设置 `#/settings` | 远程配置已移除 | 页面不存在 Base URL / API Key 输入；隐私区说明无上传通道 |
| 设置 `#/settings` | 旧版明文 Key 迁移 | 手工写入含 Key 的旧快照后刷新：快照中的 Key 被删除，控制台无错误 |
| 全局 | `⌘K` 命令面板 | 打开、列出页面与主题动作、`Esc` 关闭 |
| 全局 | 切换回深色主题 | `data-theme="dark"` |

**控制台错误：** 全部页面均为 0 条。

## 4. SRT 导出验证

从浏览器下载目录读取 `japanese_chinese.srt`，前两段：

```text
1
00:00:03,200 --> 00:00:06,100
おはよう。今日も早いね。
早上好，今天也来得这么早啊。

2
00:00:06,400 --> 00:00:09,800
うん、昨夜はあまり眠れなくて。
嗯，昨晚没怎么睡好。
```

- 序号连续。
- 时间码为 `HH:MM:SS,mmm`。
- 日语在上、中文在下，共用时间轴。
- 文件以 UTF-8 保存；BOM 开关未在本批次逐字节验证。

同批次还生成了 `japanese.srt`（1180 B）与 `chinese.srt`（1048 B）。

## 5. Mock 失败语义验证

| 场景 | 预期 | 实测 |
| --- | --- | --- |
| `coming_soon` 模型 | `Missing runtime dependency` | 代码路径已实现；UI 显示警告提示（本批次未逐一触发全部模型） |
| 未安装变体 | `Missing model file` | 配置面板提示 + 引擎分支已实现 |
| 运行时不属于变体 | `Runtime mismatch` | 引擎分支已实现 |
| 对比未选音频 | 不启动 | 已实测拦截 |
| 取消测试 | 不写历史 | 代码路径 `LabCancelledError`；本批次未点击取消 |

> 未实测项已在 `TASKS.md` 记录，进入 Phase 4 前需补齐回归。

## 6. 尚未执行的测试

以下为**未完成**项，不得视为通过：

- 无 Vitest / Jest 单元测试（时间码解析、SRT 构建、质量规则、store 撤销栈）。
- 无 Playwright 端到端测试。
- 未对 1000+ 字幕进行性能测试。
- 未在 Windows x64 / ARM64 实机构建。
- 未验证 macOS 公证、签名、DMG 安装、自动更新。
- 未验证真实模型下载、磁盘中断与 llama.cpp 推理。

## 7. 复现步骤

```bash
cd /Users/cainluo/Desktop/Projects/KoeSubStudio
npm install
npm run typecheck
npm run build
npm run tauri build -- --bundles app
open "src-tauri/target/release/bundle/macos/KoeSub Studio.app"
```

浏览器走查：

```bash
npm run dev
# 打开 http://localhost:1420
```

## 8. 验收建议

请重点检查：

1. 模型中心的下载按钮应为禁用状态，卡片标注「下载器未实现（Phase 2）」。
2. 实验室跑一次兼容性和一次推理，确认失败原因与「0 条测试记录」一致。
3. 校对中心确认/无法辨认/批量确认的交互。
4. 编辑器拆分/合并/撤销/导出，以及导出的 SRT 在播放器中的显示。
5. 设置项刷新后是否保持。
6. 设置页不应再出现 API Base URL / API Key / 远程端点；模型中心只应有本地模型条目。

## 9. 2026-11-27 P0 数据诚实纠偏验证

> 环境：macOS（本机，arm64）、Node v24、Rust 未重跑打包。

### 9.1 执行的检查

```bash
npx tsc -b        # 退出码 0，无输出
npm run build     # 退出码 0
```

```text
dist/index.html                   0.47 kB │ gzip:   0.30 kB
dist/assets/index-r9wYoMI_.css   55.59 kB │ gzip:   9.76 kB
dist/assets/index-D1Sfjxld.js   459.89 kB │ gzip: 138.46 kB │ map: 2,135.16 kB
✓ built in 1.21s
```

体积较纠偏前下降约 23 kB（删除随机指标、假下载与示例数据导入）。

### 9.2 代码层验证

- 全仓库 `src` 中不再存在 `mockHardware`、`mockData`、`mockLabService`、`runMockLabTest`、`startDownload` 引用。
- `modelCatalog` 全部变体 `installed: false`；只有 Qwen3-4B GGUF 保留完整 SHA-256，其余为 `null`。
- `labService` 任何请求都抛出 `EngineUnavailableError`，没有 `Math.random` 指标、没有写死识别文本。
- 项目、任务、字幕、测试历史初始为空数组；只有 `VITE_DEMO_FIXTURES=true` 才加载 fixture。
- 硬件档案为 `null`，Dashboard / Settings / 实验室显示「未检测」。

### 9.3 未验证项

- 未重跑 `tauri build`（上次记录：4.47 MiB）；本次仅验证前端构建。
- 未在 Windows x64 / ARM64 构建或运行。
- 未发起任何模型下载请求（下载器尚未实现）。

### 9.4 浏览器走查（2026-11-27）

`npm run dev -- --host 127.0.0.1` → `http://127.0.0.1:1420/`（HashRouter 路由，形如 `/#/projects`）。

| 路由 | 结果 |
| --- | --- |
| `#/` | 任务队列「队列已清空」、设备全项「未检测」、最近处理记录空状态正常 |
| `#/projects` | 0 个项目空状态 |
| `#/models` | 6 个模型全部「未安装 / Not Tested」，下载按钮禁用 |
| `#/lab` | 引擎未接入横幅；实点「运行兼容性测试」→ 失败、0 条测试记录、日志如实报 `Missing runtime dependency` |
| `#/review` / `#/editor` | 「还没有可校对的字幕」/「还没有生成字幕」空状态，无死链 |
| `#/settings` | 平台/硬件「未检测」，线程数注明来源为 WebView 报告值 |

控制台无错误、无未捕获异常（仅 Vite HMR 与 React DevTools 提示）。

走查中发现并修复的问题：

1. 项目页 0 个项目时复用筛选空态文案「没有符合条件的项目 / 重置筛选」→ 新增独立无项目空态与「新建项目」入口。
2. 模型中心「可用运行时」写死 Metal/CPU/CoreML/MLX 并声称「按当前平台动态生成」，与实验室「Metal 当前平台不可用」矛盾 → 改为从 `platformRuntimeAvailability` 派生，仅显示 CPU。
3. 模型中心顶部横幅仍写「当前模型元数据与下载流程为演示数据」→ 改为「下载器未实现」。
4. 实验室失败的占位运行把进度推到 100% → 改为保持 0%，与「未实现 / 0 条测试记录」一致。
5. Dashboard「最近项目」0 个项目时只剩表头 → 改为空状态。

修复后重跑：`npx tsc -b` 退出码 0；`npm run build` 退出码 0（`index-meH7y8jq.js` 460.42 kB / gzip 138.54 kB）。

### 9.5 多模型对比失败分支

原问题：失败时行状态停在「运行中」，且结束后仍把进度设为 100%。

修复：`ComparePanel` 对 `EngineUnavailableError` 与未知异常都把 `running`/`queued` 行改为 `failed` 并重置进度；`setProgress(100)` 只在未被取消的正常结束路径上执行。

验证方式：临时把 `modelCatalog` 的默认 `installed` 改为 `true`（仅本地，已还原），在 `#/lab` → 多模型对比 → 开始对比测试。结果：3 行全部显示「失败」，指标列为 `—`，进度条不再渲染，`历史记录 0` / `0 条测试记录`。还原后重新构建通过。

## 10. Phase 2 — 设备检测（2026-11-27）

### 10.1 检查

| 检查项 | 命令 | 结果 |
| --- | --- | --- |
| Rust 单元测试 | `cargo test --lib` | 通过，4 passed（解析、回退、OS 名拆分、本机实测） |
| TypeScript | `npx tsc -b` | 退出码 0 |
| 前端构建 | `npm run build` | 退出码 0，`index-B52SSDQt.js` 463.25 kB（gzip 139.78 kB） |
| 桌面壳实机 | `npm run tauri:dev` | 启动成功，前端启动时自动调用 `get_hardware_profile` |
| 浏览器预览 | `npm run dev` → `#/`、`#/settings` | 显示「无法检测」与原因，无控制台错误 |

### 10.2 本机实测字段（macOS 27.2.1 / arm64）

| 字段 | 实测值 |
| --- | --- |
| `osName` / `osVersion` | macOS / 27.2.1 |
| `cpuModel` | Apple M2 Pro |
| `cpuArchitecture` | aarch64 |
| `cpuCores` | 12 |
| `memoryGb` | 16.0 |
| `gpuModel` | Apple M2 Pro |
| `acceleration` | Metal（平台能力；推理运行时未接入） |
| `dataSource` | detected |

`npm run tauri:dev` 日志：

```text
INFO koesub_studio_lib: hardware profile detected os=Some("macOS") os_version=Some("27.2.1") cpu=Some("Apple M2 Pro") cores=12 memory_gb=16.0 gpu=Some("Apple M2 Pro") acceleration=["Metal"]
```

### 10.3 失败与回退

- 浏览器预览（`npm run dev`）没有 Tauri IPC：状态「无法检测」，文案「浏览器预览无法读取系统信息…」，`profile` 保持 `null`。
- macOS `system_profiler` 结构变化：`parse_profiler_json` 返回 `None` 字段而不是猜测；单元测试 `unknown_schema_yields_no_guesses` 覆盖。
- Windows GPU 探测（PowerShell CIM）仅编译通过，**未在 Windows 实机验证**。
- 重启后项目/字幕保留：见 §11（SQLite 已实现）。

## 11. Phase 2 — SQLite 持久化（2026-11-28）

### 11.1 检查

| 检查项 | 命令 | 结果 |
| --- | --- | --- |
| Rust 单元测试 | `cargo test --lib` | 通过，11 passed（迁移幂等、级联删除、项目/字幕往返、硬件 4 项） |
| TypeScript | `npx tsc -b` | 退出码 0 |
| 前端构建 | `npm run build` | 退出码 0，`index-CAAB4AhE.js` 465.95 kB（gzip 140.66 kB） |
| 桌面壳实机 | `npm run tauri:dev` | 数据库创建成功，启动时真实调用 `list_projects` |
| 浏览器预览 | `#/projects` | 显示「本地数据库未连接」与原因，空状态不被填充，控制台无错误 |

### 11.2 真实数据库（macOS 实机）

启动日志：

```text
INFO koesub_studio_lib: local database ready path=/Users/cainluo/Library/Application Support/studio.koesub.app/koesub.sqlite3
INFO koesub_studio_lib::project_commands: loaded projects from sqlite count=0
```

对同一文件执行 `sqlite3`：

```text
cues  model_files  projects  schema_migrations  settings  test_runs
1|2026-11-28T02:01:47.846Z    -- schema_migrations 行
wal                          -- PRAGMA journal_mode
```

### 11.3 重启后读取（真实进程）

1. 临时用 `sqlite3` 向真实库插入 1 个项目（`tmp-verify-1`）与 2 条字幕，重启应用（`cargo watch` 重建）：

```text
INFO koesub_studio_lib::project_commands: loaded projects from sqlite count=1
INFO koesub_studio_lib::project_commands: loaded cues from sqlite project_id=tmp-verify-1 cues=2
```

2. 删除临时行（`PRAGMA foreign_keys = ON`）后再重启：`count=0`，`SELECT COUNT(*)` 为 `0|0`，字幕随 `ON DELETE CASCADE` 一并删除。

**验证边界**：界面内「新建项目 → 编辑字幕 → 重启」的点击链路未由自动化执行（不对桌面窗口做合成输入）。写入路径覆盖：`projects::insert` / `cues::replace_all` / `update_cue_counts` 的单元测试与该事务代码；读取路径已在真实桌面进程中验证。需要人工点击一次新建与编辑后重启确认。

### 11.4 失败与回退

- 浏览器预览没有 Tauri IPC：`persistence` 为 `unavailable`，项目页显示「本地数据库未连接」与「浏览器预览不写入本地数据库…」，不写入也不填示例数据。
- 数据库打不开或迁移失败：`DatabaseState::Failed`，命令返回「本地数据库不可用：…」，界面显示原因；项目列表保持空。
- 写入失败（磁盘满、约束错误等）：`persistence` 为 `error`，显示后端返回的错误原文，界面不清空为「已保存」。
- schema 版本高于本程序：拒绝打开并提示升级应用（已实现，未在测试中构造该场景）。
- 未覆盖：Windows / Linux 实机数据库读写；大列表（>1000 条字幕）写入耗时。

## 12. Phase 2 — 原生文件选择（2026-11-28）

### 12.1 检查

| 检查项 | 命令 | 结果 |
| --- | --- | --- |
| Rust 库构建（插件注册 + 能力声明校验） | `cargo build --lib` | 退出码 0，无警告 |
| Rust 单元测试 | `cargo test --lib` | 通过，15 passed（新增 4 项路径校验：存在文件、目录、缺失路径、空白路径） |
| 权限标识存在 | `grep dialog: gen/schemas/desktop-schema.json` | 包含 `dialog:allow-open`（未使用 `dialog:default`） |
| TypeScript | `npx tsc -b` | 退出码 0 |
| 前端构建 | `npm run build` | 退出码 0，`index-CbKYuHK0.js` 467.90 kB（gzip 141.45 kB） |
| 桌面壳启动 | `npm run tauri:dev` | 插件注册后启动无 panic，数据库就绪，`list_projects` 正常 |
| 浏览器预览 | `#/projects?new=1` | 选择按钮 `disabled`、输入框只读、显示「浏览器预览没有系统文件选择器…」 |

桌面壳日志（重启后）：

```text
INFO koesub_studio_lib: starting KoeSub Studio shell version="0.1.0" arch="aarch64"
INFO koesub_studio_lib: local database ready path=/Users/cainluo/Library/Application Support/studio.koesub.app/koesub.sqlite3
INFO koesub_studio_lib::project_commands: loaded projects from sqlite count=0
```

### 12.2 行为变更

- 新建项目的媒体路径不再手动输入：`readOnly` 展示，由 `pickMediaFile` 写入；取消选择不改变已选路径。
- 选择后若项目名为空，从文件名推导（同时处理 `/` 与 `\`，Windows 路径正确）。
- 设置页「模型目录 → 浏览」由 `pickDirectory` 写入 `settings.modelDirectory`，输入框仍可手动编辑。

### 12.3 验证边界

- **未验证**：在真实窗口内点击「选择文件」/「浏览」弹出系统对话框并取消或选中。这需要对用户桌面窗口做合成输入，本次未做。需人工点击一次确认：① 对话框能打开；② 选中后路径写入只读框；③ 取消后状态不变。
- 未覆盖：Windows / Linux 的原生对话框外观与过滤行为（仅 macOS 启动验证）。
- 浏览器预览路径已实测：按钮禁用并给出原因，不会静默失败。

### 12.4 提交时的路径校验（2026-11-28 补充）

- 新增 Rust `inspect_media_path`（`src-tauri/src/media.rs`）：`fs::metadata` → `{ exists, isFile }`。路径不存在属于正常回答（`exists: false`），只有元数据读不出来（权限等）才返回错误。日志记录 `media path inspected path=… exists=… is_file=…`。
- 前端 `src/services/mediaService.ts` 桥接；`NewProjectModal` 提交时先校验，按钮显示「校验中…」并在完成前保持禁用。
- 失败分支：不存在 → 「这个路径上没有文件，可能已被移动、重命名或删除，请重新选择。」；是目录 → 「选中的是目录而不是文件，请选择具体的视频或音频文件。」；命令异常 → 显示后端原文。三种情况都不创建项目、不写数据库，弹窗保持打开。
- 单元测试覆盖：存在文件（`exists && isFile`）、目录（`exists && !isFile`）、缺失路径（`exists: false`，不是错误）、空白路径（视为不存在）。
- **未验证**：表单内的错误提示渲染未在界面中实际触发（浏览器预览无法选文件，桌面窗口不做合成输入）；需要人工选择后删掉文件再提交一次确认。

## 13. Phase 3 — 模型下载器（2026-11-28）

### 13.1 检查

| 检查项 | 命令 | 结果 |
| --- | --- | --- |
| Rust 单元测试 | `cargo test --lib` | 通过，24 passed |
| 下载器（本地 HTTP 服务端） | `downloads::tests` | 5 passed：完整下载+校验+原子移动、续传、服务器忽略 Range、校验失败清理、取消保留 `.part` |
| 安装记录 | `db::model_files::tests` | 2 passed：重复写入不重复行且保留安装时间、按变体删除 |
| 命令层防护 | `model_commands::tests` | 2 passed：文件名拒绝 `/`、`\`、`..`；大小格式化 |
| TypeScript | `npx tsc -b` | 退出码 0 |
| 前端构建 | `npm run build` | 退出码 0，`index-D1w1shRW.js` 473.68 kB（gzip 143.23 kB） |
| 桌面壳 | `npm run tauri:dev` | 启动无 panic；日志 `loaded model files from sqlite count=0`（StrictMode 下成对出现），说明前端真实调用了 `list_model_files` |
| 浏览器预览 | `#/models` | 横幅「浏览器预览无法管理模型：…」；10 个变体均「未安装」，下载按钮 `disabled`；Qwen3-4B 无「来源待核对」而其余 5 个模型有此标记 |

### 13.2 下载机制（由本地 HTTP 服务端验证）

- 完整下载：300 KB 服务端 → `.part` 边写边报进度 → 校验 → `rename`；结束时 `.part` 不存在，文件内容与服务器一致，返回的摘要等于实测摘要。
- 续传：预置 50 KB `.part`，首个请求带 `Range: bytes=50000-`（断言在服务端记录里），最终文件完整且未重复写入。
- 服务器忽略 Range：返回 200 全量时必须截断重写，最终文件长度等于原文件（不是 40 KB + 全量）。
- 校验失败：错误摘要 → `DownloadError::Checksum`，`.part` 与目标文件都不存在。
- 取消：标志已置位 → `DownloadError::Cancelled`，目标文件不存在，`.part` 保留供续传。

### 13.3 真实网络（未通过）

```text
curl -I https://huggingface.co/   -> Connection timed out after 12006 ms
curl -I https://example.com/      -> 200
cargo test --lib --ignored network -> FAILED: Unable to connect ... connection timed out
```

- 本机到 `huggingface.co` 不可达，因此 `network_real_source_supports_range_resume`（真实拉取几 MB 后取消并续传）无法验证，保留为 `--ignored`。
- 同一环境下应用内点击「下载」会得到「无法连接下载地址（…）。请检查网络、代理或防火墙设置，然后重试。」，`model_files` 不会写入，目标路径不会留下文件。
- **未验证**：2.33 GiB 全量下载、进程内真实进度事件、重启后安装状态保留（真实下载路径）。

### 13.4 取消与多文件变体（2026-11-28 修正）

| 检查项 | 命令 | 结果 |
| --- | --- | --- |
| Rust 单元测试 | `cargo test --lib` | 通过，28 passed / 1 ignored |
| Rust 库构建（不含 dev-dependencies） | `cargo build --lib` | 退出码 0，泛型命令与 `generate_handler!` 在发布配置下仍编译 |
| TypeScript | `npx tsc -b` | 退出码 0 |
| 前端构建 | `npm run build` | 退出码 0，`index-BotS6m0x.js` 474.56 kB（gzip 143.47 kB） |

- 取消路径：`DownloadError::Cancelled` → `DownloadFailure { kind: "cancelled" }`，事件里的 `downloaded` 取 `.part` 的实际长度（此前固定发 0，进度会被清零）；前端 `modelStore` 据此把状态设为 `cancelled` 且不抛错误、不弹失败 toast，卡片与详情显示「已暂停 · 可继续」而不是「上次下载失败」。
- 多文件变体：`DownloadRequest.fileName` 改为 `files: string[]`；0 个文件 → 「缺少模型文件名。」，≥2 个 → 「这个变体包含 N 个文件，下载器目前只支持单文件变体，因此没有下载任何文件。」，两者都是 `kind: "failed"`，传输前返回，不产生 `.part`，不写 `model_files`。
- 单元测试覆盖：单文件返回文件名；空列表被拒绝；三文件变体被拒绝且错误信息包含文件数；路径注入与大小格式化原有 2 项仍通过。

### 13.5 命令层自动化（2026-11-28 补充）

`model_commands::tests` 不再只测辅助函数：通过 dev-dependencies 打开 `tauri` 的 `test` feature，用 `MockRuntime` 建无窗口 App（内存 SQLite + 默认 `DownloadRegistry`），直接 `block_on(download_model(...))`，所以失败分类、文件系统与 `model_files` 行都是真实命令的结果。

| 测试 | 覆盖 | 断言 |
| --- | --- | --- |
| `a_cancel_is_a_resumable_pause_not_a_failure` | 取消 → 暂停 → 续传 → 安装 | 本地服务端 600 KB、每 16 KiB 停 25 ms，120 ms 时调 `cancel_download` → 返回 `kind: cancelled`；`.part` 保留部分字节（`0 < 长度 < 全量`）；目标文件不存在；`model_files` 无行。随后同一请求续传 → 摘要一致、文件内容全等、`.part` 消失、恰好 1 行安装记录 |
| `a_multi_file_variant_is_refused_before_any_transfer` | 三文件变体 | `kind: failed` 且文案含「3 个文件」；服务端**收到 0 个请求**；模型目录为空；无安装记录 |
| `a_checksum_mismatch_is_a_failure_with_no_leftovers` | 真错误不是暂停 | 错误摘要 → `kind: failed` 且文案含 SHA-256；`.part` 与目标文件都不存在；无安装记录 |

- 取消测试连续跑 3 次均通过（每次约 1.3 s），时序留了约 800 ms 余量，不依赖机器速度。
- 基础设施：本地 HTTP 服务端、摘要与临时目录提取到 `src-tauri/src/test_support.rs`（`#[cfg(test)]`），新增 `serve_paced` 供传输途中取消；`downloads` 的 5 项原有测试改用同一套工具，断言未变。
- 泛型化：`download_model` 与 `resolve_directory` 改为 `R: Runtime`，才能用 mock App 调用；`cargo build --lib` 单独验证发布配置仍然编译。
- **仍未自动验证**：界面文字的渲染（「已暂停 · 可继续」「继续下载」）需要真实桌面窗口才能驱动，未做；它依赖的输入——命令返回的 `kind` 与 `.part` 长度——已由上面的测试固定。

### 13.5 未覆盖

- 界面内点击「下载 / 取消 / 删除」的真实链路：需要人工在桌面窗口操作（不做合成输入）。
- 下载队列、限速、分片并发（本 Phase 未实现）。
- Windows / Linux 上的取消与续传；磁盘不足分支（逻辑存在，未构造）。

## 14. 设置持久化（2026-11-28）

### 14.1 检查

| 检查项 | 命令 | 结果 |
| --- | --- | --- |
| Rust 单元测试 | `cargo test --lib` | 通过，32 passed / 1 ignored |
| 设置存储 | `db::settings::tests` | 2 passed：同一 key 覆盖写、未知 key 返回 `None` |
| 设置命令 | `settings_commands::tests` | 2 passed：JSON 经真实命令往返一致；无记录时返回 `null` 而非默认值 |
| Rust 库构建 | `cargo build --lib` | 退出码 0 |
| TypeScript | `npx tsc -b` | 退出码 0 |
| 前端构建 | `npm run build` | 退出码 0，`index-BngCLRUq.js` 473.93 kB（gzip 143.03 kB） |
| 桌面壳 | `npm run tauri:dev` | 日志 `settings_commands: loaded settings from sqlite stored=false`（StrictMode 下成对），说明前端 hydrate 真实调用了命令；没有记录时界面保持默认值 |

### 14.2 行为

- 桌面端设置写入 `~/Library/Application Support/studio.koesub.app/koesub.sqlite3` 的 `settings` 表（`app_settings` 行，JSON）。
- 浏览器预览写 `localStorage["koesub.settings"]`；旧键 `koesub.app` 启动时删除且不再读取。
- 改动 300 ms 合并写入；失败（数据库不可用、序列化失败）在设置页顶部显示原因，并说明改动只在本次运行有效。
- 窗口布局（侧边栏折叠）改存 `localStorage["koesub.layout"]`。

### 14.3 未验证

- 界面内修改主题/密度/模型目录后重启是否保留、写失败提示的渲染：需人工（`TESTING.md` M-10 / M-11）。本轮不做合成输入。
- Windows / Linux 的数据库路径与权限未验证。

## 15. 前端自动化测试（2026-11-28）

### 15.1 检查

| 检查项 | 命令 | 结果 |
| --- | --- | --- |
| 前端单元测试 | `npm test`（Vitest 5.1.2 + jsdom） | 通过，7 个文件 28 passed，672 ms |
| Rust 单元测试 | `cargo test --lib` | 通过，33 passed / 1 ignored（新增 A-24） |
| TypeScript | `npx tsc -b` | 退出码 0（测试文件一并检查） |
| 前端构建 | `npm run build` | 退出码 0，`index-B27grbqO.js` 473.93 kB（gzip 143.03 kB），与引入测试前一致 |

### 15.2 断言落在哪里

| 断言 | 观察到的真实对象 |
| --- | --- |
| 设置读失败不冒充已保存 | `appStore.settingsError` 含原因，`settings` 仍是默认值 |
| 设置 300 ms 合并 | `saveSettings` 只被调 1 次，参数是两次改动后的快照 |
| 设置写失败 | `settingsError` 含「设置没有写入本地数据库」与「本次运行」；改动仍显示在界面上 |
| 取消不是失败 | `downloads[key].state === "cancelled"` 且 `downloadVariant` 正常 resolve |
| 真错误是失败 | `downloadVariant` 抛出同一错误对象，`state === "failed"` |
| 无 SHA-256 不下发 | `downloadModel` mock 零调用 |
| 项目写合并 / 切项目先写盘 | `saveProjectCues` 调用次数、`(projectId, cues)` 参数 |
| 项目写失败 | `persistence === "unavailable"`，`persistenceError` 含原因 |
| 非桌面环境 | 各 service 抛自己的错误类（`FilePickerUnavailable` / `MediaProbeUnavailable` / `ModelServiceUnavailable` / `PersistenceUnavailable`） |
| 实验室桩不产出记录 | promise 拒绝 `EngineUnavailableError`，进度停在 10，无 `error` 日志出现在取消分支 |
| 删除变体只删自己的文件 | 磁盘上记录文件消失、同目录其他变体文件保留、`model_files` 0 行 |

### 15.3 未覆盖

- 任何渲染结果：jsdom 不证明样式、对比度或布局；界面文案仍需人工（`TESTING.md` M 项）。
- 真实系统能力：文件对话框、SQLite 命令、网络下载、推理引擎仍是 M 项。
- `model-download-progress` 事件到 store 的映射：事件桥只在桌面壳存在，测试里以 store 的 action 覆盖分类逻辑。

## 16. 模型兼容性体检与测试记录（2026-11-28，Phase 4 第一半）

### 16.1 检查

| 检查项 | 命令 | 结果 |
| --- | --- | --- |
| Rust 单元测试 | `cargo test --lib` | 通过，50 passed / 1 ignored（新增 `gguf` 4 项、`db::test_runs` 5 项、迁移 v2 1 项、`lab_commands` 7 项） |
| Rust 库构建（不含 dev-dependencies） | `cargo build --lib` | 退出码 0 |
| 前端单元测试 | `npm test` | 通过，7 文件 30 passed（`labService` 新增 2 项） |
| TypeScript | `npx tsc -b` | 退出码 0 |
| 前端构建 | `npm run build` | 退出码 0，`index-D5UPjY93.js` 475.65 kB（gzip 143.55 kB） |

### 16.2 断言落在哪里

| 断言 | 观察到的真实对象 |
| --- | --- |
| 头部量化与目录一致 | 用真实临时 GGUF 文件（手写头部，`general.file_type = 15`）跑命令，日志含「头部声明 file_type=15（q4_k_m），与目录一致」 |
| 量化不一致是失败 | 同一请求把头部换成 file_type=7（Q8_0）→ `errorSummary` 含「文件与条目不对应」与 `q8_0` |
| 文件被删不当成已安装 | `model_files` 有行、磁盘无文件 → `errorSummary` 含「找不到这些文件」与文件名 |
| 大小不符算损坏 | 记录字节数比磁盘多 1 → 「文件大小与安装记录不一致」 |
| 未安装不说假话 | 无 `model_files` 行 → 「请在模型中心下载」，仍写入一条失败记录 |
| 后端不在变体列表 | 请求 `metal`、变体只发布 `cpu` → `Runtime mismatch` |
| 缺引擎是唯一预留失败 | 文件全通过时 `errorSummary` 只含 `Missing runtime dependency`，状态 `failed`，`dataSource: "inspection"`，`test_runs` 恰好 1 行 |
| 记录不带绝对路径 | 该行全部日志都不含临时模型目录的绝对路径 |
| 迁移不丢历史 | 先停在 v1 并插入一条 `engine` 记录 → 迁移到 v2 后行仍在，`inspection` 可写入 |
| 历史可读可清空 | 两次体检 → `list_test_runs` 2 条且最新在前 → `clear_test_runs` 返回 2 且再查为空 |
| 浏览器预览不假装 | `runCompatibilityTest` 拒绝为 `LabDesktopRequiredError`；`runLabTest` 进度停在 30 且不产出 `TestRun` |

### 16.3 行为

- 体检逐项：平台（OS / 架构 / 家族）、安装记录、磁盘文件与大小、GGUF 头部（magic、版本、张量数、架构）、量化核对、内存预算（模型大小 > 70% 本机内存时给警告）、后端是否在变体发布列表、推理运行时。
- 由于没有推理运行时，体检结果**总是** `failed`，原因行固定为 `Missing runtime dependency: …`；`metrics` 全为 `null`，`transcript` 为空，不加载模型。
- 记录由后端写入 `test_runs`，`modelStore.hydrate()` 在启动时读回（上限 40 条），「清空」删除数据库行而不是只清内存。
- 旧数据：迁移 v2 重建 `test_runs`（SQLite 不能就地改 CHECK），已有行原样搬运。

### 16.4 未覆盖

- 真实 2.33 GiB `Qwen3-4B-Q4_K_M.gguf` 跑一次体检：本机仍无法访问 `huggingface.co`，临时文件是手写头部的合成 GGUF（只验头部逻辑，不验真实文件的元数据规模）。
- 界面渲染：体检日志、来源徽章、「清空」后的列表需要人工确认（`TESTING.md` M-12 / M-18）。
- 推理与真实指标：本 Phase 未接入任何引擎，`dataSource: "engine"` 路径仍无实现。

## 17. 字幕原生保存（2026-11-28）

### 17.1 检查

| 检查项 | 命令 | 结果 |
| --- | --- | --- |
| Rust 单元测试 | `cargo test --lib` | 通过，54 passed / 1 ignored（新增 `export_commands` 4 项） |
| Rust 库构建 | `cargo build --lib` | 退出码 0（`dialog:allow-save` 与 `generate_handler!` 在发布配置下通过） |
| 前端单元测试 | `npm test` | 通过，8 文件 34 passed（新增 `exportService` 4 项） |
| TypeScript | `npx tsc -b` | 退出码 0 |
| 前端构建 | `npm run build` | 退出码 0，`index-CTipOE_3.js` 476.82 kB（gzip 143.88 kB） |

### 17.2 断言落在哪里

| 断言 | 观察到的真实对象 |
| --- | --- |
| 写入字节与内容一致 | 临时目录里的真实文件，`read_to_string` 与传入字符串全等，返回字节数等于 `contents.len()` |
| BOM 只来自内容 | 带 BOM 的文件前 3 字节是 `EF BB BF`；不带 BOM 的不是；写入器不自行增删 |
| 不自动建目录 | 父目录不存在 → 错误含「保存目录不存在」，且该目录仍然不存在 |
| 目录或空路径被拒 | 目标是目录 → 「不是文件」；空格路径 → 「没有选择保存位置」 |
| 浏览器预览不弹对话框 | `save()` 未调用、`write_subtitle_file` 未调用，调用的是下载函数 |
| 桌面写入走所选路径 | `save()` 参数含 `defaultPath`；`invoke("write_subtitle_file", { path, contents })` 参数完全一致；返回 `mode: "file"` 与字节数 |
| 取消不写文件 | `save()` 返回 `null` → `mode: "cancelled"`，后端与下载都未被调用 |
| 写失败不报成功 | 后端拒绝 → promise 抛出含「保存目录不存在」的错误 |

### 17.3 未覆盖

- 系统保存对话框本身（打开、默认名、取消按钮）需要人工点击：不做合成输入（`TESTING.md` M-19）。
- 导出的 SRT 在 Jellyfin / Plex / VLC 里的实际显示未验证（无播放器环境）。
- 批量导出到同一目录、文件名模板、覆盖确认：已于 2026-11-29 完成，见 §18；ASS / 纯文本与 CRLF 选项仍属 Phase 11 未完成部分。

## 18. 批量导出到同一目录（2026-11-29，Phase 11 第二切片）

环境：macOS 27.2.1 · Apple M2 Pro · node v24.22.3 / npm 11.19.1。

### 18.1 命令结果

| 命令 | 结果 |
| --- | --- |
| `cargo test --lib` | **59 passed / 1 ignored**（新增批量导出 5 项） |
| `cargo build --lib` | 退出码 0，无警告 |
| `npm test` | **8 文件 40 passed**（709 ms） |
| `npx tsc -b` | 退出码 0 |
| `npm run build` | 退出码 0（`index-DFWVydVy.js` 480.57 kB / gzip 144.83 kB） |

### 18.2 实际断言

| 断言 | 证据 |
| --- | --- |
| 整批写入同一目录 | 两个文件都出现在所选目录且内容逐字相等；`.ep01.japanese.srt.koesub-part` 不存在 |
| 未确认不覆盖 | 已有文件内容仍为 `old`，命令返回含「已存在」的错误；`plan_subtitle_export` 先列出该名字 |
| 确认后覆盖 | `overwrite: true` 后文件内容变为 `new` |
| 路径逃逸被拒 | `../escaped.srt` 被拒，目录外没有生成文件 |
| 重名与缺失目录零写入 | 重名（`a.srt` / `A.srt`）被拒且目录为空；不存在的目录被拒且不被创建 |
| 空批次 / 空目录 | 分别返回「没有要导出的文件」与「没有选择导出目录」 |
| 前端批量路径 | `plan_subtitle_export` 参数与返回值原样传递；`export_subtitles` 收到目录、文件与 `overwrite`；浏览器预览逐个下载且不发命令；覆盖拒绝的错误原样抛出 |
| 文件名模板 | 空前缀 → `japanese.srt`；` EP01 ` → `EP01.chinese.srt` |

### 18.3 未覆盖

- 系统目录选择器、前缀输入与「覆盖并导出」按钮的真实点击（`TESTING.md` M-20）：不做合成输入。
- ASS / 纯文本格式、CRLF 换行与导出报告落盘：Phase 11 仍未实现。

## 19. 基础运行环境一键安装（2026-11-29）

环境：macOS 27.2.1 · Apple M2 Pro · node v24.22.3 / npm 11.19.1。

### 19.1 命令结果

| 命令 | 结果 |
| --- | --- |
| `cargo test --lib` | **72 passed / 2 ignored**（新增 `runtimes` 4 项、`runtime_commands` 7 项、`db::runtimes` 2 项） |
| `cargo test --lib -- --ignored network_installs_the_pinned_llama_cpp_archive` | **passed**（7.19s）：从 GitHub 下载 `llama-b12843-bin-macos-arm64.tar.gz`，SHA-256 与目录里钉住的值一致，解压后 `llama-server --version` 正常执行 |
| `cargo build --lib` | 退出码 0 |
| `npm test` | **10 文件 54 passed**（886 ms） |
| `npx tsc -b` | 退出码 0 |
| `npm run build` | 退出码 0（`index-CYaZl-Eo.js` 487.48 kB / gzip 146.72 kB） |

### 19.2 实测记录

- 目录里四个平台的 SHA-256 都是先下载对应归档、用 `shasum -a 256` 量出来的（macos-arm64 `4804463f…`、macos-x64 `673affdd…`、ubuntu-x64 `742c6c06…`、win-cpu-x64 `53cc9a5e…`），不是抄发布说明。
- 真实归档结构：tar.gz 只有一个顶层目录 `llama-b12843/`（安装后摊平），`LICENSE` 随包；Windows zip 是根目录平铺的 `.dll` + `.exe`。
- 真实网络测试第一次因 GitHub 连接超时失败（与本机到 `huggingface.co` 的故障同源），第二次通过：失败时是真实网络错误被报出来，不是静默成功。
- `downloads::network_real_source_supports_range_resume`（Hugging Face）仍失败：本机到 `huggingface.co` 连接超时。

### 19.3 未覆盖

- 设置页「一键安装」按钮的真实点击与进度条渲染（M-21），不做合成输入。
- 真实网络下半途取消后的续传（单测覆盖了取消语义、`.part` 保留与摘要不符的清理）。
- FFmpeg 不在目录里：未见官方 macOS 二进制，常见静态包是 GPL 构建，需要单独的许可与来源 ADR。

## 20. 下载源：官方 / 国内镜像（2026-11-29）

环境：macOS 27.2.1 · Apple M2 Pro · 同一台机器（本机直连 `huggingface.co` 超时、GitHub 时通时断）。

### 20.1 命令结果

| 命令 | 结果 |
| --- | --- |
| `cargo test --lib` | **75 passed / 4 ignored**（新增 `runtimes` 2 项、`runtime_commands` 1 项、`downloadSource` 4 项、store 3 项） |
| `cargo test --lib -- --ignored network_installs_the_same_archive_through_the_mirror` | **passed**（93.73s） |
| `cargo test --lib -- --ignored network_mirror_supports_range_resume` | **passed**（4.02s） |
| `npm test` | **11 文件 61 passed**（769 ms） |
| `npx tsc -b` | 退出码 0 |
| `npm run build` | 退出码 0（`index-BZPGunPk.js` 489.05 kB / gzip 147.18 kB） |

### 20.2 实测记录

| 检查 | 结果 |
| --- | --- |
| `ghproxy.net` 代理的 16.2 MiB 归档 | `shasum -a 256` = `4804463fe3…c15c48e4`，与官方归档逐字相同 |
| 应用内镜像安装（下载 + 摘要校验 + 解压 + `--version`） | 通过，93.73s（代理比直连慢，但能下） |
| `hf-mirror.com` 的 Qwen3-4B GGUF | 302 到 xet CAS，带 `Range: bytes=0-1023` 返回 206、1024 字节 |
| 应用内下载器走镜像的取消→续传 | 通过（4.02s），`.part` 不被截断 |
| `ghfast.top` | 403，未采用 |

### 20.3 未覆盖

- 模型权重（2.33 GiB）未整份下载；镜像路径的可信度由目录中的 SHA-256 保证，且下载完成后仍会比对。
- 两个界面上的来源切换与真实点击（`TESTING.md` M-22）未做人工验收。
- 镜像可用性随第三方服务变化；地址写在代码里，失效需发版修正。

### 20.4 官方源失败后的一键降级

| 场景 | 行为 |
| --- | --- |
| 运行时在官方源上真实失败 | `mirrorFallbacks[id]` 置位，面板显示「官方源连不上？改用国内镜像」 |
| 用户取消安装 | 不显示该按钮（取消不是网络故障） |
| 点「改用国内镜像」 | 写入 `downloadSource: "mirror"`，用镜像 URL 重跑同一安装，摘要仍按目录校验 |
| 模型下载失败 | 模型卡片与详情出现同一按钮，点击后切换设置并重下同一变体；镜像再失败会 toast 真实原因 |

新增自动化：`A-42`（4 项，见 `TESTING.md`）。本轮清理：删除未使用的 `downloadSourceLabels` / `hasMirror`；`DownloadSource::parse` 不再把空串当官方源；`install_runtime` 的 `source` 从 `Option<String>` 收紧为必填 `String`（前端总是显式传值，空串只可能来自异常调用）。

命令结果：`npm test` **11 文件 64 passed**；`cargo test --lib` **75 passed / 4 ignored**；`npx tsc -b` 与 `npm run build` 退出码 0。

## 21. FFmpeg 进运行环境目录（2026-11-29）

### 21.1 来源与许可的实测依据

- 候选逐一实测后选中 `shaka-project/static-ffmpeg-binaries` 标签 `n8.1.2-2`：四个平台在 GitHub Releases 上都有 ffmpeg + ffprobe 裸可执行文件，因此现有的 `ghproxy.net` 镜像直接可用。
- `ffmpeg -version` 的 configuration 为 `--enable-gpl --enable-version3`，**不含** `--enable-nonfree` → 可再分发，许可记为 `GPL-3.0-or-later`。
- 被排除的：`eugeneware/ffmpeg-static`（实测 b6.1.1 含 `--enable-nonfree`，不可再分发）、`evermeet.cx`（仅 macOS、无 GitHub 镜像）、`BtbN/FFmpeg-Builds`（无 macOS）、`ffbinaries-prebuilt`（macOS 仅 x64、停在 6.1）。理由与影响见 `DECISIONS.md` ADR-026。

### 21.2 摘要来源

8 个文件均实际下载后在本机 `shasum -a 256` 计算，字节数来自 `stat`；不是照抄发布页。macOS arm64 的 `ffmpeg` 额外执行了 `-version`，确认可运行。

### 21.3 安装路径

| 场景 | 结果 |
| --- | --- |
| 目录校验（A-43） | 4 平台 × 2 文件都有 64 位摘要与体积，URL 指向同名资产；缺一个二进制整次拒绝 |
| 多文件安装（A-43） | 两个 Raw 文件依次下载校验、落盘改名、补 `0o755`；进度按两者总量计算 |
| 真实镜像安装（A-45） | 经 `ghproxy.net` 装好 ffmpeg + ffprobe，两份摘要都通过，`-version` 都能跑（284 s）。第一次尝试在传输中失败，重跑通过；首次失败日志未保留完整错误，无法区分是镜像限速/断流还是校验，但应用当时没有记录任何安装（失败路径不留半套）。 |

### 21.4 完整模型下载（A-44）

`cargo test --lib -- --ignored network_downloads_the_full_qwen3_4b_from_the_mirror` 通过（336.27 s）：

- 镜像报告的 total 等于目录值 `2,497,280,256`；
- 落盘文件字节数相同，SHA-256 为 `7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5`；
- `.part` 在校验通过后改名，进度里程碑按 512 MiB 打印（536 MB → 1.07 GB → 1.61 GB → 2.15 GB → 完成）。

### 21.5 本轮命令结果（收录时）

- `cargo test --lib`：**77 passed / 5 ignored**（新增 A-43 两项；A-44/A-45 为网络测试默认忽略）。
- `npm test`：**11 文件 64 passed**；`npx tsc -b` 与 `npm run build` 退出码 0。
- 桌面壳：`npm run tauri:dev` 在 macOS arm64 编译并启动，日志显示数据库就绪、设备检测为 Apple M2 Pro / Metal，面板列出 llama.cpp 与 FFmpeg。

### 21.6 仍未验证

- FFmpeg 在 Windows / Linux 上未实机安装（摘要与体积已实测，安装逻辑跨平台且由 A-36/A-43 覆盖）。
- 点开面板点「一键安装」的人工走查未做（本轮只做了命令行与网络验证）。
- Phase 5 音频抽取仍未实现，装好的 ffmpeg 还没有调用者。

## 22. 体检日志的下一步纠正（2026-11-29）

用户实际跑 Kotoba Whisper v2.2 · Q5_1 · CPU 体检时看到两条误导性提示，已改为如实陈述。

### 22.1 问题

| 原日志 | 问题 |
| --- | --- |
| `模型文件未安装（可在模型中心下载后再测试）` + `请在模型中心下载后再测试` | 该变体 `sha256: null`，下载按钮本来就是禁用的，这条建议用户无法执行 |
| `推理运行时 · 失败：本版本没有 CPU 的推理运行时适配器` | 没区分 Whisper 与 GGUF 文本模型；也没读 llama.cpp 安装记录，已装与未装长得一样 |

### 22.2 改动

- `labService.ts`：`missingModelLine()` —— `sha256 === null` 时说明「文件清单与 SHA-256 尚未核对，应用内下载保持禁用」。
- `lab_commands.rs`：新增 `CompatibilityRequest.downloadable`（前端传 `variant.sha256 !== null`）、`family`；`engine_detail()` 按 `engine_plan()` 分派：
  - `Whisper` → 需要 whisper.cpp（本版本无运行时、无适配器；llama.cpp 不能加载 Whisper）；
  - `Qwen3`（GGUF 文本）→ 已装 llama.cpp 报版本号 + 缺适配器；记录在但 `llama-server` 丢失报需重装；无记录报未安装 + 缺适配器；
  - 其余家族保持原句。

### 22.3 验证

| 检查 | 结果 |
| --- | --- |
| `npx tsc -b` | 0 |
| `npx vitest run src/services/labService.test.ts` | 5 passed（新增「不禁用下载的变体不提示去下载」） |
| `cargo test --lib` | **80 passed / 6 ignored**，新增 3 项：未核实变体不提示下载、Whisper 家族报 whisper.cpp、llama.cpp 已装不当成缺失 |
| `npm run build` | 0（490.99 kB / gzip 147.75 kB） |
| `cargo build --lib` | 0 |

### 22.4 仍未做

- 未在运行中的窗口里重新点一次体检核对新文案（需要重启 `tauri dev` 通过 Rust 重编译才能看到后端新句子）。
- 推理适配器仍未写：Whisper 也仍缺 whisper.cpp 运行时，Kotoba 条目本身还没有可核对的发布清单与 SHA-256。

## 23. Qwen3-4B 本机 llama.cpp 推理纵切（2026-11-30）

### 23.1 实现

- `src-tauri/src/llama.rs`：启动已安装的 `llama-server`（端口由应用绑定 `127.0.0.1:0` 取空闲端口，`-ngl 0` 纯 CPU，`-np 1`，`--no-warmup`），轮询 `/health` 得到加载时间；`/v1/chat/completions` 用 `stream: true` 读 SSE，首个 `delta.content` 即首 token；监控线程每 100 ms 采样子进程 RSS 取峰值。`Drop` 里 `kill` + `wait` 并删临时日志，错误信息只带 llama.cpp 日志末几行且剥掉模型目录。
- `lab_commands::run_inference_test`：先核对 `model_files` 记录、磁盘文件大小、`llama.cpp` 安装记录与 `llama-server` 是否存在，再进入 `spawn_blocking` 推理；只有生成成功才写 `test_runs`（`dataSource: "engine"`、`status: "passed"`、真实 `loadMs` / `firstTokenMs` / `totalMs` / `peakMemoryMb`、`transcript`）。前置条件不满足时返回原因，**不写记录**。
- 提示词模板固定在 Rust（日语 → 简体中文，`max_tokens` 256），前端只提供待翻译的日语文本；`temperature`、`contextLength`、`timeoutSeconds` 来自实验室配置与设置。
- 兼容性体检的「推理运行时」改为读真实安装状态：Qwen3 家族 + `llama-server` 在盘上 → 通过，并注明体检只读文件；否则失败并指出安装位置。

### 23.2 真实推理（macOS 27.2.1 · Apple M2 Pro · CPU · 8 线程）

| 项 | 实测值 |
| --- | --- |
| 模型 | `Qwen3-4B-Q4_K_M.gguf`，`hf-mirror.com` 下载，2,497,280,256 字节，SHA-256 `7485fe6f…4fdf5` |
| 运行时 | 应用内安装的 llama.cpp `b12843`（`llama-server` 1.1.0-dev，Darwin arm64） |
| 输入 | 「おはよう。今日も早いね。」 |
| 输出 | 「早上好。今天也这么早啊。」 |
| 加载时间 | 11,215 ms |
| 首 token | 1,155 ms |
| 总耗时 | 3,043 ms |
| 峰值内存 | 4,772 MB（子进程 RSS） |
| 记录 | `dataSource: "engine"`、`status: "passed"`、只写一条，`audioDurationMs` / RTF / CER 等仍为 `null` |

### 23.3 命令结果

| 命令 | 结果 |
| --- | --- |
| `npx tsc -b` | 退出码 0 |
| `npm run build` | 退出码 0（`index-DUeK8yf7.js` 493.07 kB / gzip 148.36 kB） |
| `npm test` | **11 文件 67 passed**（`labService.test.ts` 7 项，新增后端调用与「不可用家族仍拒绝」） |
| `cargo test --lib` | **87 passed / 7 ignored**（新增 4 项前置条件测试 + `llama` 3 项纯函数测试） |
| `cargo test --lib -- --ignored network_generates_a_translation_with_the_real_qwen3_4b` | **passed**（14.41 s） |
| `cargo build --lib` | 退出码 0 |

### 23.4 未覆盖 / 仍需人工

- 未在运行中的桌面窗口里点一次完整流程（模型需通过「模型中心」下载才会写入 `model_files` 行，本轮验证用的是临时目录里的真实文件 + 测试专用数据库行）；已在 `TESTING.md` 登记为 M-23。
- 正在生成的请求无法中途取消：只有超时（默认 120 s）会结束它；进程在退出时由 `Drop` 结束。
- Metal / Vulkan 后端未接（UI 已标不可用），Whisper 仍无 whisper.cpp 运行时与适配器；批量字幕翻译与流水线集成未做。
- 只在一台 macOS arm64 机器上实测；Windows / Linux 的 `llama-server.exe` 启动路径已按平台取名，但未在实机跑过。

## 2026-12-01 — PC GPU 分派

- 已实测 Windows Vulkan 包（39,399,534 B，SHA-256 `36c21a6f74695b573a9099cc78073d2b880e01c71faf43414c2bc3c1dea90826`），已 pin 入目录。
- 探测代码在 `src-tauri/src/gpu.rs`：macOS `system_profiler`、Windows `Get-CimInstance Win32_VideoController`（`CREATE_NO_WINDOW`）、Linux `/sys/class/drm/*/device/vendor` 的 PCI ID。决策：先下 Vulkan（所有顯卡，NVIDIA 也能跑）或 NVIDIA 走 CUDA（待本地量测）；AMD/Intel 必然 Vulkan；探测不到卡则回退 CPU。目录里「没有对应 pin」时回退到 CPU 包（已验证），不会因找不到 CUDA 就报不支持。CUDA 包（763 MB，官方 b12843 release）仍待本地量测以确认 SHA-256，量测完成后再加入目录。

## 2026-12-03 — 测试基建：UI 测试 + macOS/Windows CI

### 24.1 新增

- **前端测试配置**：`vitest.config.ts` 的 `include` 改为 `src/**/*.test.{ts,tsx}`，新增 `src/test/setup.ts`（`@testing-library/jest-dom/vitest` + 每个测试后 `cleanup`）。
- **新增 devDependencies**：`@testing-library/react` 16、`@testing-library/user-event` 14、`@testing-library/jest-dom` 6、`@vitest/coverage-v8` 5（`npm audit` 0 漏洞）。理由见 `DECISIONS.md` ADR-033。
- **Rust 补测**：`project_commands` 4 项（建项目 → 列表字段、存 cues 刷新 `cue_count`、较短列表删除被丢弃行、无字幕返回空列表）；`asr` 1 项（ffprobe 读不到声道数时按立体声提取对白）。
- **前端 store 补测**：`modelStore.test.ts` 8 项（浏览器预览、只标记真实安装、`sha256: null` 拒绝、镜像 URL + 摘要、取消不抛错、失败标记、卸载重读、镜像重试）；`projectStore.test.ts` 8 项（读列表、预览不可用、导入置顶、迟到 cues 忽略、400 ms 合并写、写失败保留编辑、浏览器拒绝识别、识别后刷新并清进度）。这两份测试在 commit `245939b` 随实验室一并被删掉，本轮按现在的模型/项目链路重写。
- **组件/UI 测试**：`HomePage` 4、`ModelCenterPage` 3、`RuntimesPanel` 4、`NewProjectModal` 4、`SettingsPage` 3（共 5 个文件 18 项）。`NewProjectModal` 走真实桌面选择器路径，不向只读输入框伪造 `change` 事件。
- **CI**：`.github/workflows/ci.yml`（`macos-latest` + `windows-latest` 矩阵：`npm ci`、`npm test`、`npm run build`、`cargo test --lib`、`cargo build --lib`）；`.github/workflows/build.yml`（手工或 `v*` 标签：macOS 产 `.dmg`、Windows 产 NSIS `.exe`，上传 artifact）。
- **覆盖率**：`npm run test:coverage` 使用 `@vitest/coverage-v8`。

### 24.2 验证（本机 macOS 27.2.1 · Apple M2 Pro）

| 检查 | 结果 |
| --- | --- |
| `npx tsc -b` | 退出码 0 |
| `npm test` | **15 文件 / 90 passed**（原 8 文件 / 56） |
| `npm run build` | 退出码 0（`index-BgSG_a3N.js` 347.08 kB / gzip 109.06 kB） |
| `npm run test:coverage` | All files **71.64% stmts / 64.61% branch / 66.11% funcs / 71.19% lines** |
| `cargo test --lib` | **88 passed / 0 failed / 4 ignored**（原 83 passed / 4 ignored） |
| `cargo build --lib` | 退出码 0 |

覆盖率最低的几处，都是只做 `invoke` 转发的服务：`asrService` 7.69%、`settingsService` 7.69%、`modelService` 19.23%、`projectService` 40%。这些模块的行为由 store / 命令层测试间接覆盖，见 `TESTING.md` B-01。

### 24.3 未验证

- **CI 首跑失败，修复后未重跑**：见 §24.4，两个平台都卡在 `Frontend unit tests`（Node 20 与 `undici@8` 不兼容），`cargo test` / `cargo build` / Windows NSIS 打包至今没有任何 CI 结论。
- **打包产物未打开**：只写了构建 workflow，本机未用它产出 `.dmg` / `.exe`，也未启动。
- **Rust 行覆盖率未测**：未安装 `cargo-llvm-cov`，也没有进 CI。
- **UI 测试只跑 jsdom**：没有真实 WebView；`NewProjectModal` 的桌面选择器被 mock，未点过真实系统对话框。

### 24.4 CI 首跑结果（run `47026476985` · commit `f346b10`）

| job | 结果 | 停在哪一步 |
| --- | --- | --- |
| `Test (macos-latest)` | **failure** | 第 7 步 `Frontend unit tests`，其后的类型/构建/`cargo test`/`cargo build` 全部 skipped |
| `Test (windows-latest)` | **failure** | 同上 |

失败原因（本机用干净 clone 复现，不是从 CI 日志读到的）：CI 的 Node 20 下 `jsdom@31 → undici@8.14` 在 import 阶段访问 `zlib.createZstdDecompress`（Node 22.15+ 才有），报 `TypeError: Cannot read properties of undefined (reading 'bind')`；15 个测试文件全部 `Failed to start forks worker`，汇总为 `Test Files no tests / Tests no tests / Errors 15`。同一份代码改用 Node 22 跑：**15 文件 / 90 passed**，与本机 Node 24 结果一致。

已改：`ci.yml` 与 `build.yml` 的 `node-version: 22`，`package.json` 加 `engines.node: "^22.22.2 || ^24.15.0 || >=26.0.0"`（直接照抄 `jsdom@31` 声明的引擎范围，22 线取 22.22.2 而不是 `undici` 要求的 22.15）。**修复后尚未重跑 CI**，所以 Windows 的 Rust 编译与 NSIS 打包仍未验证。

取日志的通道：GitHub REST 的 job 日志接口（`/actions/jobs/<id>/logs`）需要仓库管理权限，未认证请求只能读到 run/job 的结论（`conclusion` 与每一步的 `status`），读不到日志正文；页面 HTML 的日志是懒加载的。可行做法是 `brew install gh` + `gh auth login`，之后 `gh run view <run-id> --log-failed`。

### 24.5 CI 第二次跑（run `47058075381` · commit `14c17b4`）

| job | 结果 | 每一步 |
| --- | --- | --- |
| `Test (macos-latest)` | **success** | 7 `npm test`、8 `npm run build`、9 `cargo test --lib`、10 `cargo build --lib` 全部 success |
| `Test (windows-latest)` | **failure** | 1–8 success，**9 `Rust unit tests` failure**，10 `cargo build --lib` skipped |

Node 22 的修复有效：macOS 上前端 90 项、类型检查与构建、Rust 测试与构建首次全部在 CI 里跑通。Windows 的失败点从 `npm test` 前移到 `cargo test --lib`，说明前端在同一份代码下两个平台都正常。

Windows 的具体错误未知：job 日志要仓库管理权限，未认证 REST 返回 `403 Must have admin rights`；本机用 `--target x86_64-pc-windows-msvc` 交叉检查，在 `ring` 的 C 编译阶段因缺 Windows SDK 头文件（`assert.h`）失败，属于本机工具链限制，不能作为项目结论。待办：`gh auth login` 后 `gh run view 47058075381 --log-failed`。

同一次提交里修了一个 Windows 必现阻塞：`asr::find_binary` 用裸名查 `ffmpeg` / `whisper-cli` / `llama-server`，Windows 实际安装的是 `*.exe`，`is_file()` 恒为 false，即应用自己装好的运行环境也检测不到。现改为经 `executable_name()` 加 `EXE_SUFFIX`。验证：`cargo test --lib` 89 passed / 4 ignored、`cargo build --lib` 0。**未在 Windows 实机验证。**
