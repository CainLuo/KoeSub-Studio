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

1. 模型中心当前为「模拟下载」，不会写入磁盘；确认真实下载器将在 Phase 2 替换。
2. 实验室跑一次兼容性和一次推理，确认 Mock 标注清晰、失败可理解。
3. 校对中心确认/无法辨认/批量确认的交互。
4. 编辑器拆分/合并/撤销/导出，以及导出的 SRT 在播放器中的显示。
5. 设置项刷新后是否保持。
6. 设置页不应再出现 API Base URL / API Key / 远程端点；模型中心只应有本地模型条目。
