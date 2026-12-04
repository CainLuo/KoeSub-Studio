# AGENTS.md

本文件面向所有接手 KoeSub Studio 的开发者与 AI Agent。**第 0 步先读 `CLAUDE.md`**（先思考、最小实现、外科式改动、可验证目标）。

> **沟通语言：与本项目用户的所有回复一律使用中文。** 代码、标识符、日志、报错文案按既有约定保留原语言，不要因为这条规则改动它们。

## 1. 项目一句话

KoeSub Studio 是一个本地优先的桌面工具：**导入视频 → 用 FFmpeg 提取音频（可选 HTDemucs 分离人声）→ 用本机 whisper.cpp 识别日语人声 → 用本机 llama.cpp + Qwen3-4B 翻译中文 → 人工校对 → 保存并导出日中双语字幕**。

产品在 2026-11-30 收敛，但**原文校对、日中双语字幕与本地自动翻译保留**：识别后校对原文、用本机 llama.cpp + Qwen3-4B 翻译、人工修改并导出日中双语字幕。以下能力仍**已删除**，不要恢复：模型实验室、多模型对比、强制对齐、VAD、仪表盘、命令面板、播放器、演示数据。

## 2. 当前阶段

**v0.1 核心链路 — `IN_PROGRESS`（代码完成，真实识别与 macOS GPU 推理已实测；等待人工界面走查）。**

自动化测试：前端 23 文件 / 174 项（含 7 个 jsdom 页面测试）、Rust 106 passed / 4 ignored；`.github/workflows/ci.yml` 在 `macos-latest` 与 `windows-latest` 跑测试与构建，`.github/workflows/build.yml` 产 `.dmg` / NSIS `.exe`（均未在 GitHub 上跑过）。

已完成：whisper.cpp CLI 适配（检测、音轨提取、可关闭的人声加强、可选 HTDemucs AI 人声分离、进度、取消、JSON 解析）、识别结果落库、原文校对与双语编辑（`chinese` / `status` 回写）、时间轴改开始/结束毫秒（先校验再写）、本地 llama.cpp + Qwen3-4B 整项目翻译（分批 JSON、失败不写入、可取消）、逐条确认校对、日中双语 SRT / ASS / TXT 导出（日语 / 中文 / 双语、UTF-8 BOM、LF / CRLF、文件名前缀、覆盖确认、可选导出报告）、单项目与多项目批量导出、项目重命名 / 删除与回收站恢复（软删除，字幕与译文保留）、从 SRT / ASS 导入字幕（替换现有字幕并置为待校对）、识别模型在设置里可选、四个页面（工作台 / 结果 / 模型 / 设置）、FFmpeg / llama.cpp 一键安装、模型下载器。

macOS 端 GPU 已实测（2026-12-02）：Whisper turbo 默认走 Metal（`-ng` 对比 encode 快 10.7 倍），Qwen3-4B 的 37/37 层卸载到 MTL0（prompt 489 vs 82.5 tok/s、生成 47.3 vs 26.0 tok/s），单批 8 条翻译 8/8 解析成功。

未完成 / 阻塞：人声加强 / AI 分离尚未用真实视频做开关对比；界面未做人工点击验收；打包版 `.app` 只验证了构建与依赖静态链接，未启动走查、未签名公证；应用数据库里还没有模型安装记录（命令行放进去的权重需在模型页重新下载一次才会被记录）；large-v3 权重的 SHA-256 已本地实测并启用下载，但尚未用真实素材跑识别。Windows / Linux 本轮不验证。

## 3. 不可违反的规则

### 3.1 数据诚实

- 禁止 Mock 数据、模拟引擎、伪造进度或校验结果。
- 缺少 whisper-cli / FFmpeg / 模型时，必须返回真实原因和可执行下一步，不显示为「就绪」。
- 模型的 `sha256` 只能在本地下载并实测后填写；为 `null` 时下载必须禁用。
- 识别失败不写入字幕；取消不算失败（项目回到 `idle`），失败记为 `failed`。
- 中文翻译只来自本机模型或人工编辑，不调用远程翻译、不伪造译文；某一批返回的条数不符时整次翻译不写入，空翻译不会被静默补齐。
- 字幕时间轴只来自 whisper.cpp 的 `offsets`（毫秒），不推测、不补齐。

### 3.2 架构边界

- UI 不直接调用系统能力；统一经 `src/services/`。
- 领域类型集中在 `src/domain/types.ts`，与 Rust 结构体保持一致（`serde(rename_all = "camelCase")`）。
- 页面只做编排与渲染；业务规则在 `domain/`、`services/`、`store/`。
- 新增外部依赖、权限、schema 变更必须记入 `DECISIONS.md`。

### 3.3 类型与错误

- TypeScript `strict`；禁止 `any` 或大量 `as`。
- 不允许空 `catch`、静默吞错或伪造成功。
- 用户可见错误说明原因与下一步。

### 3.4 开发流程

- 每个可验收子任务完成后立即更新文档。
- 每次结束必须更新 `TASKS.md`（当前状态、阻塞、下一次第一件事）。
- 修改架构或产品边界前先在 `DECISIONS.md` 记录。
- 不得留下无说明的 TODO / FIXME。
- 未验证不得宣称完成。

## 4. 常用命令

```bash
npm run dev          # Vite（无桌面能力）
npm run build        # tsc -b && vite build
npm test             # Vitest + jsdom
npm run tauri:dev
npm run tauri:build

cd src-tauri
cargo test --lib
cargo build --lib
```

最低验证：`npx tsc -b`、`npm run build`、`cargo test --lib`、`cargo build --lib`，结果写入 `TEST_REPORT.md`。前端覆盖率用 `npm run test:coverage`（只统计被测试导入的模块）。

## 5. 目录约定

- 页面：`src/features/<area>/<Name>Page.tsx`
- 共享 UI：`src/components/ui/`
- 领域规则：`src/domain/`（SRT、标签、设置默认值）
- 状态：`src/store/`（app / project / model / runtime）
- 模型目录：`src/data/modelCatalog.ts`
- 系统桥接：`src/services/`；Rust 命令在 `src-tauri/src/`
- 识别链路：`src-tauri/src/asr.rs`；音频由 `find_binary` 找到的 FFmpeg 提取，默认先做人声加强

## 6. 识别链路事实

- 引擎：系统 `whisper-cli`（应用 runtime 目录 → `/opt/homebrew/bin` → `/usr/local/bin` → PATH）。
- 参数：`-m <ggml> -f <16k mono wav> -l ja -oj -of <base> -pp -t <threads>`；进度读取 stderr 的 `progress = N%`。不传 `-ng`，whisper-cli 默认启用 GPU 后端（macOS 为 Metal）。
- 人声加强：设置项 `vocalEnhancement`，默认开启。FFmpeg 先按声道数处理：≥2 声道用 `dialoguenhance=original=0.2:enhance=1:voice=2` 提取对白，单声道跳过；两路都接 `highpass=f=90,lowpass=f=8000,afftdn=nr=18:nf=-30:tn=1,speechnorm=e=6.25:r=0.0001:l=1`。这只是信号处理，不是 ML 源分离，与对白重叠的音乐可能仍有残留。
- AI 人声分离：设置项 `mlSeparation`，默认关闭。开启后 FFmpeg 提取 44.1 kHz 立体声，`stem-splitter-core` 1.2.0（HTDemucs ONNX；macOS 编入 CoreML 特性，自动探测后回退 CPU）只保留 vocals，再转 16 kHz 单声道并接降噪链。模型 `htdemucs.ort`（209,884,896 B，SHA-256 `09dc1655…bec729`）属于 `separation` 类别；应用下载后硬链接到 `~/Library/Caches/dev.StemSplitter.stem-splitter-core/models/HTDemucs-ORT-09dc1655.ort`（跨卷则复制）。分离阶段不能中途取消；每次运行会拉取一份小 manifest，离线时即使模型已缓存也会失败。
- 输出：`<base>.json` 的 `transcription[].offsets.from/to`（毫秒）+ `text`。
- 识别模型：`ggerganov/whisper.cpp` 的 `ggml-large-v3-turbo-q5_0.bin`（574,041,195 B，SHA-256 `39422170…fa7e2`，默认）与 `ggml-large-v3-q5_0.bin`（1,081,140,203 B，SHA-256 `d75795ec…98ad1`）。
- 翻译：本机 `llama-server`（`ggml-org/llama.cpp` b12843）+ `Qwen/Qwen3-4B-GGUF` 的 `Qwen3-4B-Q4_K_M.gguf`（2,497,280,256 B，SHA-256 `7485fe6f…4fdf5`）；启动参数 `-ngl 99` 把全部层放到 GPU（macOS 为 Metal，CPU-only 构建会忽略该参数）；每批 8 条，要求返回等长 JSON 数组。
- 数据库：`app_data_dir()/koesub.sqlite3`。早期 schema 的 `review_count`、`audio_tracks_json`、`chinese`、`status` 等列保留但不使用（保证迁移兼容）。
