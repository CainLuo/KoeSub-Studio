# PHASE 03 — Model Manager Backend

- 状态：`NOT_STARTED`
- 依赖：Phase 2

## 目标

把模型中心的下载占位（`NOT_IMPLEMENTED`）替换为真实下载、校验与本地文件管理。

## 范围

- Rust 下载器：HTTP Range 断点续传、并发分片（可选）、限速。
- SHA256 校验，失败标记 `missing_dependency` / 损坏并允许重试。
- 原子写入：临时目录 → 校验 → 移动到模型目录。
- 删除只移除权重文件，保留共享运行时。
- 进度通过 Tauri event 推送，UI 复用现有下载状态机。

## 交付物

- 命令：`list_model_files`、`start_download`、`pause_download`、`resume_download`、`cancel_download`、`remove_model_files`。
- 下载队列与磁盘空间预检。
- 测试：断点续传、校验失败、磁盘不足、取消清理。

## 退出标准

- 真实下载一个模型并在实验室完成兼容性测试。
- 断网/恢复后进度正确，无残留临时文件。
