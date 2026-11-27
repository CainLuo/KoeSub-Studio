# DATA FLOW

本文件描述 Phase 1 的实际数据流，以及未来接入 Rust 后的目标形态。

## 1. 顶层数据流

```text
用户操作
  → React 事件处理器 / hook
    → zustand action（校验、快照、状态更新）
      → 选择器订阅的组件重渲染
        → UI 反馈（Toast / 进度 / 徽章）

跨进程（Tauri）
  → services/desktopBridge（仅 get_build_info）
```

Phase 1 没有数据库，没有文件写入（除浏览器下载），没有网络请求。

## 2. 模型安装

```text
ModelCard / ModelDetailModal
  → modelStore.startDownload(modelId, variantId)
      ├─ 标记 downloadState = "downloading", progress = 0
      ├─ setInterval 每 200ms 增加进度（模拟限速）
      ├─ 到 100%：downloadState = "verifying" → installed = true
      └─ error / cancel：清理 interval，恢复 idle 或 failed
  → Sidebar 存储占用、Dashboard 统计同步更新
```

暂停保留 `progress`；续传从断点继续；取消保留部分进度但 `installed` 仍为 false。

## 3. 模型测试

```text
ModelLabPage
  → 选择模型/量化/运行时/设备/音频
  → useLabRunner.start(request)
      ├─ 新 AbortController
      ├─ mockLabService.runMockLabTest
      │    ├─ 阶段：环境 → 运行时 → 文件 → 引擎 → 加载 → （推理）→ 汇总
      │    ├─ onProgress → LabResultPanel 进度条
      │    ├─ onLog → 日志数组 → 自动滚动
      │    └─ 返回 TestRun（passed / failed / errorSummary）
      ├─ 成功或失败：modelStore.addTestRun(run)
      └─ 取消：不保存，状态回到 cancelled
  → HistoryPanel 展示，支持单条/全部 JSON 导出
```

`TestRun.metrics` 中不可得的指标保持 `null`；UI 显示 `—`。

## 4. 原文校对

```text
ReviewPage
  ├─ 队列筛选（待校对/无法辨认/已确认/已忽略/全部）
  ├─ 选择字幕 → activeCueId
  │    ├─ 虚拟播放器与波形（当前字幕 ± padding）
  │    ├─ AsrCompare：候选文本差异高亮、空识别、置信度缺失提示
  │    └─ 日语原文编辑草稿（本地 state）
  ├─ 确认：draft 与 store 比较 → updateCue → setCueStatus("confirmed")
  │    └─ 自动跳到下一条 needs_review
  ├─ 无法辨认：setCueStatus("unintelligible")
  ├─ 忽略：setCueStatus("rejected")
  └─ 批量确认：confirmPendingCues（可撤销）
```

`cueEditLog` 记录字段级前后值，仅用于展示，不参与撤销。

## 5. 字幕编辑

```text
EditorPage
  ├─ CueRow：本地草稿 → 失焦提交 → projectStore.updateCue
  │    ├─ 文本变更 → cueEditLog
  │    └─ 时间码解析失败 → 回退显示 store 值
  ├─ 拆分：播放头必须在字幕内部（>200ms）
  │    ├─ 文本按字符比例切分
  │    ├─ 第二条 status = needs_review
  │    └─ ASR 候选同步切分
  ├─ 合并：与下一条合并，endMs 取后者，issues 去重
  ├─ 插入/删除：重排 order
  ├─ 撤销/重做：past/future 快照
  └─ 导出：buildSrt（跳过空变体）→ Blob 下载
```

## 6. 质量检查

`analyzeSubtitleQuality(cues)` 每次 cues 变化时由 `useMemo` 重算：

- 结束 ≤ 开始 → error
- < 0.7s → warn；> 6s → warn
- 日语为空 → error；中文为空 → warn
- 日语 > 42 字 → warn
- 与下一条重叠 → error

结果同时用于编辑器侧栏、导出弹窗与顶栏徽章。

## 7. 设置持久化

```text
SettingsPage → updateSettings(patch)
  → appStore.set
    → zustand persist 写入 localStorage["koesub.app"]
      → 刷新后恢复 settings
App.tsx 监听 settings
  → documentElement.dataset.theme / density
  → --motion-scale
```

## 8. 目标形态（Phase 2+）

```text
UI → services/*.ts → invoke(command)
  → Rust command（薄层：参数校验、调用领域模块）
    → domain module（device / model / audio / asr / alignment / translate）
      → SQLite / 文件系统 / sidecar
  ← 结构化 Result（含 error code 与 context）
  ← Tauri event（进度、日志）→ store → UI
```

原则：Rust command 只做协议与校验，业务逻辑进入独立模块；前端只消费结构化结果，不自造成功状态。
