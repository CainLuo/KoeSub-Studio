# CHANGELOG

所有重要变更记录在此。格式参考 Keep a Changelog，版本遵循语义化版本。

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
