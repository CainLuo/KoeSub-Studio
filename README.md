# KoeSub Studio

本地优先的日语字幕工作站：**导入视频 → 提取日语人声 → whisper.cpp 识别 → 本地 Qwen3-4B 翻译 → 人工校正 → 导出日中双语字幕**。音频、视频、译文与识别结果都留在本机，不上传、不需要账号。

识别之后可以在同一页面校对日语原文、运行本地自动翻译、修改中文译文，并导出日中双语字幕。翻译由本机 llama.cpp + Qwen3-4B 完成，不连接云端；强制对齐、模型实验室等仍不在范围内。

---

## 1. 能做什么

| 页面 | 能力 |
| --- | --- |
| 工作台 `/` | 导入视频、查看识别环境、启动/停止识别、重命名或删除项目（删除进回收站，可恢复）、勾选多个项目批量导出 |
| 结果 `/project/:id` | 校对日语原文、修改开始/结束时间轴、自动翻译与取消、人工修改中文、从 SRT / ASS 导入字幕、导出 SRT / ASS / TXT（日语 / 中文 / 双语、LF 或 CRLF、可附导出报告） |
| 模型 `/models` | 下载 Whisper GGML 权重（large-v3-turbo / large-v3，Q5_0）、Qwen3-4B 翻译模型与 HTDemucs 分离模型，显示 SHA-256 校验与安装状态 |
| 设置 `/settings` | 识别环境检测、选择识别模型、FFmpeg / llama.cpp 一键安装、模型目录、线程数、人声加强、AI 人声分离、下载源、导出换行与文件名前缀、外观 |

识别链路需要三样东西，缺一不可：

1. **whisper-cli**：应用不内置、不链接 whisper.cpp。macOS 可运行 `brew install whisper.cpp`；Windows / Linux 需自行构建并放进 PATH。设置页与工作台会检测真实路径。
2. **FFmpeg**：在设置页一键安装（固定版本 + SHA-256，官方源或国内镜像）。用于把视频转成 16 kHz 单声道 WAV；默认识别前做人声加强（立体声对白提取 + 带通 + FFT 降噪 + 语音归一化），可在设置里关闭。
3. **Whisper 模型**：在模型页下载 GGML 权重；下载完成后按实测 SHA-256 校验，再写入 `model_files`。

自动翻译还需要两样：

4. **llama.cpp**：在设置 → 基础运行环境一键安装，提供 `llama-server`。
5. **翻译模型**：在模型页下载 Qwen3-4B Q4_K_M（约 2.3 GB），由 llama.cpp 在本机加载。

可选的 AI 人声分离还需要：

6. **HTDemucs**：在模型页下载（约 210 MB），设置 → 识别里打开「AI 人声分离」。它用 ONNX Runtime 在本机把音轨拆成 stems，只把 vocals 交给 whisper.cpp；比标准人声加强慢，长视频会临时占用较多磁盘。

任何一项缺失时，界面显示缺什么、下一步怎么做，不会假装可用。

---

## 2. 开发与构建

```bash
npm install

npm run dev          # 浏览器 UI（无桌面能力）
npm run build        # tsc -b && vite build
npm test             # Vitest + jsdom
npm run tauri:dev    # 桌面外壳
npm run tauri:build  # 打包

cd src-tauri
cargo test --lib
cargo build --lib
```

要求 Node.js 20+、Rust stable；macOS 15+ 为当前实测平台。

---

## 3. 重要约定

1. **数据诚实**：不伪造识别结果、进度或校验值。没有模型 / 没有 whisper-cli / 没有 FFmpeg 时返回真实原因与可执行下一步；失败不写入字幕。
2. **架构边界**：UI 不直接调用系统能力；统一经过 `src/services/`。领域类型在 `src/domain/types.ts`，Rust 契约与之一致。
3. **来源可核对**：模型的 `sha256` 只有在本地实测后才填写；为 `null` 时下载保持禁用。
4. **文档驱动**：每批改动更新 `TASKS.md`、`TEST_REPORT.md`、`CHANGELOG.md`；架构变化先记 `DECISIONS.md`。

详细规则见 [`AGENTS.md`](AGENTS.md) 与 [`CLAUDE.md`](CLAUDE.md)。

---

## 4. 目录

```text
src/
├── app/            导航定义
├── components/     UI 原子组件、状态徽章、布局
├── data/           模型目录（Whisper / Qwen / HTDemucs）
├── domain/         类型、标签、SRT / ASS / TXT / 导出报告 / 时间轴校验 / 字幕导入解析
├── features/       home / project / export / models / settings / projects
├── lib/            格式化、类名等无状态工具
├── services/       ASR、模型、运行时、项目、导出、对话框桥
└── store/          zustand（app / project / model / runtime）
src-tauri/src/
├── asr.rs          whisper.cpp 识别链路与命令
├── separation.rs   HTDemucs 模型缓存与 AI 人声分离
├── llama.rs        本地 llama-server 会话（翻译）
├── translation.rs  分批翻译命令与进度事件
├── downloads.rs    Range 续传 + SHA-256 + 原子落盘
├── model_commands.rs
├── runtime_commands.rs / runtimes.rs
├── db/             SQLite（projects / cues / settings / model_files / runtimes）
└── media.rs / export_commands.rs
```

---

## 5. 已知限制

- 只在 macOS arm64 上用 brew 的 whisper.cpp 1.9.5 实测过真实识别；Windows / Linux 只有检测与提示，没有预编译安装。
- 界面语言为中文，识别语言固定为日语。
- 自动翻译由本机 llama.cpp + Qwen3-4B 完成，全部层卸载到 GPU（macOS 为 Metal）；译文可人工修改，不连接远程翻译服务。
- AI 人声分离使用 HTDemucs + ONNX Runtime，只在 macOS arm64 上验证过；macOS 构建编入 CoreML 特性，推理优先走 GPU（失败时库自己回退 CPU）。分离阶段无法中途取消，且每次运行需要联网拉取一份小 manifest，长视频会临时写出 4 个 44.1 kHz stem。
- Windows / Linux 按系统报告的显卡选 llama.cpp 后端：识别到显卡（NVIDIA / AMD / Intel）就用已 pin 的 Vulkan 包（39 MB，三家都能跑）；没有识别到显卡时用 CPU 包。CUDA 包（763 MB）尚未本地量测，目录里没有它的 pin，因此不会被安装。两条 Windows 路径都未在 Windows 实机启动过。
- 数据库早期 schema 的多余列（`issues_json`、`asr_candidates_json`、`speaker` 等）保留不删，本版本不读写。
- 删除项目是软删除：项目与字幕会留在本地数据库的回收站里（迁移 v4 的 `deleted_at`），目前没有「彻底删除」与自动清理。视频文件在任何版本里都不会被删除或移动。
- 字幕导入只接受 UTF-8 的 `.srt` / `.ass` / `.ssa`：UTF-16 与 GBK 会提示先另存为 UTF-8；ASS 的 `Text` 必须在最后一列，否则明确拒绝。导入的字幕一律标为「待校对」，因为字幕文件本身不携带审核状态。
- 尚未做人工点击走查的自动化：界面行为以 jsdom 页面测试、类型检查与构建验证，真实窗口里的点击（目录选择、覆盖确认、重命名/删除确认、选择字幕文件、回收站恢复）仍需人工。ASS / CRLF 导出的文件未在 Jellyfin / Plex / VLC 等真实播放器中打开验证。
