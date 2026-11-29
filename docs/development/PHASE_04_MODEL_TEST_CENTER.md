# PHASE 04 — Model Test Center Backend

- 状态：`IN_PROGRESS`（兼容性体检 + 测试记录已完成；运行时已可一键安装；真实推理未接入）
- 依赖：Phase 2、Phase 3

## 已完成（2026-11-28，第一半）

- `run_compatibility_test`：安装记录、磁盘文件与大小、GGUF 头部（magic / 版本 / 张量数 / 架构）、头部 `general.file_type` 与目录量化、内存预算、后端是否在变体发布列表。结果写入 `test_runs`，`dataSource: "inspection"`（ADR-022）。
- `list_test_runs` / `clear_test_runs`：历史落库，启动时读取，清空删除行。
- `src-tauri/src/gguf.rs`：自写只读 GGUF 头部解析，无新依赖。
- 推理运行时缺失作为一条失败检查返回（`Missing runtime dependency`）：体检状态当前总是 `failed`，`metrics` 全为 `null`。
- 迁移 v2：`test_runs.data_source` 扩为 `mock | engine | inspection`。

## 运行时安装（2026-11-29）

- 运行时选型不再阻塞：ADR-024 定下「不随包分发、应用内一键安装」，`runtimes.rs` 钉住 llama.cpp `b12843` 四个平台的归档与 SHA-256，`install_runtime` 下载、校验、解压并记录到 `runtime_components`（迁移 v3）。
- 真实网络下已验证：下载 16.2 MiB、摘要一致、`llama-server --version` 可执行。
- 实验室的 `engine` 检查仍报 `Missing runtime dependency`：缺的是**适配器**（加载 GGUF、生成译文的代码），不是二进制。下一步在 `engine` 检查里区分「运行时未安装 / 已安装但适配器未接入」需要真实推理路径一起做。

## 待完成

- 推理适配器：用已安装的 `llama-server` 加载 GGUF 并生成结果，然后才是真实加载与推理指标。
- `RuntimeMismatch` / `ModelFileMissing` / `DependencyMissing` / `InsufficientMemory` / `Cancelled` 的错误码化（当前以检查项与文案表达）。
- 取消必须终止真实进程/线程（当前无长任务可取消）。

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
