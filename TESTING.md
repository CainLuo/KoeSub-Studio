# TESTING — 测试清单

> 更新时间：2026-12-03
> 手工验收人：项目所有者
>
> 分工：**本文件是清单**——测什么、怎么测、由谁测（自动化 / 人工）。
> **`TEST_REPORT.md` 是结果**——最近一次实际跑了什么、输出是什么。

## 0. 怎么跑

| 目的 | 命令 | 说明 |
| --- | --- | --- |
| Rust 全部单元/命令层测试 | `cd src-tauri && cargo test --lib` | 18 个模块、92 个测试（88 跑到，4 个 `#[ignore]` 需真实网络） |
| 需要外部网络的 Rust 测试 | `cd src-tauri && cargo test --lib -- --ignored` | 从 Hugging Face 真实下载模型 / 归档（用时较长） |
| 发布配置能否编译（不含 dev-dependencies） | `cd src-tauri && cargo build --lib` | 泛型命令、能力声明、插件注册 |
| TypeScript 严格类型 | `npx tsc -b` | 0 错误才算通过 |
| 前端生产构建 | `npm run build` | `tsc -b && vite build` |
| 前端单元测试（纯逻辑 / store / 服务契约） | `npm test` | Vitest + jsdom，15 个文件 90 个测试 |
| 前端覆盖率 | `npm run test:coverage` | `@vitest/coverage-v8`；只统计被测试导入的模块 |
| 组件 / UI 测试 | `npm test` | Testing Library + jsdom，5 个页面/面板（`*.test.tsx`） |
| 桌面壳 | `npm run tauri:dev` | 人工验收的唯一入口；日志在终端 |
| 浏览器 UI 走查 | `npm run dev` | 不能验证任何桌面能力（数据库、文件选择、下载） |

CI（GitHub Actions，本机未跑过，写好后由 GitHub 执行）：

- `.github/workflows/ci.yml`：`macos-latest` + `windows-latest` 矩阵，跑 `npm ci`、`npm test`、`npm run build`、`cargo test --lib`、`cargo build --lib`。
- `.github/workflows/build.yml`：手工触发或 `v*` 标签触发，macOS 产出 `.dmg`、Windows 产出 NSIS `.exe` 安装包（未签名）。

## 1. 自动化清单（A）

### 1.1 Rust（`cargo test --lib`）

| ID | 模块 | 覆盖点 |
| --- | --- | --- |
| A-01 | `db` | `SCHEMA_VERSION` 等于最后一个迁移号 |
| A-02 | `db` | 迁移幂等：重复 `migrate` 只记录一次 |
| A-03 | `db` | 删除项目级联删除字幕 |
| A-04 | `db` | 迁移 v2 保留已有测试记录 |
| A-05 | `db::projects` | 字段往返（含 JSON 列）、`cue_count` / `review_count` 时间戳、运行中 → 失败 → 取消可区分 |
| A-06 | `db::cues` | 整表替换、删除上次运行遗留行、顺序与双语列往返 |
| A-07 | `db::model_files` | 重复 upsert 不重复行且保留安装时间；按变体删除 |
| A-08 | `db::settings` | 同 key 覆盖写；未知 key 返回 `None` 而不是默认值 |
| A-09 | `db::runtimes` | 重复 upsert 不增行；`find` / `delete` 只影响一个组件 |
| A-10 | `project_commands` | 建项目 → 列表字段真实；存 cues 刷新 `cue_count`；较短列表删除被丢弃行；无字幕项目返回空列表 |
| A-11 | `settings_commands` | 设置 JSON 经命令往返一致；未保存过返回 `null` |
| A-12 | `downloads` | 完整下载 + 校验 + 原子移动、断点续传、服务器忽略 Range、校验失败清理、取消保留 `.part`；3 个真实网络测试标记 `#[ignore]` |
| A-13 | `model_commands` | 文件名越界拒绝、多文件变体拒绝、默认目录绝对路径、大小格式化、取消即暂停、只删自己装的文件、校验失败无残留 |
| A-14 | `runtime_commands` | 一键安装（tar.gz 摊平 + `0o755`、zip 无包装目录、缺二进制拒绝、路径越界拒绝、摘要不符、取消保留）；whisper-cli 只检测不受管；视图仅在二进制仍在时为「已安装」 |
| A-15 | `runtimes` | 每个文件都有 64 位摘要与体积；两个来源指向同一资产；来源名解析；macOS 装 Metal 构建；Windows 同时有 Vulkan 与 CPU 构建；只有 CPU 构建的平台仍安装；无构建的平台如实报错；Windows 期望 `.exe`；FFmpeg 每平台两个裸可执行文件；本机解析到自己平台的构建 |
| A-16 | `gpu` | 显卡名识别与占位符排除；有卡 → Vulkan、无卡 → CPU；macOS 恒为 Metal；本机解析为 Metal（仅在 macOS 编译） |
| A-17 | `asr` | 毫秒偏移解析与文本 trim、空段丢弃、空转录不是错误、时间轴倒退拒绝、非 JSON 报错、进度百分比、声道数隔离链、未知声道按立体声、错误日志末几行 |
| A-18 | `llama` | think 块移除并报告；普通答案原样保留 |
| A-19 | `translation` | JSON 数组解析、代码围栏与前导文本、条数不符拒绝、非 JSON 报错、提示词每行只出现一次 |
| A-20 | `separation` | 缓存文件名符合库约定；manifest 跟随下载源 |
| A-21 | `export_commands` | 写入字节完全一致、BOM 仅在内容里出现、缺目录报错不创建、整批写入、同名需确认、`../x.srt` 拒绝、重名与不存在目录不写任何文件、空批次拒绝 |
| A-22 | `media` | 文件 / 目录 / 缺失 / 空路径四种回答 |

### 1.2 前端（`npm test`）

| ID | 文件 | 覆盖点 |
| --- | --- | --- |
| A-23 | `src/lib/format.test.ts` | `formatBytes`（0/负数/NaN、单位与位数）、`truncateMiddle`、SRT 时间码往返、`parseTimecode` 拒绝非法输入、`clamp` |
| A-24 | `src/domain/srt.test.ts` | 跳过空行且编号连续、只输出所选语言、双语拼接不留空行、BOM 仅在要求时写入、文件名模板 |
| A-25 | `src/domain/downloadSource.test.ts` | 官方源不改写地址；Hugging Face 映射到 `hf-mirror.com`；未知地址原样返回 |
| A-26 | `src/store/appStore.test.ts` | 读出值合并到默认值之上并删旧键、读失败保留默认值并报原因、连改 300 ms 合并为一次写入、写失败提示「只在本次运行有效」、后续成功清除错误 |
| A-27 | `src/store/modelStore.test.ts` | 浏览器预览报不可用、只标记真实安装的变体、`sha256: null` 在调用后端前拒绝、镜像 URL + 摘要不变、取消不抛错、失败标记并抛出、卸载后重读、镜像重试切换来源 |
| A-28 | `src/store/projectStore.test.ts` | 读项目列表、浏览器预览报不可用、导入项目置顶、切换项目后忽略迟到的 cues、连改 400 ms 合并为一次写入、写失败保留编辑并报原因、浏览器拒绝识别、识别后刷新并清除进度 |
| A-29 | `src/store/runtimeStore.test.ts` | 浏览器报不可用、读取目录状态、读取失败保留原因、进度事件 + 采用安装结果、官方失败后才提供镜像、取消不提供镜像、镜像重试保存来源、取消显示为可继续、移除回到未安装、移除失败保留原因 |
| A-30 | `src/services/runtimeService.test.ts` | 浏览器抛 `RuntimeServiceUnavailableError`；`install_runtime` 传 `componentId` / `source`；镜像来源真实传递；取消与失败可区分；取消 / 移除命令；进度事件名 |
| A-31 | `src/services/exportService.test.ts` | 浏览器预览逐个下载、桌面弹 `save()` 并写文件、取消不写文件、后端写失败不报「已保存」 |
| A-32 | `src/services/unavailable.test.ts` | 文件选择、媒体探测、模型文件列表、项目列表各抛自己的不可用错误，不伪造结果 |

### 1.3 组件 / UI（`npm test`，`*.test.tsx`）

| ID | 页面 | 覆盖点 |
| --- | --- | --- |
| A-33 | `HomePage` | 识别环境就绪显示版本与模型；缺 whisper-cli 显示未就绪 + 安装命令 + 模型链接；项目行显示字幕数与「查看字幕」；运行中「停止」调用 `cancel` |
| A-34 | `ModelCenterPage` | 已安装变体给「删除模型文件」；`sha256: null` 下载禁用并说明；浏览器预览禁用下载且不改标题 |
| A-35 | `RuntimesPanel` | 已安装 / 文件缺失的徽章与按钮；无预编译包禁用；不可用原因显示；一键安装传来源并采用结果 |
| A-36 | `NewProjectModal` | 选择文件前「导入」禁用；文件缺失 / 是目录时报错且不建项目；成功时写入真实路径并在写库后关闭 |
| A-37 | `SettingsPage` | 主题写入设置而不只是按钮状态；开关翻转设置；开启 AI 分离且模型缺失时提示 |

### 1.4 待补自动化（B）

| ID | 缺口 | 原因 / 下一步 |
| --- | --- | --- |
| B-01 | 纯服务层 `asrService` / `translationService` / `modelService` / `projectService` / `mediaService` / `dialogService` / `settingsService` / `desktopBridge` | 多数只剩 `invoke` 转发；它们的行为由 A-27～A-32、A-10、A-14 从 store / 命令层覆盖。要单独测只能在 jsdom 里断言 `invoke` 参数，收益低 |
| B-02 | 真实 whisper.cpp / llama.cpp 进程层（`asr.rs` 的启动、参数、取消，`llama.rs` 的端口与超时） | 需要真实二进制与模型；`#[ignore]` 网络测试只覆盖下载。真实识别在 M-23 / M-25 人工记录 |
| B-03 | Windows 实机执行 | 没有任何 Windows 机器；`ci.yml` 的 `windows-latest` 会首次实跑 `cargo test --lib` 与 `cargo build --lib`，结果以 GitHub 为准，本仓库不能预先声称通过 |
| B-04 | macOS WebView 的端到端自动化 | tauri-driver 只支持 Windows / Linux，macOS 的 WKWebView 没有 WebDriver。macOS 只能 jsdom 组件测试 + 人工走查 |
| B-05 | Rust 行覆盖率 | 未安装 `cargo-llvm-cov`；只记录前端覆盖率。需要时 `cargo install cargo-llvm-cov` 后运行，不进 CI 以免拖慢矩阵 |
| B-06 | 打包产物启动 | `build.yml` 只产出未签名 `.dmg` / `.exe`，能否启动要人工打开 |

## 2. 需人工验收清单（M）

这些需要真实桌面窗口、外部网络或真实推理引擎；自动化无法替代。在结果列填「通过 / 不通过 + 现象」，并把细节补到 `TEST_REPORT.md`。

| ID | 场景 | 步骤 | 期望 | 结果 |
| --- | --- | --- | --- | --- |
| M-01 | 应用启动 | `npm run tauri:dev`，逐个点开工作台 / 项目 / 模型 / 设置 | 无红屏、无未捕获错误 | 待人工 |
| M-02 | 原生文件选择 · 选中 | 项目页 → 新建项目 → 选择文件 | 弹系统对话框，选中后路径写入只读框并推断标题 | 待人工 |
| M-03 | 原生文件选择 · 取消 | 同上，在对话框里点取消 | 弹窗不关闭，已选路径不变，不写库 | 待人工 |
| M-04 | 原生文件选择 · 路径失效 | 选中文件后在 Finder 里删除/改名，再提交 | 表单内显示「这个路径上没有文件…」，不创建项目 | 待人工 |
| M-05 | 模型下载 · 真实网络 | 模型中心 → Whisper turbo（547 MB）或 large-v3（1.03 GB）→ 下载 | 进度按真实字节增长；日志出现 `model installed`；目录里出现 `.gguf`，无 `.part` | 待人工 |
| M-06 | 模型下载 · 取消即暂停 | 下载中按「取消」 | 显示「已暂停」，**不**出现「上次下载失败」；再次点击从已下载处继续 | 待人工 |
| M-07 | 模型下载 · 重启后状态 | 下载完成后退出并重开应用 | 变体显示「已安装」，占用空间与设置页统计一致 | 待人工 |
| M-08 | 删除模型文件 | 卡片/详情 → 删除模型文件 | 文件从磁盘消失，界面回到「未安装」，共享运行时不受影响 | 待人工 |
| M-09 | 设置持久化 · 桌面 | 改主题 / 密度 / 模型目录 → 退出重开 | 都保留；日志无写库错误 | 待人工 |
| M-10 | 设置持久化 · 浏览器 | `npm run dev` 改主题 → 刷新 | 保留（浏览器存 localStorage，不写数据库） | 待人工 |
| M-11 | 基础运行环境 · 一键安装 | 设置 → 基础运行环境 → 「一键安装」 | 进度按真实字节增长；完成后「已安装」、版本 `b12843`；再次打开仍是已安装；「移除」后回到未安装；断网显示真实原因，`.part` 保留 | 待人工 |
| M-12 | 下载源切换 | 切到「国内镜像」下载一个变体，再切回官方源 | 镜像下真实落盘且校验通过；界面来源与设置一致；官方源失败报真实网络错误，不悄悄换源 | 待人工 |
| M-13 | 真实识别 · 导入视频 | 导入一个日语视频 → 开始识别 | 进度从提取到识别；结束后项目页有字幕；`ps` 里可见 `whisper-cli`（不带 `-ng`） | 待人工 |
| M-14 | 真实识别 · 取消 | 识别中按「停止」 | `whisper-cli` 退出；项目回到空闲而不是失败；不写入半批字幕 | 待人工 |
| M-15 | AI 人声分离 A/B | 同一片段开关「AI 人声分离」各识别一次 | 开启时日志出现 Demucs 分离且只喂 vocals；关闭时跳过；两者都不伪造结果 | 待人工 |
| M-16 | 本地翻译 | 项目页 → 翻译整项目 | 日志里 `llama-server` 带 `-ngl 99`；译文非空、只写一条记录；取消后剩余批次不再写入 | 待人工 |
| M-17 | 原文校对 | 编辑一条原文或译文 → 等 400 ms → 重启 | 修改已写库；`cues.chinese` / `status` 与界面一致 | 待人工 |
| M-18 | 字幕导出 · 原生保存 | 导出字幕 → 选一种变体 → 导出 | 弹系统保存对话框（默认名如 `japanese.srt`）；写入内容与预览一致；取消不写文件 | 待人工 |
| M-19 | 字幕导出 · 批量目录 | 导出字幕 → 「同一目录」→ 选目录 → 填前缀 → 导出 | 目录里出现 `EP01.japanese.srt` 等；同名先列出并按确认覆盖；`/` 前缀禁用导出 | 待人工 |
| M-20 | 打包产物 | `npm run tauri:build` → 打开 `.app` / `.dmg` | 启动正常；数据库在 `Application Support`；未签名需右键 → 打开 | 待人工 |
| M-21 | Windows / Linux 实机 | 在对应系统启动、检测设备、下载、识别、翻译、导出 | 与 macOS 行为一致；`llama-server.exe` 能启动 | 待人工（无机器；CI 只编译与跑单元测试） |

## 3. 为什么有些东西测不了

- **真实窗口输入**：系统文件对话框、原生菜单、窗口按钮需要操作系统级输入；本项目不做合成输入（会接管用户的鼠标键盘）。M-02～M-04 只能人工。
- **真实引擎**：`whisper-cli` / `llama-server` / HTDemucs 需要真实二进制、权重与音频；任何指标与测试记录都不能伪造（`AGENTS.md` §3.1）。真实结果走 M-13～M-16。
- **Windows**：本机只有 macOS；Windows 上的编译、测试与启动由 `ci.yml` / `build.yml` 在 `windows-latest` 上首次执行，结果以 CI 日志为准，本机不能预先声称通过。
- **macOS UI 自动化**：tauri-driver 不支持 macOS WebView；macOS 的界面验证 = jsdom 组件测试（A-33～A-37）+ 人工走查（M-01～M-20）。

## 4. 新增功能的测试约定

1. 新功能先问：能不能用 `cargo test --lib`、现有 store 测试或 jsdom 组件测试断言？能就补成 A 项，禁止留「需要人工点一下」当借口。
2. 断言要落在真实产物上：磁盘上的文件、SQLite 行、命令返回值、事件状态字符串——不是「函数被调用了」。
3. 确实只能人工的，写成 M 项：给出**可复现步骤 + 期望现象**，不要写「测试一下下载」。
4. 每完成一个功能：更新本文件的 A/B/M 表 + `TEST_REPORT.md` 的结果，二者不允许互相矛盾。
