# TESTING — 测试清单

> 更新时间：2026-11-29
> 手工验收人：项目所有者
>
> 分工：**本文件是清单**——测什么、怎么测、由谁测（自动化 / 人工）。
> **`TEST_REPORT.md` 是结果**——最近一次实际跑了什么、输出是什么。

## 0. 怎么跑

| 目的 | 命令 | 说明 |
| --- | --- | --- |
| Rust 全部单元/集成测试 | `cd src-tauri && cargo test --lib` | 含命令层测试（`MockRuntime` 无窗口 App + 内存 SQLite + 本地 HTTP 服务端） |
| 需要外部网络的测试 | `cd src-tauri && cargo test --lib -- --ignored network` | 从 GitHub 真实安装 llama.cpp 并执行 `llama-server --version`（本机可过）；国内镜像的安装与 Range 续传也可过；官方 Hugging Face 续传需要能访问 huggingface.co |
| 发布配置能否编译（不含 dev-dependencies） | `cd src-tauri && cargo build --lib` | 泛型命令、能力声明、插件注册 |
| TypeScript 严格类型 | `npx tsc -b` | 0 错误才算通过 |
| 前端生产构建 | `npm run build` | `tsc -b && vite build` |
| 前端单元测试 | `npm test` | Vitest + jsdom，跑 `src/**/*.test.ts`；不启动浏览器、不模拟系统能力 |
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
| A-17 | 前端 · 格式化 | `formatBytes`（0/负数/NaN、单位与位数）、`truncateMiddle`、SRT 时间码往返、`parseTimecode` 拒绝非法输入、`clamp` | `src/lib/format.test.ts` |
| A-18 | 前端 · SRT 导出 | 跳过空行且编号连续、只输出所选语言、双语拼接不留空行、BOM 仅在要求时写入 | `src/domain/srt.test.ts` |
| A-19 | 前端 · 设置 | 读出值合并到默认值之上并删旧键、读失败保留默认值并报原因、连改 300 ms 合并为一次写入、写失败提示「只在本次运行有效」、后续成功清除错误 | `src/store/appStore.test.ts` |
| A-20 | 前端 · 模型下载 | `cancelled` → 已暂停且不抛错、`failed` → 标记失败并抛出、`sha256: null` 在调用后端前拒绝 | `src/store/modelStore.test.ts` |
| A-21 | 前端 · 项目写入 | 连改合并为一次写入、切换项目前先写被离开的项目、写失败把 `persistence` 标成 `unavailable` | `src/store/projectStore.test.ts` |
| A-22 | 前端 · 非桌面环境 | 文件选择、媒体探测、模型文件列表、项目列表各抛自己的不可用错误，不伪造结果 | `src/services/unavailable.test.ts` |
| A-23 | 前端 · 实验室桩 | 只记日志并抛 `EngineUnavailableError`，进度停在 10；已取消则在加载前抛 `LabCancelledError` | `src/services/labService.test.ts` |
| A-24 | Rust · 删除模型 | 只删记录里的文件；同目录其他变体文件保留；记录存在但磁盘已删除的文件不阻塞清理 | `model_commands::tests::removing_a_variant_leaves_files_it_did_not_install` |
| A-25 | Rust · GGUF 头部 | 读出架构与 `general.file_type`（跳过不用的数组元数据）、非 GGUF 按 magic 拒绝、截断报位置、未命名 ftype 保留原始数字不编名字 | `gguf::tests::*` |
| A-26 | Rust · 测试记录存储 | 字段往返、最新在前、限额、清空、未知 `data_source` 被 schema 拒绝 | `db::test_runs::tests::*` |
| A-27 | Rust · 迁移 v2 | 从 v1 升级时已有测试记录原样保留，且 `inspection` 来源迁移后可写入 | `db::tests::the_provenance_migration_keeps_existing_runs` |
| A-28 | Rust · 兼容性体检 | 已安装且量化一致的 GGUF：文件检查全通过、唯一失败是 `Missing runtime dependency`、记录写 `inspection` 且只写一条、日志不含绝对路径；头部量化与目录不符 / 文件被删 / 大小不符 / 未安装 / 后端不在变体列表均如实报错；历史可读可清空 | `lab_commands::tests::*` |
| A-29 | 前端 · 兼容性测试环境 | 浏览器预览不读文件：`runCompatibilityTest` 抛 `LabDesktopRequiredError`，`runLabTest` 进度停在 30 且不产出记录 | `src/services/labService.test.ts` |
| A-30 | Rust · 字幕写入 | 写入字节与传入内容完全一致、BOM 只在内容里存在时出现、父目录不存在不自动创建、目标是目录/空路径被拒绝 | `export_commands::tests::*` |
| A-31 | 前端 · 导出路径选择 | 浏览器预览下载（不弹对话框）；桌面弹 `save()` 并把所选路径与内容交给 `write_subtitle_file`；取消不写文件；后端写入失败不报「已保存」 | `src/services/exportService.test.ts` |
| A-32 | Rust · 批量导出 | 整批写入同一目录且逐个内容正确、暂存文件已改名不残留；已有同名文件未确认时整批拒绝且原文件不变、确认后覆盖；`../x.srt` 被拒且目录外无文件；重名（忽略大小写）与不存在的目录都不写任何文件；空批次与空目录被拒 | `export_commands::tests::*` |
| A-33 | 前端 · 批量导出 | `plan_subtitle_export` 只返回会被覆盖的名字且不调用写入；`export_subtitles` 收到目录、文件与 `overwrite`；浏览器预览逐个下载、不发命令；覆盖拒绝的错误原样抛出 | `src/services/exportService.test.ts` |
| A-34 | 前端 · 文件名模板 | 空前缀保留默认名，非空前缀去空格后接在变体名前 | `src/domain/srt.test.ts`（`subtitleFileName`） |
| A-35 | Rust · 运行时目录 | 每个条目都有 64 位十六进制摘要、非零体积且 URL 指向同名归档；未覆盖平台报原因而不是返回别的构建；Windows 期望 `.exe` + zip、Unix 期望无扩展名 + tar.gz；本机解析到自己平台的构建 | `runtimes::tests::*` |
| A-36 | Rust · 运行时安装 | tar.gz 摊平包装目录并给二进制 `0o755`、zip 无包装目录、缺二进制拒绝且不留暂存与安装目录、`../x` 条目被拒且不越界、摘要不符无安装无归档、取消是 `cancelled` 且不落目录 | `runtime_commands::tests::*` |
| A-37 | Rust · 运行时记录与视图 | 表往返、重复 upsert 不增行、`find`/`delete`；二进制齐全才算 `installed`、缺一个为 `missing`、无记录 `not_installed`、无平台构建 `unsupported` | `db::runtimes::tests::*`、`runtime_commands::tests::a_view_*` |
| A-38 | 前端 · 运行时 | 浏览器 `listRuntimes` 抛 `RuntimeServiceUnavailableError`；`install_runtime` 传 `componentId`；取消与失败的 `kind` 可区分；进度事件名正确；store 的 `unavailable / ready / failed`、进度写入、取消文案、移除后回到 `not_installed` | `src/services/runtimeService.test.ts`、`src/store/runtimeStore.test.ts` |
| A-39 | Rust · 下载源 | 每个运行时文件的镜像 URL 指向同一资产；`DownloadSource::parse` 只接受 `official` / `mirror`（空串与其他值都报错）；`InstallSpec` 按来源为每个文件选 URL，摘要不变 | `runtimes::tests::*`、`runtime_commands::tests::the_spec_follows_the_chosen_source` |
| A-40 | 前端 · 下载源 | 官方源不改写地址；Hugging Face 映射到 `hf-mirror.com`；未知地址原样返回；`modelStore` 在镜像下把镜像 URL（摘要不变）交给后端、官方下保持原地址；`runtimeStore` 把设置里的来源传给 `install_runtime` | `src/domain/downloadSource.test.ts`、`src/store/modelStore.test.ts`、`src/store/runtimeStore.test.ts` |
| A-41 | Rust · 镜像（真实网络） | 通过 `ghproxy.net` 安装同一归档并通过钉住的摘要；`hf-mirror.com` 的取消→续传不截断 | `runtime_commands::tests::network_installs_the_same_archive_through_the_mirror`、`downloads::tests::network_mirror_supports_range_resume` |
| A-43 | Rust · FFmpeg 目录与多文件安装 | 每个平台两个裸可执行文件（ffmpeg + ffprobe）都钉了 64 位摘要、非零体积，URL 指向同名资产，Windows 期望 `.exe`；两个 Raw 文件先后落盘并加执行权限、资产名不残留在安装目录、进度按两个文件的总量计算；缺一个二进制整次拒绝 | `runtimes::tests::ffmpeg_ships_two_raw_executables_per_platform`、`runtime_commands::tests::a_raw_component_places_every_file_it_promises` |
| A-44 | Rust · 完整模型下载（真实网络） | 经 `hf-mirror.com` 完整拉取 Qwen3-4B Q4_K_M：镜像报告的 total 等于目录值、落盘 2,497,280,256 字节、SHA-256 为 `7485fe6f…534fdf5`、`.part` 已改名 | `downloads::tests::network_downloads_the_full_qwen3_4b_from_the_mirror`（336 s 通过） |
| A-46 | Rust · 推理前置条件 | 无安装记录 / 无 llama.cpp 记录 / 家族无适配器 / 后端不是 CPU 均被拒绝且不写任何记录；think 块被移除、普通答案原样保留 | `lab_commands::tests::inference_*`、`llama::tests::*` |
| A-47 | Rust · 真实推理（真实模型与运行时） | 真实 2.33 GiB GGUF + 已安装 llama.cpp `b12843`：译文非空、`dataSource: "engine"`、`loadMs` / `firstTokenMs` / `peakMemoryMb` 均大于 0、只写一条记录 | `lab_commands::tests::network_generates_a_translation_with_the_real_qwen3_4b`（14.41 s 通过） |
| A-45 | Rust · FFmpeg 镜像安装（真实网络） | 经 `ghproxy.net` 装好 ffmpeg + ffprobe，两份摘要都通过，两个程序都能执行 `-version` | `runtime_commands::tests::network_installs_ffmpeg_through_the_mirror` |
| A-42 | 前端 · 官方源失败后改镜像 | 官方源真实失败 → `mirrorFallbacks` 置位；取消不置位；`retryWithMirror` 写入 `downloadSource: "mirror"` 并以镜像重试；模型侧 `downloadVariantViaMirror` 同样切换设置且请求 URL 变为镜像 | `src/store/runtimeStore.test.ts`、`src/store/modelStore.test.ts` |

### 1.1 待补自动化（B）

2026-11-29：**B 表已清空。** B-01～B-07 成为 A-17～A-24（引入 Vitest，ADR-021）；B-08 随兼容性体检落地成为 A-26～A-28；B-09 随原生保存成为 A-30～A-31；B-10 随批量导出成为 A-32～A-34。

后续新功能的自动化缺口继续登记在本节。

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
| M-12 | 模型实验室 · 兼容性体检 | 桌面应用 → 实验室 → 选已安装变体 → 运行兼容性测试 | 日志逐条列出平台 / 安装记录 / 文件 / GGUF 头部 / 量化 / 内存 / 后端 / 推理运行时；历史新增一条「文件体检 · 失败」，失败原因说明缺运行时；所有推理指标为 `—` | 待人工 |
| M-12b | 模型实验室 · 推理测试 | 同上，切到「推理测试」→ 选音频 → 运行 | 立即失败并返回 `Missing runtime dependency`；进度不冒进到 100%；历史不新增记录 | 待人工 |
| M-23 | 实验室 · Qwen3-4B 真实推理 | 模型中心下载 Qwen3-4B（2.33 GiB，需先装好 llama.cpp）→ 实验室选 Qwen3-4B · CPU · 推理测试 → 填一句日语 → 运行 | 徽章显示「真实推理」；日志出现加载 / 首个 token / 峰值内存四行；译文为简体中文；历史里新增一条 `engine` 记录；期间界面不卡死（推理在后台线程） | 待人工 |
| M-22 | 下载源切换 | 模型中心切到「国内镜像」→ 下载一个已核对 SHA-256 的变体；再切回官方源 | 镜像下真实落盘且校验通过；界面显示的来源与设置一致；重启后选择保留；官方源不联网时失败会报真实网络错误而不是悄悄换成镜像 | 待人工 |
| M-21 | 基础运行环境 · 一键安装 | 设置 → 基础运行环境 → 「一键安装」 | 进度按真实字节增长；完成后显示「已安装」、版本 `b12843`、占用与安装目录；再次打开应用仍是已安装；「移除」后目录消失且回到「未安装」；断网时显示真实失败原因，`runtimes/llama-cpp/*.part` 保留以便继续 | 待人工 |
| M-20 | 字幕导出 · 批量目录 | 编辑器 → 导出字幕 → 切到「同一目录」→ 选择目录 → 填前缀（如 `EP01`）→ 导出 | 目录里出现 `EP01.japanese.srt` 等文件，内容与预览一致；同名文件已存在时先提示列出文件名，点「覆盖并导出」才写入；「取消」不动任何文件；前缀含 `/` 时输入框下方变红且导出按钮禁用 | 待人工 |
| M-19 | 字幕导出 · 原生保存 | 编辑器 → 导出字幕 → 选一种变体 → 导出 | 弹系统保存对话框（默认名 `japanese.srt` 等）；选中位置后文件写入且内容与预览一致；取消不写文件、弹窗不关；toast 区分「已保存」与「已下载」 | 待人工 |
| M-18 | 测试历史持久化 | 做一次体检 → 退出重开 → 打开历史 → 清空 → 再重开 | 记录重启后仍在；清空后重启不再出现；「导出全部」的 JSON 含 `dataSource: "inspection"` | 待人工 |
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
