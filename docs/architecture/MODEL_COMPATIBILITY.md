# MODEL COMPATIBILITY

## 1. 原则

1. 兼容性是**实测结果**，不是宣传语。
2. 未在当前设备验证过的组合一律为 `not_tested`。
3. 引擎未接入为 `coming_soon`，测试必须失败而不是假通过。
4. 内存不足为 `insufficient_memory`，不得通过降低量化悄悄「修复」。
5. 兼容性状态与运行时、量化、设备绑定，不能只按模型名称判断。
6. 下载与引擎接入是两件事：`coming_soon` 模型仍可下载权重并校验文件，但测试必须失败，UI 单独显示「引擎未接入」。

## 2. 状态枚举

| 状态 | 含义 | UI 呈现 |
| --- | --- | --- |
| `supported` | 已在当前设备完成测试并通过 | 绿色 Supported |
| `supported_cpu` | 仅 CPU 路径验证通过 | 绿色 CPU |
| `supported_accelerated` | 硬件加速路径验证通过 | 绿色 加速 |
| `experimental` | 可运行但质量/稳定性未达发布标准 | 琥珀 Experimental |
| `unsupported` | 已测试但不可用 | 红色 Unsupported |
| `not_tested` | 尚未在当前设备测试 | 灰色 未测试 |
| `missing_dependency` | 缺 DLL / dylib / 运行时 | 红色 |
| `insufficient_memory` | 内存预算不足 | 红色 |
| `coming_soon` | Adapter 尚未实现 | 灰色 Coming Soon |

## 3. Phase 1 模型目录（Mock 数据）

| 模型 | 类别 | 架构 | 运行时 | 引擎状态 | 兼容性（示例变体） |
| --- | --- | --- | --- | --- | --- |
| Kotoba Whisper v2.2 | ASR | Whisper large-v3 日语微调 | CPU / Metal / CoreML | mock | FP16 `supported_accelerated`，Q8/Q5 `supported` |
| Qwen3-ASR-1.7B | ASR | Qwen3-Audio | CPU / Metal | coming_soon | FP16 `experimental`，INT8/INT4 `not_tested` |
| Qwen3-ASR-0.6B | ASR | Qwen3-Audio | CPU / Metal | coming_soon | `not_tested`，默认未安装 |
| Qwen3-ForcedAligner-0.6B | Aligner | Qwen3 Forced Alignment | CPU / Metal | coming_soon | FP16 `experimental` |
| Silero VAD | VAD | Silero VAD v5 | ONNX Runtime / CPU | mock | `supported_cpu` |
| Qwen3-4B | LLM（本地） | Dense 4B | llama.cpp / Metal | coming_soon | Q4_K_M `not_tested`；权重来源与 SHA-256 已核对 |

> 以上均为演示元数据。许可证与来源字段来自公开仓库地址，但**不代表**本机真实测试结论。

## 4. 实验室失败矩阵

| 条件 | 结果 | errorSummary |
| --- | --- | --- |
| 变体未安装 | 失败 | `Missing model file: 请先在模型中心完成下载与校验` |
| 运行时不在变体支持列表 | 失败 | `Runtime mismatch: … 不在该变体的支持列表中` |
| 引擎 Adapter 未实现 | 失败 | `Missing runtime dependency: … engine adapter 尚未实现（Phase 4 接入）` |
| 用户取消 | 取消 | 不生成 `TestRun` |
| 其他 | 通过或失败 | 指标由 Mock 引擎生成并标注 |

## 5. 平台可用性

前端 `labConfig.ts` 中 `platformRuntimeAvailability` 根据当前开发平台给出：

- macOS：CPU、Metal、MLX、CoreML、ONNX Runtime、远程 API 可用；Vulkan / CUDA / DirectML 不可用。
- Windows（Phase 2 起）：CPU、Vulkan、CUDA、DirectML、ONNX Runtime、远程 API 按设备检测结果启用。

变化时必须同步模型中心提示与设置页说明。

## 6. 真实测试接入要求（Phase 4）

1. 测试前校验文件存在性与 SHA256。
2. 记录加载时间、首 token、总耗时、RTF、峰值内存、设备标签。
3. 有参考文本时计算 CER / WER；无参考文本时保持 `null`。
4. 失败必须返回结构化错误码与用户可执行的建议。
5. 测试记录写入 SQLite，字段与 `TestRun` 一致。
6. 所有结果 `dataSource: "engine"`，UI 自动去除 MOCK 徽章。
