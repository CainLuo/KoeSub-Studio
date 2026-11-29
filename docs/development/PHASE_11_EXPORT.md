# PHASE 11 — Export

- 状态：`IN_PROGRESS`（单文件「另存为」与批量目录导出已接入；格式选项与导出报告未开始）
- 依赖：Phase 9、Phase 10

## 已完成（2026-11-28）

- `dialog:allow-save` + `write_subtitle_file`：逐个变体弹系统保存对话框，Rust 写入精确 UTF-8 字节；取消不写文件；父目录不存在时报错而不是自建（ADR-023）。
- 浏览器预览仍为下载；toast 与底部说明区分「已保存 / 已下载」。
- 测试：`export_commands::tests`（字节一致、BOM、缺目录、目录/空路径）、`exportService.test.ts`（下载 / 保存 / 取消 / 写失败）。

### 批量目录导出（2026-11-29）

- `plan_subtitle_export(directory, files)` 只返回会被覆盖的文件名；`export_subtitles(directory, files, overwrite)` 整批写入同一目录，逐个先写隐藏暂存文件再 `rename`，失败不留半截字幕。
- 文件名是裸名（拒绝 `/`、`\`、`..`），整批不允许重名；目录必须已存在；未确认覆盖时整批拒绝。
- 文件名前缀存在 `AppSettings.exportFileNamePrefix`（`EP01` → `EP01.japanese.srt`，空值保留默认名）。
- 界面：「保存方式」在「逐个另存」与「同一目录」之间切换；同一目录模式可选目录、改前缀、预览文件名，重名时先列出文件等「覆盖并导出」。
- 测试：`export_commands::tests` 新增 5 项、`exportService.test.ts` 新增 4 项、`subtitleFileName` 2 项；详见 `TEST_REPORT.md` §18。

## 待完成

- ASS 与纯文本格式、CRLF 换行选项。
- 导出报告（条数 / 跳过原因 / 质量警告）作为可保存文件。

## 目标

提供可靠的本地字幕导出，覆盖常见播放器与归档需求。

## 范围

- 原生「另存为」与批量目录导出（tauri-plugin-dialog + fs）。
- 格式：SRT（日中双语/日语/中文）、ASS（可选）、纯文本（可选）。
- 编码：UTF-8 / UTF-8 BOM；换行 LF/CRLF。
- 文件名模板、覆盖确认、导出前质量门禁。
- 导出报告：条数、跳过原因、质量警告。
- 不修改项目原文；重复导出可复现。

## 交付物

- `export_subtitles` 命令与设置项。
- 导出预览与差异对比。
- 测试：空字幕、重叠时间、特殊字符、超长行。

## 退出标准

- 导出的双语 SRT 在 Jellyfin / Plex / VLC 正确显示。
- 中文与日文均无乱码，时间轴无漂移。
