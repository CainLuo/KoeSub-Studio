# PROJECT_SPEC（根目录索引）

> **权威规格：**[`docs/PROJECT_SPEC.md`](docs/PROJECT_SPEC.md)（1766 行）与 [`docs/WORK_SPEC.md`](docs/WORK_SPEC.md)。
> 本文件只做根目录入口与不可变约束摘要，避免复制正文造成两份规格漂移。

## 1. 产品定位

跨平台桌面 AI 日语双语字幕工作站。核心链路：

```text
视频/音频导入
  → FFmpeg 音频提取
  → VAD 语音切分
  → 多 ASR 并行识别
  → 原文校对（人工确认最终日语）
  → Forced Alignment（字符级时间戳）
  → LLM 上下文中文翻译
  → 日中双语字幕编辑
  → SRT 导出
```

所有处理只在本机完成。不提供远程 LLM、API Key 或任何音频/字幕上传通道。

## 2. 平台与阶段

- 正式目标：macOS 15+ ARM64、Windows x64、Windows ARM64。
- 开发阶段划分与验收标准见 `DEVELOPMENT_PLAN.md`。
- 当前阶段：**Phase 1 UI Preview（COMPLETED / 等待人工验收）**。

## 3. 不可违反的产品约束

1. 模型权重独立于应用安装包，按需下载，不提交仓库。
2. 模型兼容性是实测结果，不是宣传；未验证状态为 `not_tested`。
3. Mock 数据必须显式标注，不得冒充真实推理。
4. 用户在原文校对阶段确认的日语文本是唯一翻译来源，LLM 不得覆盖。
5. 修改字幕文字后，只需重新对齐受影响片段，不重跑整段 ASR。
6. 删除模型只删除权重，不删除共享推理运行时。
7. 不读取 API Key；模型下载地址与 SHA-256 必须可核对。
8. 长任务必须可暂停/取消，UI 线程不得被阻塞。

## 4. 关键领域对象

`src/domain/types.ts` 是唯一事实来源，包含：`ModelRecord`、`ModelVariant`、`CompatibilityStatus`、`Project`、`BackgroundJob`、`SubtitleCue`、`AsrCandidate`、`TestRun`、`TestMetrics`、`HardwareProfile`、`AppSettings`。

## 5. 冲突处理

若根目录文档、阶段文档与 `docs/PROJECT_SPEC.md` 冲突，以 `docs/PROJECT_SPEC.md` 为准，并在 `DECISIONS.md` 记录实际取舍。

## 6. 与完整规格的关系（ADR-015）

`docs/PROJECT_SPEC.md` 是唯一的完整产品与技术规格；本文件是它的根目录索引，不复制正文，也不单独维护约束条文。
规格第 24.5 章已同步为「完整规格位于 `docs/PROJECT_SPEC.md`」，因此两份文件之间不存在需要追踪的差异。

## 7. 当前数据诚实状态

- 应用默认从真实空状态启动：没有项目、字幕、任务、测试记录或已安装模型。
- 示例数据只存在于 `src/fixtures/`，需要 `VITE_DEMO_FIXTURES=true` 才加载。
- 模型目录全部为 `not_tested`，`installed` 一律为 `false`；来源未核对的变体 `sha256` 为 `null`，下载禁用。
- 设备检测、模型下载器、FFmpeg/FFprobe、ASR、对齐与本地翻译均未实现，界面显示 `NOT_IMPLEMENTED`。
