# macOS v0.1 验收状态

日期：2026-12-02。范围：macOS arm64（Apple M2 Pro / macOS 27.2.1）。Windows / Linux 不在本轮范围。

结论：**技术验证完成，人工验收未开始。** 依赖、识别、翻译、分离的推理路径与打包都已验证；界面走查、分离开关对比、打包版启动、模型安装记录与 large-v3 识别仍需人执行。

## 1. 已验证

| 项目 | 证据 |
| --- | --- |
| 识别走 GPU（Metal） | 同一真实样本 encode：默认 Metal 793.8 ms，`-ng` 8,493.1 ms（快 10.7 倍）；whisper-cli 1.9.5 默认启用 Metal |
| 翻译走 GPU | `-ngl 99` 把 37/37 层放到 MTL0；prompt 489.0 vs 82.5 tok/s、生成 47.3 vs 26.0 tok/s；首批 8 条 8/8 解析，1.98 s vs 5.23 s |
| AI 分离走 CoreML | `htdemucs.ort` 39.4 s（CPU 32.4 s，debug 首次 106 s） |
| 权重来源可核对 | turbo `39422170…fa7e2`（574,041,195 B）、large-v3 `d75795ec…98ad1`（1,081,140,203 B）、Qwen3-4B `7485fe6f…4fdf5`，均本地下载后 `shasum -a 256` 实测 |
| 最低验证 | `npx tsc -b` 0；`npm test` 8 檔 / 56 passed；`npm run build` 347.02 kB（gzip 109.00 kB）；`cargo test --lib` 83 passed / 4 ignored；`cargo build --lib` 0 warning |
| 打包 | `npm run tauri:build` 退出码 0：`.app` 24.30 MiB、`.dmg` 10.55 MiB |
| 打包不带额外动态库 | ONNX Runtime 静态链接（调试产物有 `t _OrtGetApiBase`，发布二进制 `otool -L` 无 onnxruntime / `@rpath` 依赖，App 内无 `libonnxruntime*.dylib`、无 `Contents/Frameworks`），故 `tauri.conf.json` 不需要 `resources` |

## 2. 尚未验证

| 项目 | 为什么没验 | 谁来做 |
| --- | --- | --- |
| 界面人工走查：导入 → 识别 → 翻译 → 校对（含取消）→ 导出 | 需要真实点击窗口，代理不操作用户桌面 | 人工 |
| 人声加强 / AI 分离的真实影片开关对比 | 同上；目前只有分离单次耗时，没有「开 / 关」同片对比 | 人工 |
| 打包版 `.app` 实际启动 | 只验证了构建与依赖静态链接；未签名、未公证 | 人工 |
| `model_files` 安装记录 | 数据库 0 笔；`~/KoeSubData/models/` 是两份完整的 `.part`，需在模型页点一次下载走 `Fetch::AlreadyComplete`（只重算 SHA-256、不重传） | 人工（点一下） |
| large-v3 实际识别 | 只实测了权重完整性与 digest | 人工（走查时换模型） |

补充：分离阶段不能中途取消；每次分离会拉取一份小 manifest，离线时即使模型已缓存也会失败。这是已知限制，不是本轮缺口。

## 3. 打开打包版

```bash
open "src-tauri/target/release/bundle/macos/KoeSub Studio.app"
```

Gatekeeper 拦截时右键 → 打开。走查顺序：设置页确认 FFmpeg / llama.cpp 已安装 → 模型页点 turbo 与 Qwen3-4B 下载（建立安装记录）→ 工作台导入一段日语影片 → 识别 → 翻译 → 校对 → 导出；想顺手验分离就打开「AI 人声分离」。

## 4. 环境依赖

| 依赖 | 状态 |
| --- | --- |
| Vulkan（有显卡的 PC） | 不需要应用下载：`vulkan-1.dll` 由显卡驱动提供，应用只负责识别并选用 Vulkan 构建 |
| CUDA | 目前不提供：目录里没有 CUDA pin，未量测的两个包（bin + cudart）没有加入资产；PC 走 CUDA 需先下载量测、加 pin，再由 Windows 实机验证 |
| ONNX Runtime（AI 分离） | macOS 已静态链接，无需额外下载；Windows 的 DirectML 支持尚未接入 |
