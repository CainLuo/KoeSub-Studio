# MODEL COMPATIBILITY

## 1. 原则

1. 兼容性是**实测结果**，不是宣传语。
2. 未在当前设备验证过的组合一律为 `not_tested`。
3. 引擎未接入为 `coming_soon`，测试必须失败而不是假通过。
4. 内存不足为 `insufficient_memory`，不得通过降低量化悄悄「修复」。
5. 兼容性状态与运行时、量化、设备绑定，不能只按模型名称判断。
6. 下载与引擎接入是两件事，但两者都必须真实：下载器实现前不得显示进度或「已安装」，引擎实现前不得产出任何指标。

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

## 3. 当前模型目录（全部未实测）

当前 `src/data/modelCatalog.ts` 中**没有任何实测结论**：每个变体都是 `compatibility: "not_tested"`，`installed: false`，`engineState: "coming_soon"`。

| 模型 | 类别 | 架构 | 运行时 | 引擎状态 | 兼容性 |
| --- | --- | --- | --- | --- | --- |
| Kotoba Whisper v2.2 | ASR | Whisper large-v3 日语微调 | CPU / Metal / Vulkan | coming_soon | `not_tested` |
| Qwen3-ASR-1.7B | ASR | Qwen3-Audio | CPU / Metal / Vulkan / DirectML | coming_soon | `not_tested` |
| Qwen3-ASR-0.6B | ASR | Qwen3-Audio | CPU / Metal / Vulkan | coming_soon | `not_tested` |
| Qwen3-ForcedAligner-0.6B | Aligner | Qwen3 Forced Alignment | CPU / Metal | coming_soon | `not_tested` |
| Silero VAD | VAD | Silero VAD v5 | ONNX Runtime / CPU | coming_soon | `not_tested` |
| Qwen3-4B | LLM（本地） | Dense 4B GGUF | llama.cpp / CPU | coming_soon | `not_tested` |

来源可信度：

- **已核对**：只有 `Qwen3-4B-Q4_K_M.gguf`（2,497,280,256 字节，完整 LFS SHA-256 `7485fe6f…534fdf5`）。
- **未核对**：其余变体的文件清单、大小、下载路径与 SHA-256 均未验证，`sha256` 记为 `null`，UI 显示「来源待验证 · 下载已禁用」。
- Kotoba Whisper 的 ggml 转换产物、Qwen3-ASR 的 int8/int4 量化文件、Silero VAD 的仓库路径都可能不存在或已移动。

**不得**把上表的运行时支持列表当成「当前设备可用」；那是模型设计支持的运行时，不是检测结果。

## 4. 实验室失败矩阵（当前实现）

| 条件 | 结果 | 说明 |
| --- | --- | --- |
| 任何测试请求 | 失败 | `Missing runtime dependency: … engine adapter 尚未实现（Phase 4 接入）` |
| 变体未安装 | 失败（同上） | 日志说明模型文件未安装，并提示可在模型中心下载 |
| 用户取消 | 取消 | 不生成 `TestRun`，不写历史 |
| 成功路径 | 不存在 | 没有任何引擎可产出指标；不保存空测试记录 |

`src/services/labService.ts` 不会生成 `TestRun`：它只记录已知事实后抛出 `EngineUnavailableError`。这样历史记录里不会出现没有任何测量的条目。

Phase 4 接入真实引擎后，以下后缀才会重新生效：

| errorSummary 前缀 | 触发条件 |
| --- | --- |
| `Runtime mismatch:` | 运行时不在变体 `runtimes` 中 |
| `Missing model file:` | 变体未安装 |
| `Missing runtime dependency:` | `engineState === "coming_soon"` 或运行时缺失 |

## 5. 平台可用性

`src/features/lab/labConfig.ts` 的 `platformRuntimeAvailability` 目前只把 CPU 标为可用：

- 所有平台：`cpu` 可用。
- `metal` / `mlx` / `coreml` / `onnxruntime`：没有可用的推理运行时，界面显示「推理运行时未接入」。
- `vulkan` / `cuda` / `directml`：同上，仅保留平台说明。

设备档案（`get_hardware_profile`，ADR-016）会实测操作系统、CPU、内存与 GPU，并在 macOS 上报告平台是否提供 Metal。这属于**平台能力**，不等于推理后端可用：模型中心顶部「可用运行时」仍只显示 CPU，直到 Phase 4 有真实引擎并由实测结果驱动这张表。

不存在「远程 API」后端：本项目不使用远程 LLM 或 API Key（ADR-014）。

## 6. 真实测试接入要求（Phase 4）

1. 测试前校验文件存在性与 SHA-256；`sha256` 为 `null` 的变体禁止进入测试。
2. 记录加载时间、首 token、总耗时、RTF、峰值内存、设备标签。
3. 有参考文本时计算 CER / WER；无参考文本时保持 `null`。
4. 失败必须返回结构化错误码与用户可执行的建议。
5. 测试记录写入 SQLite，字段与 `TestRun` 一致。
6. 所有结果 `dataSource: "engine"`，UI 不显示任何「模拟」标记。
