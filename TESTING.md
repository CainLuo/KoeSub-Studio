# TESTING — 测试清单

> 更新时间：2026-11-28
> 手工验收人：项目所有者
>
> 分工：**本文件是清单**——测什么、怎么测、由谁测（自动化 / 人工）。
> **`TEST_REPORT.md` 是结果**——最近一次实际跑了什么、输出是什么。

## 0. 怎么跑

| 目的 | 命令 | 说明 |
| --- | --- | --- |
| Rust 全部单元/集成测试 | `cd src-tauri && cargo test --lib` | 含命令层测试（`MockRuntime` 无窗口 App + 内存 SQLite + 本地 HTTP 服务端） |
| 需要外部网络的测试 | `cd src-tauri && cargo test --lib --ignored network` | 真实 Hugging Face Range 续传；无网络时跳过属预期 |
| 发布配置能否编译（不含 dev-dependencies） | `cd src-tauri && cargo build --lib` | 泛型命令、能力声明、插件注册 |
| TypeScript 严格类型 | `npx tsc -b` | 0 错误才算通过 |
| 前端生产构建 | `npm run build` | `tsc -b && vite build` |
| 桌面壳 | `npm run tauri:dev` | 人工验收的唯一入口；日志在终端 |
| 浏览器 UI 走查 | `npm run dev` | 不能验证任何桌面能力（数据库、文件选择、下载） |

## 1. 自动化清单（A）

已自动化并纳入 `cargo test --lib` / `tsc -b` / `npm run build`。

| ID | 层 | 覆盖点 | 位置 |
| --- | --- | --- | --- |
| A-01 | Rust · 数据库 | `SCHEMA_VERSION` 等于最后一个迁移号 | `db::tests::schema_version_matches_last_migration` |
| A-02 | Rust · 数据库 | 迁移幂等：重复 `migrate` 只记录一次 | `db::tests::migrate_records_each_version_once` |
| A-03 | Rust · 数据库 | 删除项目级联删除其字幕 | `db::tests::deleting_a_project_removes_its_cues` |
| A-04 | Rust · 数据库 | 项目字段往返（含 JSON 列） | `db::projects::tests::insert_then_list_roundtrips_every_field` |
| A-05 | Rust · 数据库 | 字幕整表替换、删除已删行、顺序与 JSON 字段往返 | `db::cues::tests::*` |
| A-06 | Rust · 数据库 | `cue_count` / `review_count` 写入刷新时间戳 | `db::projects::tests::cue_counts_are_written_with_a_fresh_timestamp` |
| A-07 | Rust · 数据库 | `model_files` 重复写入不重复行且保留安装时间；按变体删除 | `db::model_files::tests::*` |
| A-08 | Rust · 设备 | OS 名称拆分、GPU/芯片解析、未知 schema 不猜测、本机实测字段 | `hardware::tests::*` |
| A-09 | Rust · 文件 | 媒体路径存在/是目录/缺失/空白四种回答 | `media::tests::*` |
| A-10 | Rust · 下载核心 | 完整下载+校验+原子移动、续传、服务器忽略 Range、校验失败清理、取消保留 `.part` | `downloads::tests::*` |
| A-11 | Rust · 下载命令 | 文件名注入拒绝、多文件变体拒绝（纯函数）、大小格式化 | `model_commands::tests::*` |
| A-12 | Rust · 下载命令（端到端） | 取消 → 暂停（`kind: cancelled`、`.part` 保留、无安装行）→ 续传 → 安装一行；三文件变体零 HTTP 请求；校验失败无残留 | `model_commands::tests::a_cancel_is_*`、`a_multi_file_*`、`a_checksum_mismatch_*` |
| A-13 | Rust · 设置命令 | 设置 JSON 经命令往返一致；无记录时返回 `null` 而不是默认值 | `settings_commands::tests::*` |
| A-14 | Rust · 设置存储 | 同一 key 覆盖写、未知 key 返回 `None` | `db::settings::tests::*` |
| A-15 | 前端 | 严格类型检查 | `npx tsc -b` |
| A-16 | 前端 | 生产构建 | `npm run build` |

### 1.1 待补自动化（B）

按价值排序。前两项不需要新增依赖；B-04 起需要在 `DECISIONS.md` 记一个引入前端测试框架的决定。

| ID | 覆盖点 | 现状 | 卡在哪 |
| --- | --- | --- | --- |
| B-01 | 设置持久化的前端分支：读失败/写失败时显示原因，不假装已保存 | 待做 | 需要前端测试框架 |
| B-02 | `modelStore` 失败分类映射（`cancelled` → 已暂停、`failed` → 失败、取消不弹 toast） | 待做 | 需要前端测试框架 |
| B-03 | `projectStore` 300 ms 合并写入与切换项目 | 待做 | 需要前端测试框架 |
| B-04 | 纯函数：SRT 导出文本、时间码格式化/解析、cue 拆分合并、`formatBytes` / `truncateMiddle` | 待做 | 可先抽成无 React 依赖的模块，再用 `node --test`（Node 24 原生跑 TS）；需记 ADR |
| B-05 | `dialogService` / `mediaService` / `modelService` / `projectService` 在非 Tauri 环境抛不可用错误而不是静默失败 | 待做 | 同上 |
| B-06 | `labService` 不产出 `TestRun`：只记日志并抛 `EngineUnavailableError` | 待做 | 同上 |
| B-07 | `remove_model_files` 只删记录里的文件，不碰共享运行时 | 待做 | 需 mock app + 真实临时目录，可直接在 Rust 侧补 |
| B-08 | `test_runs` 持久化（Phase 4） | 未开始 | 无引擎即无记录，先不写表 |
| B-09 | 导出用原生保存对话框后的文件名/编码 | 未开始 | Phase 11 |

## 2. 需人工验收清单（M）

这些需要真实桌面窗口、外部网络或真实推理引擎；自动化无法替代。在结果列填「通过 / 不通过 + 现象」，并把细节补到 `TEST_REPORT.md`。

| ID | 场景 | 步骤 | 期望 | 结果 |
| --- | --- | --- | --- | --- |
| M-01 | 应用启动 | `npm run tauri:dev`，逐个点开 7 个路由 | 无红屏、无未捕获错误；控制台仅有预期的「未实现」说明 | 待人工 |
| M-02 | 原生文件选择 · 选中 | 项目页 → 新建项目 → 选择文件 | 弹系统对话框，选中后路径写入只读框 | 待人工 |
| M-03 | 原生文件选择 · 取消 | 同上，在对话框里点取消 | 弹窗不关闭，已选路径不变，不写库 | 待人工 |
| M-04 | 原生文件选择 · 路径失效 | 选中文件后在 Finder 里删除/改名，再提交 | 表单内显示「这个路径上没有文件…」，不创建项目 | 待人工 |
| M-05 | 模型下载 · 真实网络 | 模型中心 → Qwen3-4B → 下载（2.33 GiB） | 进度按真实字节增长；日志出现 `model installed`；`~/KoeSubData/models` 出现 `.gguf`，无 `.part` | 待人工 |
| M-06 | 模型下载 · 取消即暂停 | 下载中按「取消」 | 卡片显示「已暂停 · 已下载 X / Y，可继续」与「继续下载」；**不**出现「上次下载失败」；再次点击从已下载处继续 | 待人工 |
| M-07 | 模型下载 · 重启后状态 | 下载完成后退出并重开应用 | 变体显示「已安装」，占用空间与设置页统计一致 | 待人工 |
| M-08 | 删除模型文件 | 卡片/详情 → 删除 | 文件从磁盘消失，界面回到「未安装」，共享引擎不受影响 | 待人工 |
| M-09 | 多文件变体拒绝 | 详情里对含多个文件的变体（`sha256` 为 `null`，按钮禁用）用控制台调用命令 | 返回「包含 N 个文件…」且目录里没有新文件、没有安装记录 | 待人工 |
| M-10 | 设置持久化 · 桌面 | 改主题 / 密度 / 模型目录 → 退出重开 | 三项都保留；日志无写库错误 | 待人工 |
| M-11 | 设置持久化 · 浏览器 | `npm run dev` 改主题 → 刷新 | 保留（浏览器预览存 localStorage，不写数据库） | 待人工 |
| M-12 | 模型实验室 · 引擎未接入 | 实验室 → 选任意模型 → 运行 | 日志说明缺运行时；进度不冒进到 100%；历史不新增记录 | 待人工 |
| M-13 | 原文校对中心 | 批量确认、快捷键、筛选 | 状态与计数同步，刷新后仍保留（已写库） | 待人工 |
| M-14 | 字幕编辑器 | 拆分/合并/撤销重做/时间码、导出 SRT | 文本与时间码正确；导出的 SRT 在播放器里正常显示 | 待人工 |
| M-15 | 主题与可访问性 | 暗/浅色、密度、减少动画 | 三种组合下文字对比度足够，动画可关闭 | 待人工 |
| M-16 | Windows / Linux | 在对应系统启动、检测设备、下载、选文件 | 与 macOS 行为一致；GPU 探测分支不报错 | 待人工（无机器） |
| M-17 | 打包产物 | `npm run tauri:build` → 打开 `.app` | 启动正常，数据库路径在 `Application Support`，能力声明无权限报错 | 待人工 |

## 3. 为什么有些东西测不了

- **真实窗口输入**：系统文件对话框、原生菜单、窗口按钮需要操作系统级输入；本项目不做合成输入（会接管用户的鼠标键盘）。因此 M-02～M-04 只能人工。
- **外部网络**：本机到 `huggingface.co` 超时（`curl` 同样超时），真实 2.33 GiB 拉取只能等可访问的网络环境（A-10 的 `--ignored` 网络测试同理）。
- **真实引擎**：ASR / 对齐 / VAD / LLM 适配器尚未实现，实验室只能给出真实失败；任何指标与测试记录都不能伪造（`AGENTS.md` §3.1）。

## 4. 新增功能的测试约定

1. 新功能先问：能不能用 `cargo test --lib` 或现有的 `tauri` mock app 断言？能就补成 A 项，禁止留「需要人工点一下」当借口。
2. 断言要落在真实产物上：磁盘上的文件、SQLite 行、命令返回值、事件状态字符串——不是「函数被调用了」。
3. 确实只能人工的，写成 M 项：给出**可复现步骤 + 期望现象**，不要写「测试一下下载」。
4. 每完成一个功能：更新本文件的 A/B/M 表 + `TEST_REPORT.md` 的结果，二者不允许互相矛盾。
