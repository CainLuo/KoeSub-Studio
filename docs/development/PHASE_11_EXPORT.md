# PHASE 11 — Export

- 状态：`IN_PROGRESS`（单文件「另存为」、批量目录导出、SRT / ASS / TXT、LF / CRLF、导出报告与多项目批量入口均已接入；真实播放器与人工点击未验证）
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

### 格式、换行、报告与批量入口（2026-12-04）

- `src/domain/subtitleText.ts`：两侧文本拼接与 LF/CRLF 重写（输入先归一化为 LF，`crlf` 再整体替换，重复应用幂等）；`src/domain/srt.ts` 的 `buildSrt`/`buildPlainText` 接 `LineEnding`，`subtitleFileName` 按格式选 `.srt` / `.ass` / `.txt`。
- `src/domain/ass.ts`：ASS v4.00+ 脚本，一个 `Default` 样式、每条字幕一行 `Dialogue`；`formatAssTime` 四舍五入到 10 ms，`assEventText` 把换行写成 `\N` 并把 `{` / `}` 中和为全角，避免被 libass 当成 override 块。
- `src/domain/exportReport.ts`：`summarizeCues` 统计条数、有日语/中文、双语齐全、时间轴无效（`endMs <= startMs`）与重叠；`buildExportReport` 写成 `report.txt`（可 CRLF），所有数字都来自已保存的字幕。
- `src/domain/exportPlan.ts`：纯函数把格式与选项变成写盘文件列表；单项目用默认名，多项目各自带上项目名，重名（忽略大小写）在写之前报出来。
- `src/features/export/ExportModal.tsx`：取代原「导出双语 SRT」与「导出 TXT」两个按钮，一个对话框里选格式、语言、BOM、换行、前缀、保存方式与报告。
- 工作台可勾选多个项目，逐个 `load_project_cues` 后在同一个对话框里批量写入同一目录。
- 测试：`ass.test.ts` 7、`timeline.test.ts` 3、`exportReport.test.ts` 6、`exportPlan.test.ts` 8、`ExportModal.test.tsx` 6，并扩展 `srt.test.ts`。
- 未验证：ASS / CRLF 未在 Jellyfin / Plex / VLC 打开；目录选择与覆盖确认未在真实窗口点击；批量导出未对真实多项目目录跑过。

## 待完成

- 真实播放器里的显示验证（ASS 样式、CRLF 换行、中文不乱码）。
- 导出前质量门禁（是否把带警告的字幕也导出）仍是人工判断，本版只入报告不阻止导出。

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
