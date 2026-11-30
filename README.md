# KoeSub Studio

本地优先的 AI 日语双语字幕工作站。把「视频导入 → 日语识别 → 原文校对 → 强制对齐 → 中文翻译 → 双语字幕编辑 → SRT 导出」放进一个桌面应用，默认不上传音频、视频或字幕。

> **当前状态：Phase 1（UI Preview，`NEEDS_REVIEW`）。**
> 页面、导航、状态管理与交互可用，但没有任何推理引擎、模型下载器或设备检测。
> 未实现的能力在界面上显示 `NOT_IMPLEMENTED`；应用默认不加载示例数据，也没有可用的模型安装状态。
> 真实设备检测、模型下载、ASR、对齐、翻译将在后续 Phase 接入 Rust 后端。

---

## 1. 现阶段能做什么

| 页面 | 可用能力 | 数据状态 |
| --- | --- | --- |
| 工作台 Dashboard | 统计卡片、任务队列、设备卡、最近项目、模型状态、处理记录 | 真实空状态；设备由 `get_hardware_profile` 实测（浏览器预览显示「无法检测」） |
| 项目 Projects | 搜索、状态筛选、排序、网格/列表切换、新建项目 | 项目仅存内存；音轨检测 `NOT_IMPLEMENTED` |
| 模型中心 Model Center | 分类筛选、搜索、详情弹窗、兼容性状态 | 公开来源元数据；全部 `not_tested`；安装状态未知；下载 `NOT_IMPLEMENTED` |
| 模型实验室 Model Test Lab | 配置、运行、日志、取消、历史、JSON 导出 | Qwen3-4B 经本机 llama.cpp 真实生成译文并记录实测耗时与内存（`engine`）；其余模型仍返回 `Missing runtime dependency` |
| 原文校对 Review Center | 双模型差异高亮、日语编辑、确认/忽略/无法辨认、批量确认、疑点筛选、快捷键 | 无字幕数据（空状态） |
| 字幕编辑器 Subtitle Editor | 日中双语编辑、时间码修改、拆分/合并/插入/删除、撤销/重做、质量检查、SRT 导出 | 编辑与 SRT 构建为真实纯函数；无字幕数据 |
| 设置 Settings | 主题/密度/减少动画、存储路径、推理与内存、本地翻译模型、隐私与输出、恢复默认 | 设置持久化到 SQLite（桌面）/ `localStorage`（浏览器预览），ADR-020；硬件实测值（桌面端）与「重新检测硬件」 |

快捷键：`⌘K` 命令面板、`Space` 播放/暂停、`J/K` 切换字幕、`⌘↵` 确认并跳到下一条、`⌘Z` / `⇧⌘Z` 撤销/重做、`⌘S` 保存、`⌘E` 导出。

---

## 2. 运行环境

- macOS 15+（Apple Silicon 为正式目标）；Windows x64 / ARM64 为规划目标
- Node.js 20+（开发时使用 v24）
- Rust stable（构建 Tauri 桌面外壳时需要）

## 3. 开发与构建

```bash
npm install

# 浏览器内 UI 开发（http://localhost:1420）
npm run dev

# 类型检查 + 生产构建
npm run build

# 前端单元测试（Vitest + jsdom）
npm test

# 桌面应用开发（编译 Rust 外壳并启动窗口）
npm run tauri:dev

# 桌面应用打包（.app / .dmg）
npm run tauri:build
```

`vite build` 只构建前端资源；`tauri build` 会先执行 `npm run build`，再把 `dist/` 打入桌面应用。

---

## 4. 重要约定

1. **不得用 Mock 冒充功能。** 未实现的页面显示空状态与 `NOT_IMPLEMENTED`；示例数据只存在于 `src/fixtures/`，需要 `VITE_DEMO_FIXTURES=true` 才加载，且必须可见标注。
2. **不虚构兼容性。** 兼容性状态来自 `CompatibilityStatus` 枚举，未验证一律为 `not_tested`；来源未核对的变体 `sha256` 为 `null`，下载保持禁用。
3. **不假装成功。** 未安装模型返回 `Missing model file`；运行时与变体不匹配返回 `Runtime mismatch`；引擎未接入返回 `Missing runtime dependency`，且不产生任何指标或测试记录。真实推理只有在引擎确实跑完时才写入 `engine` 记录，指标全部来自实测。
4. **文档驱动。** 每批次开发必须更新 `TASKS.md`、`CHANGELOG.md` 与对应阶段文档。

详细规格见 [`docs/PROJECT_SPEC.md`](docs/PROJECT_SPEC.md) 与 [`docs/WORK_SPEC.md`](docs/WORK_SPEC.md)。

---

## 5. 目录速览

```text
src/
├── app/            导航定义
├── components/     UI 原子组件、领域徽章、布局
├── data/           模型目录（当前全部未实测）
├── fixtures/       示例数据，默认不加载（VITE_DEMO_FIXTURES）
├── domain/         领域类型、标签、字幕质量检查、SRT 生成
├── features/       按页面或能力划分的功能模块
├── lib/            格式化、类名、下载等无状态工具
├── services/       实验室引擎占位、硬件/项目/模型/文件选择命令桥
└── store/          zustand 状态（app / project / model）
src-tauri/          Tauri 2 外壳与 Rust 命令
docs/               产品规格、架构与阶段记录
```

架构说明见 [`ARCHITECTURE.md`](ARCHITECTURE.md)，模块职责见 [`docs/architecture/MODULES.md`](docs/architecture/MODULES.md)。

---

## 6. 已知限制（Phase 1）

- 项目与字幕保存在 SQLite（`app_data_dir()/koesub.sqlite3`，WAL），重启后保留；模型安装记录写入 `model_files` 表，测试记录仍只在内存。
- 模型可由应用下载：HTTP Range 续传、SHA-256 校验、原子落盘（`download_model`，ADR-019）。兼容性仍全部 `not_tested`，来源未核对（`sha256: null`）的变体保持禁用。
- 模型实验室的推理仍未实现，运行返回 `Missing runtime dependency`；新建项目与模型目录使用系统文件/目录选择器（只保存路径引用）。
- 不提供远程 LLM / API Key；翻译模型固定为本地 GGUF，但 llama.cpp 运行时尚未接入（ADR-014）。
- 未接入真实 FFmpeg / FFprobe、ASR、VAD、Forced Alignment、本地翻译推理。
- 视频画面与波形为确定性占位图；播放器是虚拟播放头，不发声。
- SRT 通过浏览器下载导出，尚未使用原生「另存为」对话框与 SAF 路径写入。
- 尚无自动化测试套件；当前以 TypeScript 严格检查、生产构建和浏览器交互走查作为验收手段。

后续计划见 [`DEVELOPMENT_PLAN.md`](DEVELOPMENT_PLAN.md) 与 [`TASKS.md`](TASKS.md)。
