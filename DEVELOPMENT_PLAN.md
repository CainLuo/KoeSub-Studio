# DEVELOPMENT PLAN

状态图例：`NOT_STARTED` · `IN_PROGRESS` · `BLOCKED` · `COMPLETED` · `NEEDS_REVIEW`

| Phase | 内容 | 状态 | 说明 |
| --- | --- | --- | --- |
| 1 | 完整 UI + 交互 + Mock 数据/引擎 | `NEEDS_REVIEW` | 功能与构建已完成，等待用户实际启动验收 |
| 2 | 真实设备检测 + SQLite 持久化 + 原生文件选择 | `NOT_STARTED` | 先做设备检测，替换 `mockHardware` |
| 3 | 模型管理器后端（下载、SHA256、断点续传、卸载） | `NOT_STARTED` | 复用现有 Model Center UI |
| 4 | 模型测试中心后端（真实兼容性/推理测试） | `NOT_STARTED` | 保留现有失败语义 |
| 5 | 音频流水线（FFmpeg/FFprobe、音轨选择、VAD） | `NOT_STARTED` | ffmpeg 尚未安装 |
| 6 | 多 ASR 识别（Kotoba Whisper / Qwen3-ASR） | `NOT_STARTED` | |
| 7 | Forced Alignment（Qwen3-ForcedAligner） | `NOT_STARTED` | |
| 8 | 原文校对流水线（双模型差异、批量确认） | `NOT_STARTED` | UI 已完成 |
| 9 | 本地 LLM 上下文中文翻译（llama.cpp + Qwen3-4B） | `NOT_STARTED` | 全本地，不接远程 API |
| 10 | 字幕编辑器后端（真实播放器、波形、撤销持久化） | `NOT_STARTED` | UI 已完成 |
| 11 | SRT 导出（原生对话框、编码选项、批量） | `NOT_STARTED` | 当前为浏览器下载 |
| 12 | 三平台构建、性能优化与发布 | `NOT_STARTED` | |

---

## Phase 1 验收清单

- [x] 七个页面全部可访问，路由与侧边栏一致
- [x] 设计系统（暗/浅色、密度、减少动画）可切换
- [x] 弹窗、表格、筛选、搜索、进度、Toast、空/加载/错误状态可用
- [x] 模型中心支持分类、安装、下载暂停/续传、删除确认
- [x] 模型实验室支持兼容性/推理测试、取消、日志、对比、历史、导出
- [x] 原文校对支持双模型差异、编辑、确认/忽略/无法辨认、批量确认
- [x] 字幕编辑器支持日中编辑、拆分/合并/插入/删除、撤销/重做、导出 SRT
- [x] 设置项持久化到 localStorage
- [x] Mock 数据全部有可见标注，失败语义真实
- [x] `tsc -b` 与 `vite build` 通过
- [x] Tauri 桌面壳可编译并启动
- [ ] **用户人工验收（当前等待项）**

## 阶段推进规则

1. 只有 Phase 1 人工验收通过后，才将状态改为 `COMPLETED` 并进入 Phase 2。
2. 每个 Phase 完成必须更新 `TEST_REPORT.md`、`CHANGELOG.md`、`TASKS.md` 与本阶段文档。
3. 不允许用 Mock 或静态展示冒充后续阶段的真实实现。
