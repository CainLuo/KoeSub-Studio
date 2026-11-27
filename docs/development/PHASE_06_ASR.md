# PHASE 06 — ASR

- 状态：`NOT_STARTED`
- 依赖：Phase 3、Phase 4、Phase 5

## 目标

接入真实日语 ASR，支持多模型并行识别并保留原始候选。

## 范围

- Adapter 统一接口：`load` / `transcribe(chunk)` / `unload` / `capabilities`。
- Kotoba Whisper v2.2 与 Qwen3-ASR 分别实现，不污染业务层。
- 内存策略：串行加载、按需卸载、失败重试。
- 输出：文本、时间范围、置信度（若模型提供，否则 `null`）。
- 多模型结果不按序号强行对齐，保存原始片段供校对。

## 交付物

- ASR Adapter、模型生命周期管理、任务队列。
- 项目流水线阶段 `asr` 的真实进度与错误。
- 固定音频回归：CER、漏句率、耗时。

## 退出标准

- 样片项目端到端生成可校对字幕。
- 取消/暂停不损坏已有结果。
