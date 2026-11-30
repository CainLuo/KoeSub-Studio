# ERROR HANDLING

## 1. 原则

1. 不吞错：禁止空 `catch`、禁止忽略 `Result`。
2. 不伪造：失败必须呈现为失败，不能回退成「看起来成功」。
3. 可定位：错误信息包含上下文（模型、变体、运行时、阶段）。
4. 可行动：用户可见错误说明下一步（下载模型、切换运行时、降低量化）。
5. 不泄露：日志与导出不得包含 API Key、完整本地路径（如可避免）。

## 2. 前端错误分层

| 层 | 处理方式 |
| --- | --- |
| 表单校验 | 即时内联提示 + 禁用提交，不弹 Toast |
| 可恢复操作（拆分越界、合并越界） | Toast warning，操作不执行 |
| 异步测试失败 | `TestRun.status = "failed"` + `errorSummary`，写入历史 |
| 取消 | `LabCancelledError`，不写历史，不改状态为 failed |
| 未知异常 | Toast error，包含 `String(error)`；控制台保留堆栈 |
| 渲染异常 | `components/system/ErrorBoundary.tsx` 捕获并显示错误与「重新加载」，堆栈仅写入控制台 |

## 3. 实验室错误码（当前）

| errorSummary 前缀 | 触发条件 | 用户建议 |
| --- | --- | --- |
| `Runtime mismatch:` | 运行时不在变体 `runtimes` 中（Phase 4 起） | 切换到支持列表中的运行时 |
| `Missing model file:` | 变体未安装（Phase 3 下载器可用后） | 在模型中心下载并校验 |
| `Missing runtime dependency:` | 家族没有适配器（ASR / 对齐 / VAD / Whisper），或 llama.cpp 未安装、`llama-server` 丢失 | 设置 → 基础运行环境安装 llama.cpp；Qwen3-4B 可在实验室推理，其余模型仍需适配器 |

这些字符串由 `labService` 与 `run_inference_test` 生成，UI 直接展示，不做二次解释性改写。没有适配器的家族抛 `EngineUnavailableError`，不产生 `TestRun`；兼容性体检由后端写入记录（`dataSource: "inspection"`），只有逐项检查的真实结果；推理记录（`dataSource: "engine"`）只在 `llama-server` 真的生成完文本时写入，指标全部来自实测。

## 4. 字幕与时间轴

- `parseTimecode` 无法解析或 `end <= start`：回退到 store 原值，不写入。
- 拆分位置距边缘 < 200 ms：拒绝并提示。
- 合并最后一条：拒绝并提示。
- 空日语 / 重叠 / 超长：质量检查标记，不阻止编辑，但在导出弹窗警告。

## 5. 模型与本地运行时

- 模型文件缺失：`Missing model file`，提示前往模型中心下载，禁止回退到远程服务。
- SHA-256 校验失败：删除临时文件并报「文件校验失败」，保留可重试入口。
- llama.cpp / whisper.cpp 运行时缺失：`Missing runtime dependency`，说明需要重新安装或修复运行环境。
- 下载网络错误、超时、磁盘空间不足必须分别给出原因与下一步。

## 6. Rust 错误约定（Phase 2 起）

```rust
#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("model file missing: {path}")]
    ModelFileMissing { path: String },
    #[error("unsupported runtime: {runtime}")]
    UnsupportedRuntime { runtime: String },
    #[error("insufficient memory: required {required_mb} MB, available {available_mb} MB")]
    InsufficientMemory { required_mb: u64, available_mb: u64 },
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
}
```

- Tauri command 返回 `Result<T, AppError>`，序列化为 `{ code, message, context }`。
- 禁止把 `anyhow` 的字符串直接丢给 UI 而不带 code。
- 日志使用 `tracing` 分级；`error!` 必须包含失败阶段。

## 7. 用户可见文案规范

- 标题：一句话说明发生了什么。
- 描述：一句话说明原因与下一步。
- 不出现堆栈、内部路径、英文异常原文（除非是错误码）。
- 示例：
  - 标题「模型文件缺失」
  - 描述「该量化版本尚未下载。请先在模型中心完成下载与校验，再运行测试。」

## 8. 待补强项

- 统一 Toast 与内联错误的 `AppError` 映射表。
- 为关键流程增加单元测试，覆盖取消、边界时间码、空字幕导出。
