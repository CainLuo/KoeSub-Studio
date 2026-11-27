# PHASE 04 — Model Test Center Backend

- 状态：`NOT_STARTED`
- 依赖：Phase 2、Phase 3

## 目标

用真实引擎运行兼容性与推理测试，保持 Phase 1 的失败语义与指标结构。

## 范围

- 运行时探测：llama.cpp / ONNX Runtime / Metal / MLX 可用性。
- 真实加载、预热、推理（固定测试音频）。
- 指标：加载、首 token、总耗时、RTF、峰值内存、设备。
- 参考文本时计算 CER / WER；无参考时为 `null`。
- `TestRun.dataSource = "engine"`；结果写入 SQLite。
- 取消必须真正终止进程/线程，不能只停 UI。

## 交付物

- `run_model_test` 命令与事件流。
- 错误码：`RuntimeMismatch`、`ModelFileMissing`、`DependencyMissing`、`InsufficientMemory`、`Cancelled`。
- 回归音频集与期望指标范围。

## 退出标准

- 至少两个 ASR 模型在 macOS ARM64 完成真实测试。
- 失败场景与 Phase 1 文案一致且可复现。
