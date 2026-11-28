# PHASE 03 — Model Manager Backend

- 状态：`IN_PROGRESS`（下载/校验/续传/卸载已完成；真实网络拉取未验证）
- 依赖：Phase 2

## 目标

把模型中心的下载占位（`NOT_IMPLEMENTED`）替换为真实下载、校验与本地文件管理。

## 范围

| 项 | 状态 | 实现 |
| --- | --- | --- |
| HTTP Range 断点续传 | **已完成** | `src-tauri/src/downloads.rs`：206 追加、200 从头重写、416 直接校验 |
| SHA256 校验，失败干净退出 | **已完成** | 不匹配删除 `.part`，返回期望与实际摘要；`sha256: null` 的变体在命令层禁用 |
| 原子写入（临时文件 → 校验 → 移动） | **已完成** | 同目录 `.part` → `rename` |
| 删除只移除权重文件 | **已完成** | `remove_model_files` 只删 `model_files` 记录的文件，运行时不在模型目录内 |
| 进度通过 Tauri event 推送 | **已完成** | `model-download-progress`，每 256 KiB 一次，UI 复用真实字节数 |
| 取消 = 暂停，可续传 | **已完成** | 取消返回 `kind: "cancelled"`，`.part` 保留、进度按磁盘长度上报；界面显示「已暂停 · 可继续」，只有真错误才显示失败 |
| 多文件变体拒绝 | **已完成** | `files.len() > 1` 在命令层直接拒绝，不下载任何文件，也不会写安装记录 |
| 下载队列、限速、分片并发 | **未实现** | 单流下载；排队与限速留到有多模型并发需求时 |

## 命令

| 命令 | 作用 |
| --- | --- |
| `download_model` | 开始或续传；参数含 `modelId` / `variantId` / `category` / `directory` / `files` / `url` / `sizeBytes` / `sha256`。失败时拒绝 `DownloadFailure { kind, message }` |
| `cancel_download` | 置取消标志，保留 `.part`（即暂停）；返回是否确实命中一个进行中的下载 |
| `list_model_files` | 读取 `model_files`（安装状态的唯一来源） |
| `remove_model_files` | 删除该变体的文件与记录 |

## 防护

- 文件名不得含 `/`、`\`、`..`；目录必须是绝对路径（`~` 会展开到用户主目录）。
- 磁盘预检：可用空间 < 模型大小 + 512 MB 时拒绝，不写半个文件。
- 同一变体重复点击不会开两条下载（`DownloadRegistry`）。
- 只安装单文件变体：`files` 为空或多于一个时在传输前拒绝，避免「只下第一个文件就标成已安装」。
- 取消与失败用 `kind` 区分：`cancelled` 是暂停（`.part` 与进度保留），其余（网络、磁盘、校验、请求被拒绝）统一为 `failed`，错误文案说明具体原因。
- 网络失败的信息包含地址与「检查网络/代理/防火墙」的下一步。

## 退出标准

- 真实下载一个模型并在实验室完成兼容性测试。**未达成**：本机到 `huggingface.co` 超时（`curl` 亦超时），实验室推理属 Phase 4。
- 断网/恢复后进度正确，无残留临时文件。**部分达成**：续传、忽略 Range、取消、校验失败由本地 HTTP 服务端测试覆盖；真实断网未测。

## 测试

- `cargo test --lib`：25 passed，其中 `downloads` 5 项（完整下载、续传、服务器忽略 Range、校验失败清理、取消保留 `.part`）、`db::model_files` 2 项与 `model_commands` 3 项（文件名路径注入、多文件变体拒绝、大小格式化）。
- `cargo test --lib --ignored network`：真实 Hugging Face 拉取几 MB 后取消并续传，需可访问的外部网络。
