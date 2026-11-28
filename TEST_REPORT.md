# TEST REPORT

> 批次：Phase 1 — UI Preview
> 日期：2026-11-26
> 环境：macOS 27.2.1（本机，arm64）、Node v24.22.3、npm 11.19.1、Rust 1.100.0

## 1. 结论

| 检查项 | 结果 |
| --- | --- |
| TypeScript 严格类型检查 | **通过** |
| 前端生产构建 | **通过** |
| Tauri 桌面打包 | **通过** |
| 桌面应用启动冒烟 | **通过** |
| 7 个页面交互走查 | **通过** |
| 控制台未捕获错误 | **无** |
| 自动化单元/端到端测试 | **尚未引入（见 §6）** |

Phase 1 功能层面满足验收标准，状态为 `NEEDS_REVIEW`，等待用户人工验收。

## 2. 静态检查与构建

### 2.1 类型检查

```bash
npx tsc -b        # 0 输出，退出码 0
npm run typecheck # tsc -b --noEmit，通过
```

修复前存在 7 个错误：未使用 import、`ModelRecord | undefined`、Vite 配置缺 Node 类型、`@` 别名缺失。均已修复。

### 2.2 前端构建

```bash
npm run build
```

```text
dist/index.html                   0.47 kB │ gzip:   0.30 kB
dist/assets/index-*.css          55.85 kB │ gzip:   9.77 kB
dist/assets/index-*.js          486.83 kB │ gzip: 146.34 kB
✓ built in 1.26s
```

### 2.3 Tauri 桌面构建

```bash
npm run tauri build -- --bundles app
```

```text
Finished `release` profile [optimized] target(s) in 3m 38s
Built application at: src-tauri/target/release/koesub-studio
Bundling KoeSub Studio.app
Finished 1 bundle at:
  src-tauri/target/release/bundle/macos/KoeSub Studio.app (4.47 MiB)
```

- 无 Rust 编译警告导致的失败。
- 图标、能力声明、`tauri.conf.json` 均被正确解析。
- 加入 ErrorBoundary 后再次增量构建（40.34s），产物同为 4.47 MiB，已重新启动并保持存活。

### 2.4 桌面启动冒烟

```bash
open "src-tauri/target/release/bundle/macos/KoeSub Studio.app"
pgrep -fl koesub-studio
```

进程持续存活（>15s），无崩溃。当前执行环境无显示访问权限，无法自动截图原生窗口；请人工确认窗口渲染。

## 3. 浏览器交互走查

开发服务器：`npm run dev` → `http://localhost:1420`。逐页访问并操作，读取控制台错误。

| 页面 | 操作 | 结果 |
| --- | --- | --- |
| 工作台 `#/` | 加载、读取统计与任务 | 渲染正常，无错误 |
| 项目 `#/projects` | 搜索、筛选、新建项目 | 新建后项目数 5 → 6；`activeProject` 保持样片项目 |
| 模型中心 `#/models` | 分类、详情、删除确认、下载控制 | 交互正常；删除弹窗只影响已安装变体 |
| 模型中心 `#/models` | 断点续传演示（38% 暂停） | 继续 → 进度推进；暂停 → 状态恢复；取消 → 回到未安装，`downloadProgress=0` |
| 实验室 `#/lab` | 运行兼容性测试 | 进度 0 → 100%，状态「通过」；记录 3 → 4；指标与日志正确；无错误 |
| 实验室 `#/lab` | 多模型对比未选音频 | 被拦截，Toast「缺少测试音频」；无假运行 |
| 实验室 `#/lab` | 历史记录导出 | 触发 JSON 下载（未逐字节比对） |
| 校对 `#/review` | 确认当前字幕 | 待确认 4 → 3，已确认 10 → 11，自动跳到下一条待校对 |
| 校对 `#/review` | 队列筛选、搜索、快捷键 | 正常；无控制台错误 |
| 编辑器 `#/editor` | 波形定位到字幕中部后拆分 | 15 → 16 条；播放头 00:26.2 |
| 编辑器 `#/editor` | 导出 3 种 SRT | 生成 3 个文件，见 §4 |
| 编辑器 `#/editor` | 撤销/重做、时间码非法输入 | 行为符合预期（非法时间回退，不写坏数据） |
| 设置 `#/settings` | 切换浅色主题 | `data-theme="light"`，`localStorage` 写入 `theme: "light"` |
| 设置 `#/settings` | 本地翻译模型参数 | 上下文、温度、超时均可修改并持久化；未发起任何网络请求 |
| 设置 `#/settings` | 本地翻译模型选择 | 仅有 Qwen3-4B GGUF 选项；显示「引擎未接入」、未安装大小 2.33 GiB 与模型中心入口 |
| 设置 `#/settings` | 远程配置已移除 | 页面不存在 Base URL / API Key 输入；隐私区说明无上传通道 |
| 设置 `#/settings` | 旧版明文 Key 迁移 | 手工写入含 Key 的旧快照后刷新：快照中的 Key 被删除，控制台无错误 |
| 全局 | `⌘K` 命令面板 | 打开、列出页面与主题动作、`Esc` 关闭 |
| 全局 | 切换回深色主题 | `data-theme="dark"` |

**控制台错误：** 全部页面均为 0 条。

## 4. SRT 导出验证

从浏览器下载目录读取 `japanese_chinese.srt`，前两段：

```text
1
00:00:03,200 --> 00:00:06,100
おはよう。今日も早いね。
早上好，今天也来得这么早啊。

2
00:00:06,400 --> 00:00:09,800
うん、昨夜はあまり眠れなくて。
嗯，昨晚没怎么睡好。
```

- 序号连续。
- 时间码为 `HH:MM:SS,mmm`。
- 日语在上、中文在下，共用时间轴。
- 文件以 UTF-8 保存；BOM 开关未在本批次逐字节验证。

同批次还生成了 `japanese.srt`（1180 B）与 `chinese.srt`（1048 B）。

## 5. Mock 失败语义验证

| 场景 | 预期 | 实测 |
| --- | --- | --- |
| `coming_soon` 模型 | `Missing runtime dependency` | 代码路径已实现；UI 显示警告提示（本批次未逐一触发全部模型） |
| 未安装变体 | `Missing model file` | 配置面板提示 + 引擎分支已实现 |
| 运行时不属于变体 | `Runtime mismatch` | 引擎分支已实现 |
| 对比未选音频 | 不启动 | 已实测拦截 |
| 取消测试 | 不写历史 | 代码路径 `LabCancelledError`；本批次未点击取消 |

> 未实测项已在 `TASKS.md` 记录，进入 Phase 4 前需补齐回归。

## 6. 尚未执行的测试

以下为**未完成**项，不得视为通过：

- 无 Vitest / Jest 单元测试（时间码解析、SRT 构建、质量规则、store 撤销栈）。
- 无 Playwright 端到端测试。
- 未对 1000+ 字幕进行性能测试。
- 未在 Windows x64 / ARM64 实机构建。
- 未验证 macOS 公证、签名、DMG 安装、自动更新。
- 未验证真实模型下载、磁盘中断与 llama.cpp 推理。

## 7. 复现步骤

```bash
cd /Users/cainluo/Desktop/Projects/KoeSubStudio
npm install
npm run typecheck
npm run build
npm run tauri build -- --bundles app
open "src-tauri/target/release/bundle/macos/KoeSub Studio.app"
```

浏览器走查：

```bash
npm run dev
# 打开 http://localhost:1420
```

## 8. 验收建议

请重点检查：

1. 模型中心的下载按钮应为禁用状态，卡片标注「下载器未实现（Phase 2）」。
2. 实验室跑一次兼容性和一次推理，确认失败原因与「0 条测试记录」一致。
3. 校对中心确认/无法辨认/批量确认的交互。
4. 编辑器拆分/合并/撤销/导出，以及导出的 SRT 在播放器中的显示。
5. 设置项刷新后是否保持。
6. 设置页不应再出现 API Base URL / API Key / 远程端点；模型中心只应有本地模型条目。

## 9. 2026-11-27 P0 数据诚实纠偏验证

> 环境：macOS（本机，arm64）、Node v24、Rust 未重跑打包。

### 9.1 执行的检查

```bash
npx tsc -b        # 退出码 0，无输出
npm run build     # 退出码 0
```

```text
dist/index.html                   0.47 kB │ gzip:   0.30 kB
dist/assets/index-r9wYoMI_.css   55.59 kB │ gzip:   9.76 kB
dist/assets/index-D1Sfjxld.js   459.89 kB │ gzip: 138.46 kB │ map: 2,135.16 kB
✓ built in 1.21s
```

体积较纠偏前下降约 23 kB（删除随机指标、假下载与示例数据导入）。

### 9.2 代码层验证

- 全仓库 `src` 中不再存在 `mockHardware`、`mockData`、`mockLabService`、`runMockLabTest`、`startDownload` 引用。
- `modelCatalog` 全部变体 `installed: false`；只有 Qwen3-4B GGUF 保留完整 SHA-256，其余为 `null`。
- `labService` 任何请求都抛出 `EngineUnavailableError`，没有 `Math.random` 指标、没有写死识别文本。
- 项目、任务、字幕、测试历史初始为空数组；只有 `VITE_DEMO_FIXTURES=true` 才加载 fixture。
- 硬件档案为 `null`，Dashboard / Settings / 实验室显示「未检测」。

### 9.3 未验证项

- 未重跑 `tauri build`（上次记录：4.47 MiB）；本次仅验证前端构建。
- 未在 Windows x64 / ARM64 构建或运行。
- 未发起任何模型下载请求（下载器尚未实现）。

### 9.4 浏览器走查（2026-11-27）

`npm run dev -- --host 127.0.0.1` → `http://127.0.0.1:1420/`（HashRouter 路由，形如 `/#/projects`）。

| 路由 | 结果 |
| --- | --- |
| `#/` | 任务队列「队列已清空」、设备全项「未检测」、最近处理记录空状态正常 |
| `#/projects` | 0 个项目空状态 |
| `#/models` | 6 个模型全部「未安装 / Not Tested」，下载按钮禁用 |
| `#/lab` | 引擎未接入横幅；实点「运行兼容性测试」→ 失败、0 条测试记录、日志如实报 `Missing runtime dependency` |
| `#/review` / `#/editor` | 「还没有可校对的字幕」/「还没有生成字幕」空状态，无死链 |
| `#/settings` | 平台/硬件「未检测」，线程数注明来源为 WebView 报告值 |

控制台无错误、无未捕获异常（仅 Vite HMR 与 React DevTools 提示）。

走查中发现并修复的问题：

1. 项目页 0 个项目时复用筛选空态文案「没有符合条件的项目 / 重置筛选」→ 新增独立无项目空态与「新建项目」入口。
2. 模型中心「可用运行时」写死 Metal/CPU/CoreML/MLX 并声称「按当前平台动态生成」，与实验室「Metal 当前平台不可用」矛盾 → 改为从 `platformRuntimeAvailability` 派生，仅显示 CPU。
3. 模型中心顶部横幅仍写「当前模型元数据与下载流程为演示数据」→ 改为「下载器未实现」。
4. 实验室失败的占位运行把进度推到 100% → 改为保持 0%，与「未实现 / 0 条测试记录」一致。
5. Dashboard「最近项目」0 个项目时只剩表头 → 改为空状态。

修复后重跑：`npx tsc -b` 退出码 0；`npm run build` 退出码 0（`index-meH7y8jq.js` 460.42 kB / gzip 138.54 kB）。

### 9.5 多模型对比失败分支

原问题：失败时行状态停在「运行中」，且结束后仍把进度设为 100%。

修复：`ComparePanel` 对 `EngineUnavailableError` 与未知异常都把 `running`/`queued` 行改为 `failed` 并重置进度；`setProgress(100)` 只在未被取消的正常结束路径上执行。

验证方式：临时把 `modelCatalog` 的默认 `installed` 改为 `true`（仅本地，已还原），在 `#/lab` → 多模型对比 → 开始对比测试。结果：3 行全部显示「失败」，指标列为 `—`，进度条不再渲染，`历史记录 0` / `0 条测试记录`。还原后重新构建通过。

## 10. Phase 2 — 设备检测（2026-11-27）

### 10.1 检查

| 检查项 | 命令 | 结果 |
| --- | --- | --- |
| Rust 单元测试 | `cargo test --lib` | 通过，4 passed（解析、回退、OS 名拆分、本机实测） |
| TypeScript | `npx tsc -b` | 退出码 0 |
| 前端构建 | `npm run build` | 退出码 0，`index-B52SSDQt.js` 463.25 kB（gzip 139.78 kB） |
| 桌面壳实机 | `npm run tauri:dev` | 启动成功，前端启动时自动调用 `get_hardware_profile` |
| 浏览器预览 | `npm run dev` → `#/`、`#/settings` | 显示「无法检测」与原因，无控制台错误 |

### 10.2 本机实测字段（macOS 27.2.1 / arm64）

| 字段 | 实测值 |
| --- | --- |
| `osName` / `osVersion` | macOS / 27.2.1 |
| `cpuModel` | Apple M2 Pro |
| `cpuArchitecture` | aarch64 |
| `cpuCores` | 12 |
| `memoryGb` | 16.0 |
| `gpuModel` | Apple M2 Pro |
| `acceleration` | Metal（平台能力；推理运行时未接入） |
| `dataSource` | detected |

`npm run tauri:dev` 日志：

```text
INFO koesub_studio_lib: hardware profile detected os=Some("macOS") os_version=Some("27.2.1") cpu=Some("Apple M2 Pro") cores=12 memory_gb=16.0 gpu=Some("Apple M2 Pro") acceleration=["Metal"]
```

### 10.3 失败与回退

- 浏览器预览（`npm run dev`）没有 Tauri IPC：状态「无法检测」，文案「浏览器预览无法读取系统信息…」，`profile` 保持 `null`。
- macOS `system_profiler` 结构变化：`parse_profiler_json` 返回 `None` 字段而不是猜测；单元测试 `unknown_schema_yields_no_guesses` 覆盖。
- Windows GPU 探测（PowerShell CIM）仅编译通过，**未在 Windows 实机验证**。
- 重启后项目/字幕保留：见 §11（SQLite 已实现）。

## 11. Phase 2 — SQLite 持久化（2026-11-28）

### 11.1 检查

| 检查项 | 命令 | 结果 |
| --- | --- | --- |
| Rust 单元测试 | `cargo test --lib` | 通过，11 passed（迁移幂等、级联删除、项目/字幕往返、硬件 4 项） |
| TypeScript | `npx tsc -b` | 退出码 0 |
| 前端构建 | `npm run build` | 退出码 0，`index-CAAB4AhE.js` 465.95 kB（gzip 140.66 kB） |
| 桌面壳实机 | `npm run tauri:dev` | 数据库创建成功，启动时真实调用 `list_projects` |
| 浏览器预览 | `#/projects` | 显示「本地数据库未连接」与原因，空状态不被填充，控制台无错误 |

### 11.2 真实数据库（macOS 实机）

启动日志：

```text
INFO koesub_studio_lib: local database ready path=/Users/cainluo/Library/Application Support/studio.koesub.app/koesub.sqlite3
INFO koesub_studio_lib::project_commands: loaded projects from sqlite count=0
```

对同一文件执行 `sqlite3`：

```text
cues  model_files  projects  schema_migrations  settings  test_runs
1|2026-11-28T02:01:47.846Z    -- schema_migrations 行
wal                          -- PRAGMA journal_mode
```

### 11.3 重启后读取（真实进程）

1. 临时用 `sqlite3` 向真实库插入 1 个项目（`tmp-verify-1`）与 2 条字幕，重启应用（`cargo watch` 重建）：

```text
INFO koesub_studio_lib::project_commands: loaded projects from sqlite count=1
INFO koesub_studio_lib::project_commands: loaded cues from sqlite project_id=tmp-verify-1 cues=2
```

2. 删除临时行（`PRAGMA foreign_keys = ON`）后再重启：`count=0`，`SELECT COUNT(*)` 为 `0|0`，字幕随 `ON DELETE CASCADE` 一并删除。

**验证边界**：界面内「新建项目 → 编辑字幕 → 重启」的点击链路未由自动化执行（不对桌面窗口做合成输入）。写入路径覆盖：`projects::insert` / `cues::replace_all` / `update_cue_counts` 的单元测试与该事务代码；读取路径已在真实桌面进程中验证。需要人工点击一次新建与编辑后重启确认。

### 11.4 失败与回退

- 浏览器预览没有 Tauri IPC：`persistence` 为 `unavailable`，项目页显示「本地数据库未连接」与「浏览器预览不写入本地数据库…」，不写入也不填示例数据。
- 数据库打不开或迁移失败：`DatabaseState::Failed`，命令返回「本地数据库不可用：…」，界面显示原因；项目列表保持空。
- 写入失败（磁盘满、约束错误等）：`persistence` 为 `error`，显示后端返回的错误原文，界面不清空为「已保存」。
- schema 版本高于本程序：拒绝打开并提示升级应用（已实现，未在测试中构造该场景）。
- 未覆盖：Windows / Linux 实机数据库读写；大列表（>1000 条字幕）写入耗时。

## 12. Phase 2 — 原生文件选择（2026-11-28）

### 12.1 检查

| 检查项 | 命令 | 结果 |
| --- | --- | --- |
| Rust 库构建（插件注册 + 能力声明校验） | `cargo build --lib` | 退出码 0，无警告 |
| Rust 单元测试 | `cargo test --lib` | 通过，15 passed（新增 4 项路径校验：存在文件、目录、缺失路径、空白路径） |
| 权限标识存在 | `grep dialog: gen/schemas/desktop-schema.json` | 包含 `dialog:allow-open`（未使用 `dialog:default`） |
| TypeScript | `npx tsc -b` | 退出码 0 |
| 前端构建 | `npm run build` | 退出码 0，`index-CbKYuHK0.js` 467.90 kB（gzip 141.45 kB） |
| 桌面壳启动 | `npm run tauri:dev` | 插件注册后启动无 panic，数据库就绪，`list_projects` 正常 |
| 浏览器预览 | `#/projects?new=1` | 选择按钮 `disabled`、输入框只读、显示「浏览器预览没有系统文件选择器…」 |

桌面壳日志（重启后）：

```text
INFO koesub_studio_lib: starting KoeSub Studio shell version="0.1.0" arch="aarch64"
INFO koesub_studio_lib: local database ready path=/Users/cainluo/Library/Application Support/studio.koesub.app/koesub.sqlite3
INFO koesub_studio_lib::project_commands: loaded projects from sqlite count=0
```

### 12.2 行为变更

- 新建项目的媒体路径不再手动输入：`readOnly` 展示，由 `pickMediaFile` 写入；取消选择不改变已选路径。
- 选择后若项目名为空，从文件名推导（同时处理 `/` 与 `\`，Windows 路径正确）。
- 设置页「模型目录 → 浏览」由 `pickDirectory` 写入 `settings.modelDirectory`，输入框仍可手动编辑。

### 12.3 验证边界

- **未验证**：在真实窗口内点击「选择文件」/「浏览」弹出系统对话框并取消或选中。这需要对用户桌面窗口做合成输入，本次未做。需人工点击一次确认：① 对话框能打开；② 选中后路径写入只读框；③ 取消后状态不变。
- 未覆盖：Windows / Linux 的原生对话框外观与过滤行为（仅 macOS 启动验证）。
- 浏览器预览路径已实测：按钮禁用并给出原因，不会静默失败。

### 12.4 提交时的路径校验（2026-11-28 补充）

- 新增 Rust `inspect_media_path`（`src-tauri/src/media.rs`）：`fs::metadata` → `{ exists, isFile }`。路径不存在属于正常回答（`exists: false`），只有元数据读不出来（权限等）才返回错误。日志记录 `media path inspected path=… exists=… is_file=…`。
- 前端 `src/services/mediaService.ts` 桥接；`NewProjectModal` 提交时先校验，按钮显示「校验中…」并在完成前保持禁用。
- 失败分支：不存在 → 「这个路径上没有文件，可能已被移动、重命名或删除，请重新选择。」；是目录 → 「选中的是目录而不是文件，请选择具体的视频或音频文件。」；命令异常 → 显示后端原文。三种情况都不创建项目、不写数据库，弹窗保持打开。
- 单元测试覆盖：存在文件（`exists && isFile`）、目录（`exists && !isFile`）、缺失路径（`exists: false`，不是错误）、空白路径（视为不存在）。
- **未验证**：表单内的错误提示渲染未在界面中实际触发（浏览器预览无法选文件，桌面窗口不做合成输入）；需要人工选择后删掉文件再提交一次确认。

## 13. Phase 3 — 模型下载器（2026-11-28）

### 13.1 检查

| 检查项 | 命令 | 结果 |
| --- | --- | --- |
| Rust 单元测试 | `cargo test --lib` | 通过，24 passed |
| 下载器（本地 HTTP 服务端） | `downloads::tests` | 5 passed：完整下载+校验+原子移动、续传、服务器忽略 Range、校验失败清理、取消保留 `.part` |
| 安装记录 | `db::model_files::tests` | 2 passed：重复写入不重复行且保留安装时间、按变体删除 |
| 命令层防护 | `model_commands::tests` | 2 passed：文件名拒绝 `/`、`\`、`..`；大小格式化 |
| TypeScript | `npx tsc -b` | 退出码 0 |
| 前端构建 | `npm run build` | 退出码 0，`index-D1w1shRW.js` 473.68 kB（gzip 143.23 kB） |
| 桌面壳 | `npm run tauri:dev` | 启动无 panic；日志 `loaded model files from sqlite count=0`（StrictMode 下成对出现），说明前端真实调用了 `list_model_files` |
| 浏览器预览 | `#/models` | 横幅「浏览器预览无法管理模型：…」；10 个变体均「未安装」，下载按钮 `disabled`；Qwen3-4B 无「来源待核对」而其余 5 个模型有此标记 |

### 13.2 下载机制（由本地 HTTP 服务端验证）

- 完整下载：300 KB 服务端 → `.part` 边写边报进度 → 校验 → `rename`；结束时 `.part` 不存在，文件内容与服务器一致，返回的摘要等于实测摘要。
- 续传：预置 50 KB `.part`，首个请求带 `Range: bytes=50000-`（断言在服务端记录里），最终文件完整且未重复写入。
- 服务器忽略 Range：返回 200 全量时必须截断重写，最终文件长度等于原文件（不是 40 KB + 全量）。
- 校验失败：错误摘要 → `DownloadError::Checksum`，`.part` 与目标文件都不存在。
- 取消：标志已置位 → `DownloadError::Cancelled`，目标文件不存在，`.part` 保留供续传。

### 13.3 真实网络（未通过）

```text
curl -I https://huggingface.co/   -> Connection timed out after 12006 ms
curl -I https://example.com/      -> 200
cargo test --lib --ignored network -> FAILED: Unable to connect ... connection timed out
```

- 本机到 `huggingface.co` 不可达，因此 `network_real_source_supports_range_resume`（真实拉取几 MB 后取消并续传）无法验证，保留为 `--ignored`。
- 同一环境下应用内点击「下载」会得到「无法连接下载地址（…）。请检查网络、代理或防火墙设置，然后重试。」，`model_files` 不会写入，目标路径不会留下文件。
- **未验证**：2.33 GiB 全量下载、进程内真实进度事件、重启后安装状态保留（真实下载路径）。

### 13.4 取消与多文件变体（2026-11-28 修正）

| 检查项 | 命令 | 结果 |
| --- | --- | --- |
| Rust 单元测试 | `cargo test --lib` | 通过，28 passed / 1 ignored |
| Rust 库构建（不含 dev-dependencies） | `cargo build --lib` | 退出码 0，泛型命令与 `generate_handler!` 在发布配置下仍编译 |
| TypeScript | `npx tsc -b` | 退出码 0 |
| 前端构建 | `npm run build` | 退出码 0，`index-BotS6m0x.js` 474.56 kB（gzip 143.47 kB） |

- 取消路径：`DownloadError::Cancelled` → `DownloadFailure { kind: "cancelled" }`，事件里的 `downloaded` 取 `.part` 的实际长度（此前固定发 0，进度会被清零）；前端 `modelStore` 据此把状态设为 `cancelled` 且不抛错误、不弹失败 toast，卡片与详情显示「已暂停 · 可继续」而不是「上次下载失败」。
- 多文件变体：`DownloadRequest.fileName` 改为 `files: string[]`；0 个文件 → 「缺少模型文件名。」，≥2 个 → 「这个变体包含 N 个文件，下载器目前只支持单文件变体，因此没有下载任何文件。」，两者都是 `kind: "failed"`，传输前返回，不产生 `.part`，不写 `model_files`。
- 单元测试覆盖：单文件返回文件名；空列表被拒绝；三文件变体被拒绝且错误信息包含文件数；路径注入与大小格式化原有 2 项仍通过。

### 13.5 命令层自动化（2026-11-28 补充）

`model_commands::tests` 不再只测辅助函数：通过 dev-dependencies 打开 `tauri` 的 `test` feature，用 `MockRuntime` 建无窗口 App（内存 SQLite + 默认 `DownloadRegistry`），直接 `block_on(download_model(...))`，所以失败分类、文件系统与 `model_files` 行都是真实命令的结果。

| 测试 | 覆盖 | 断言 |
| --- | --- | --- |
| `a_cancel_is_a_resumable_pause_not_a_failure` | 取消 → 暂停 → 续传 → 安装 | 本地服务端 600 KB、每 16 KiB 停 25 ms，120 ms 时调 `cancel_download` → 返回 `kind: cancelled`；`.part` 保留部分字节（`0 < 长度 < 全量`）；目标文件不存在；`model_files` 无行。随后同一请求续传 → 摘要一致、文件内容全等、`.part` 消失、恰好 1 行安装记录 |
| `a_multi_file_variant_is_refused_before_any_transfer` | 三文件变体 | `kind: failed` 且文案含「3 个文件」；服务端**收到 0 个请求**；模型目录为空；无安装记录 |
| `a_checksum_mismatch_is_a_failure_with_no_leftovers` | 真错误不是暂停 | 错误摘要 → `kind: failed` 且文案含 SHA-256；`.part` 与目标文件都不存在；无安装记录 |

- 取消测试连续跑 3 次均通过（每次约 1.3 s），时序留了约 800 ms 余量，不依赖机器速度。
- 基础设施：本地 HTTP 服务端、摘要与临时目录提取到 `src-tauri/src/test_support.rs`（`#[cfg(test)]`），新增 `serve_paced` 供传输途中取消；`downloads` 的 5 项原有测试改用同一套工具，断言未变。
- 泛型化：`download_model` 与 `resolve_directory` 改为 `R: Runtime`，才能用 mock App 调用；`cargo build --lib` 单独验证发布配置仍然编译。
- **仍未自动验证**：界面文字的渲染（「已暂停 · 可继续」「继续下载」）需要真实桌面窗口才能驱动，未做；它依赖的输入——命令返回的 `kind` 与 `.part` 长度——已由上面的测试固定。

### 13.5 未覆盖

- 界面内点击「下载 / 取消 / 删除」的真实链路：需要人工在桌面窗口操作（不做合成输入）。
- 下载队列、限速、分片并发（本 Phase 未实现）。
- Windows / Linux 上的取消与续传；磁盘不足分支（逻辑存在，未构造）。

## 14. 设置持久化（2026-11-28）

### 14.1 检查

| 检查项 | 命令 | 结果 |
| --- | --- | --- |
| Rust 单元测试 | `cargo test --lib` | 通过，32 passed / 1 ignored |
| 设置存储 | `db::settings::tests` | 2 passed：同一 key 覆盖写、未知 key 返回 `None` |
| 设置命令 | `settings_commands::tests` | 2 passed：JSON 经真实命令往返一致；无记录时返回 `null` 而非默认值 |
| Rust 库构建 | `cargo build --lib` | 退出码 0 |
| TypeScript | `npx tsc -b` | 退出码 0 |
| 前端构建 | `npm run build` | 退出码 0，`index-BngCLRUq.js` 473.93 kB（gzip 143.03 kB） |
| 桌面壳 | `npm run tauri:dev` | 日志 `settings_commands: loaded settings from sqlite stored=false`（StrictMode 下成对），说明前端 hydrate 真实调用了命令；没有记录时界面保持默认值 |

### 14.2 行为

- 桌面端设置写入 `~/Library/Application Support/studio.koesub.app/koesub.sqlite3` 的 `settings` 表（`app_settings` 行，JSON）。
- 浏览器预览写 `localStorage["koesub.settings"]`；旧键 `koesub.app` 启动时删除且不再读取。
- 改动 300 ms 合并写入；失败（数据库不可用、序列化失败）在设置页顶部显示原因，并说明改动只在本次运行有效。
- 窗口布局（侧边栏折叠）改存 `localStorage["koesub.layout"]`。

### 14.3 未验证

- 界面内修改主题/密度/模型目录后重启是否保留、写失败提示的渲染：需人工（`TESTING.md` M-10 / M-11）。本轮不做合成输入。
- Windows / Linux 的数据库路径与权限未验证。
