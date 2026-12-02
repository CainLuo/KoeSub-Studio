# KoeSub Studio
# 跨平台 AI 日语双语字幕工作站 — 产品与开发规格（修订版）

> **2026-11-30 范围收敛（优先于以下全部章节）**：产品已收敛为单一链路——导入视频 → FFmpeg 提取音频并加强人声（可关，可选 HTDemucs AI 分离）→ 本机 whisper.cpp 识别日语 → 本机 Qwen3-4B 翻译 → 人工校对 → 导出日中双语字幕。
> 模型实验室、多模型交叉识别、强制对齐、VAD、仪表盘、硬件检测与演示数据**不在当前范围内**，相关代码已删除。原文校对、本地自动翻译与日中双语字幕**在范围内**：识别后校对日语原文，用本机 llama.cpp + Qwen3-4B 翻译，人工修改后导出日语 / 中文 / 双语 SRT。
> 当前实现与验证结果以 `AGENTS.md`、`README.md`、`TASKS.md`、`TEST_REPORT.md` 为准；下文保留为历史产品设想与长期候选。

> 本文保留原始规格的产品目标、章节结构、模型候选、平台范围和开发阶段。此次修订重点消除 Mock 数据/虚假功能与本地模型架构的冲突，并增加强制代码质量、阶段记录和中断恢复规范。新增第 24 章为强制规范；若旧章节仍存在与之冲突的措辞，以第 24 章为准并应在实现前同步清理。

# KoeSub Studio
# 跨平台 AI 日语双语字幕工作站 — 产品与开发规格

> 项目代号：KoeSub Studio  
> 项目类型：跨平台桌面 AI 字幕应用  
> 开发工具：OpenCode  
> 桌面框架：Tauri 2  
> 前端：React + TypeScript  
> 核心后端：Rust  
> 最低 macOS：macOS 15  
> 最低 Windows：Windows 10  
> CPU 架构：Apple Silicon ARM64、Windows x64、Windows ARM64  
> 核心目标：高精度日语原文识别、人工辅助校对、中文翻译、精确时间轴、双语 SRT 输出。

---

# 1. 项目目标

开发一个完整的跨平台桌面 App，将视频音频处理、AI 日语识别、多模型交叉识别、日语原文校对、Forced Alignment、中文翻译、字幕编辑和双语字幕输出集成到一个应用中。

用户不应该需要分别打开 EasyWhisper、JavDex、Subtitle Edit、Python 脚本或其他工具才能完成完整字幕工作流。

应用必须提供完整的图形化界面。

**非常重要：开发顺序必须 UI 优先。**

不允许先花大量时间在命令行中独立验证所有模型，再开始开发 UI。

正确顺序：

1. 首先完成应用 UI、导航、页面结构和整体交互。
2. 建立模型管理中心。
3. 在 UI 中选择模型、下载模型、选择推理后端。
4. 在 UI 中执行模型兼容性测试和性能测试。
5. 将测试通过的模型接入正式工作流。
6. 最后逐步实现完整字幕生产流程。

模型测试必须是应用本身的正式功能，而不是开发人员额外使用的命令行工具。

## 1.1 核心功能

1. 导入视频或音频文件。
2. 自动检测视频音轨。
3. 允许选择指定音轨。
4. FFmpeg 音频提取和标准化。
5. Silero VAD 语音检测。
6. 智能音频切片。
7. 多个 ASR 模型独立识别日语。
8. 模型结果差异比较。
9. 自动发现疑似漏句、错词、重复和异常识别。
10. 日语原文人工校对。
11. Forced Alignment 重新生成时间轴。
12. 本地语言模型上下文中文翻译。
13. 日中双语字幕编辑。
14. 自动生成 SRT。
15. 字幕质量检查。
16. 项目管理和断点恢复。
17. 模型管理和运行环境检测。
18. 内置模型测试实验室。

## 1.2 核心质量原则

日语原文准确性 > 时间轴准确性 > 中文翻译质量 > 处理速度。

不允许为了提高处理速度而：

- 随意删除短语音。
- 缩短上下文。
- 跳过模型差异比较。
- 忽略识别异常。
- 让 本地语言模型凭空补写对白。
- 未经校对直接把 ASR 结果当成最终原文。
- 沿用未经检查的 ASR 时间戳作为最终字幕时间轴。

---

# 2. 平台支持范围

本项目明确不支持 Intel Mac。

## 2.1 macOS

最低要求：

- macOS 15。
- Apple Silicon ARM64。
- 支持 M1、M2、M3、M4 及后续 Apple Silicon 芯片。
- 优先优化 Metal。
- 可以使用 CPU 回退。

重点测试设备：

MacBook Pro M2 Pro，16GB 统一内存。

要求：

- 原生 ARM64。
- 不依赖 Rosetta。
- 优先使用 Apple Silicon 优化后的推理引擎。
- 支持 Metal 的模型优先使用 Metal。
- 不支持 Metal 的模型允许 CPU 推理。
- 支持根据统一内存动态控制模型加载。

可选推理技术：

- Metal。
- MLX。
- whisper.cpp。
- llama.cpp。
- PyTorch MPS。
- ONNX Runtime CoreML（仅在适配性验证通过后启用）。

注意：

MLX 只作为 macOS Apple Silicon 专用后端，不得作为整个应用的通用推理层。

## 2.2 Windows x64

最低要求：

- Windows 10。
- Windows 10 22H2 作为主要测试目标。
- Windows 11 同样支持。
- x86_64 原生应用。
- 支持 CPU 推理。
- 根据 GPU 和驱动支持可选 GPU 加速。

重点测试设备：

- AMD Ryzen 5 7500F。
- AMD Radeon RX 7700 XT 12GB。
- 32GB DDR5。

要求：

- CPU 模式必须可以完成全部核心流程。
- GPU 不可用时自动回退 CPU。
- 不允许假设 AMD GPU 可以运行 CUDA。
- Vulkan、DirectML、ROCm 等后端必须独立检测。
- GPU 运行失败不能导致整个应用崩溃。

## 2.3 Windows ARM64

正式纳入支持范围。

目标设备：

- Snapdragon X 系列。
- Snapdragon X Plus。
- Snapdragon X Elite。
- 未来 Windows ARM64 处理器。

要求：

- 原生 ARM64 桌面程序。
- 原生 ARM64 Rust Backend。
- 优先使用原生 ARM64 推理引擎。
- 模型和推理库必须具有 ARM64 兼容版本。
- 不能把 x64 模拟运行当成原生 ARM64 支持。
- 不支持某个模型时，必须在 UI 明确显示原因。

最低系统要求仍为 Windows 10。

但是：

Windows ARM64 上的不同推理后端可能具有更高的系统要求。

如果某个 GPU/NPU 后端只能在 Windows 11 使用，可以将该后端标记为 Windows 11 专属，但不得因此取消 Windows 10 CPU 支持。

## 2.4 平台矩阵

| 平台 | 最低系统 | 架构 | 要求 |
|---|---|---|---|
| macOS | 15 | ARM64 | 正式支持 |
| macOS Intel | 不支持 | x64 | 不提供安装包 |
| Windows | 10 | x64 | 正式支持 |
| Windows | 10 | ARM64 | 正式支持 App，模型按兼容性支持 |

应用安装包必须分别构建：

```text
KoeSub-Studio-macos-arm64.dmg
KoeSub-Studio-windows-x64.exe
KoeSub-Studio-windows-arm64.exe
```

不提供 macOS Intel 安装包。

---

# 3. 技术栈

| 层级 | 技术 | 主要职责 |
|---|---|---|
| 桌面框架 | Tauri 2 | 窗口、桌面集成 |
| 后端 | Rust | 核心业务、任务调度 |
| 前端 | React | UI |
| 类型系统 | TypeScript | 前后端类型安全 |
| 构建 | Vite | 前端构建 |
| 样式 | Tailwind CSS | UI |
| 图标 | Lucide | 图标 |
| 音视频 | FFmpeg | 音轨提取和处理 |
| VAD | Silero VAD | 语音检测 |
| ASR | 可插拔模型引擎 | 日语识别 |
| 对齐 | 可插拔引擎 | Forced Alignment |
| 本地文本模型 | llama.cpp + Qwen3-4B GGUF | 日中字幕翻译（不连接远程服务） |
| 数据库 | SQLite | 项目和任务数据 |
| 日志 | tracing | 运行日志 |
| 序列化 | JSON | 中间数据 |

禁止将完整 Python 环境直接打包到主程序。

模型推理必须通过独立 Engine Adapter 或 Worker 实现。

---

# 4. 总体架构

```text
KoeSub Studio
│
├── Frontend
│   ├── Dashboard
│   ├── Projects
│   ├── Subtitle Editor
│   ├── Review Center
│   ├── Model Center
│   ├── Model Test Lab
│   └── Settings
│
├── Rust Core
│   ├── Project Manager
│   ├── Task Scheduler
│   ├── Platform Detector
│   ├── Hardware Detector
│   ├── Model Registry
│   ├── Model Manager
│   ├── Audio Pipeline
│   ├── ASR Coordinator
│   ├── Transcript Comparator
│   ├── Alignment Coordinator
│   ├── Translation Coordinator
│   ├── Subtitle Generator
│   └── Quality Checker
│
├── Engine Adapters
│   ├── FFmpeg Adapter
│   ├── Silero VAD Adapter
│   ├── Whisper.cpp Adapter
│   ├── Local Text Model Adapter
│   ├── Qwen ASR Adapter
│   ├── Forced Aligner Adapter
│   └── Llama.cpp GGUF Adapter
│
├── Runtime Layer
│   ├── CPU
│   ├── Apple Metal
│   ├── Apple MLX
│   ├── Windows Vulkan
│   ├── Windows DirectML
│   ├── Windows ONNX Runtime
│   └── Windows ARM64 Runtime
│
└── Local Storage
    ├── Models
    ├── Projects
    ├── Cache
    ├── Database
    └── Logs
```

## 4.1 核心架构要求

UI 不得直接调用模型推理代码。

所有推理任务通过 Rust Core 调度。

模型引擎必须独立：

- 安装。
- 初始化。
- 测试。
- 运行。
- 卸载。
- 崩溃恢复。

一个模型引擎崩溃不能影响其他引擎和 UI。

## 4.2 Engine Adapter

ASR 接口示例：

```rust
pub trait AsrEngine {
    fn id(&self) -> &str;

    fn name(&self) -> &str;

    fn supported_languages(&self) -> Vec<String>;

    fn capabilities(&self) -> AsrCapabilities;

    async fn initialize(
        &self,
        config: AsrConfig
    ) -> Result<(), EngineError>;

    async fn transcribe(
        &self,
        request: AsrRequest
    ) -> Result<AsrResult, EngineError>;

    async fn shutdown(&self) -> Result<(), EngineError>;
}
```

实际实现应正确处理 Rust 异步生命周期。

必须统一返回：

- 模型 ID。
- 模型版本。
- 推理后端。
- 设备类型。
- 识别文本。
- 时间戳。
- 处理时间。
- 实际使用的参数。
- 错误信息。

不得伪造模型置信度。

模型不提供置信度时返回 null。

---

# 5. UI 优先开发规范

这是整个项目最重要的开发顺序约束。

OpenCode 必须先开发完整 UI 框架，再逐步接入模型。

## 5.1 第一阶段 UI 目标

首先实现：

- App 主窗口。
- 侧边导航。
- Dashboard。
- Projects 页面。
- Subtitle Editor 页面。
- Review Center 页面。
- Model Center 页面。
- Model Test Lab 页面。
- Settings 页面。

第一阶段允许先完成页面骨架和交互设计，但禁止使用 Mock Data 或 Mock Engine 冒充真实业务状态、模型、任务、测试结果或推理结果。尚未实现的功能必须显示明确的未实现状态。

但 UI 必须是真正可运行的页面，不能只是静态截图。

必须完成：

- 页面导航。
- 弹窗。
- 表格。
- 卡片。
- 进度条。
- 搜索和筛选。
- 状态标签。
- 页面之间的交互。
- 基础响应式布局。
- 暗色和浅色主题。
- 错误提示。
- 空状态。
- 加载状态。

## 5.2 UI 风格

设计目标：

现代、轻量、专业的桌面生产力软件。

参考方向：

- Linear。
- Raycast。
- Cursor。
- Visual Studio Code。

不要做成传统复杂的音频编辑软件风格。

要求：

- 暗色主题优先。
- 页面层次清晰。
- 重要操作明显。
- 低频设置隐藏在高级设置。
- 不要把几十个模型参数堆在首页。
- UI 不能因为后台任务而卡顿。

## 5.3 Dashboard

显示：

- 最近项目。
- 正在运行的任务。
- 待人工复核数量。
- 已完成字幕任务。
- 模型状态。
- 当前硬件信息。
- 最近处理记录。

## 5.4 Model Center

这是核心页面。

用户可以在这里：

- 浏览模型。
- 搜索模型。
- 按用途筛选模型。
- 查看模型介绍。
- 查看模型大小。
- 查看量化版本。
- 查看支持语言。
- 查看支持平台。
- 下载模型。
- 删除模型。
- 选择默认模型。
- 管理模型文件目录。
- 查看模型是否已安装。
- 查看模型是否已加载。
- 查看模型依赖。

模型分类：

```text
ASR
Forced Alignment
VAD
LLM
Translation
Other
```

模型详情必须显示：

```text
Model Name
Model Version
Model Architecture
Model Size
Quantization
Supported Languages
Supported OS
Supported CPU Architectures
Supported Runtime
Supported Devices
Memory Requirement
Download Source
License
Compatibility Status
```

不能将不同版本和量化方式混成同一个模型条目。

## 5.5 Model Test Lab

必须作为独立一级页面。

用户可以：

1. 选择 ASR 模型。
2. 选择模型版本。
3. 选择量化版本。
4. 选择推理后端。
5. 选择 CPU / GPU / NPU。
6. 选择测试音频。
7. 调整推理参数。
8. 开始测试。
9. 查看运行日志。
10. 查看测试结果。
11. 保存测试记录。
12. 比较不同模型的结果。

测试页面建议布局：

```text
┌────────────────────────────────────────────┐
│ Model Test Lab                              │
├────────────────────────────────────────────┤
│ Model                                       │
│ [ Qwen3-ASR-1.7B               ▼ ]           │
│                                            │
│ Quantization                               │
│ [ FP16                         ▼ ]           │
│                                            │
│ Runtime                                     │
│ [ CPU / Metal / Vulkan / ...  ▼ ]           │
│                                            │
│ Device                                      │
│ [ Auto                        ▼ ]           │
│                                            │
│ Test Audio                                 │
│ [ Select Audio File ]                      │
│                                            │
│ [ Run Compatibility Test ]                 │
├────────────────────────────────────────────┤
│ Compatibility                               │
│ Model Loading                               │
│ Inference                                   │
│ Memory Usage                                │
│ Processing Time                             │
│ Japanese Transcript                         │
│ Logs                                        │
└────────────────────────────────────────────┘
```

具体选项必须根据当前平台动态生成。

不支持的选项不能显示成可选择状态。

## 5.6 模型测试类型

必须至少提供：

### A. 兼容性测试

检查：

- 操作系统。
- CPU 架构。
- 模型格式。
- 运行时。
- 依赖。
- 模型能否加载。
- 是否存在缺失 DLL / dylib。
- GPU 是否可用。

### B. 推理测试

使用测试音频执行真实识别。

记录：

- 模型加载时间。
- 首次推理时间。
- 总推理时间。
- 实际处理音频时长。
- 实时率 RTF。
- 峰值内存。
- GPU 显存或统一内存占用。
- 实际使用的计算设备。

### C. 准确率测试

允许用户导入人工校对过的参考文本。

计算：

- CER。
- WER（适用时）。
- 漏句率。
- 重复率。

必须区分：

模型成功运行，不等于识别准确率高。

### D. 多模型对比

允许用户选取多个已安装模型，对同一音频进行测试。

结果可以并排比较。

默认串行加载模型，避免内存不足。

## 5.7 测试记录

每次测试必须保存：

- 测试时间。
- 操作系统。
- CPU 架构。
- CPU 型号。
- GPU 型号。
- 内存。
- 模型 ID。
- 模型版本。
- 量化方式。
- 推理后端。
- 模型参数。
- 测试音频。
- 推理时间。
- 内存占用。
- 识别结果。
- 错误日志。

允许导出测试报告 JSON。

---

# 6. 模型与推理框架支持矩阵

模型支持不能只根据模型名称判断。

必须区分：

1. 模型架构支持。
2. 模型格式支持。
3. 推理框架支持。
4. 操作系统支持。
5. CPU 架构支持。
6. GPU 后端支持。

## 6.1 第一批模型

### Kotoba Whisper v2.2

用途：

- 日语 ASR。
- 交叉识别。
- 日语识别基线。

候选推理框架：

- whisper.cpp。
- 其他兼容实现。

重点验证：

- 模型文件格式。
- GGUF 转换版本。
- macOS Metal。
- Windows x64 CPU。
- Windows x64 Vulkan。
- Windows ARM64 CPU。

不能假设原始 PyTorch 权重可以直接用于 whisper.cpp。

### Qwen3-ASR-1.7B

用途：

- 日语 ASR。
- 独立交叉识别。
- 长音频识别。

官方项目：

https://github.com/QwenLM/Qwen3-ASR

模型：

https://huggingface.co/Qwen/Qwen3-ASR-1.7B

候选推理：

- Transformers。
- 官方 qwen-asr 包。
- 其他经过验证的兼容运行时。

重点验证：

- macOS ARM64。
- PyTorch MPS。
- macOS CPU。
- Windows x64 CPU。
- Windows ARM64 CPU。
- Windows x64 AMD GPU。
- Windows ARM64 GPU / NPU。

Qwen3-ASR 不得直接假设可以在 whisper.cpp 中运行。

### Qwen3-ASR-0.6B

作为较低资源消耗的备选模型。

同样需要经过 Model Test Lab 测试。

### Qwen3-ForcedAligner-0.6B

用途：

- 日语原文时间对齐。
- 字符级时间戳。
- 词级时间戳。

模型：

https://huggingface.co/Qwen/Qwen3-ForcedAligner-0.6B

必须测试：

- 日语支持。
- macOS ARM64。
- Windows x64。
- Windows ARM64。
- CPU 内存占用。
- 对齐准确性。

### Silero VAD

项目：

https://github.com/snakers4/silero-vad

用途：

- 语音活动检测。
- 音频切片辅助。
- 静音区间识别。

优先研究 ONNX Runtime 版本，减少 Python 依赖。

---

# 7. ARM64 兼容策略

必须为 Windows ARM64 单独建立兼容性矩阵。

## 7.1 Tauri + Rust

支持原生 ARM64。

Rust target：

```text
aarch64-pc-windows-msvc
```

必须构建原生 ARM64 应用。

不允许只提供 x64 模拟版。

## 7.2 whisper.cpp

项目：

https://github.com/ggml-org/whisper.cpp

候选能力：

- Apple Silicon ARM64。
- Metal。
- Windows x64。
- Windows ARM64。
- CPU。
- Vulkan。
- 其他已验证后端。

作为第一批优先接入的原生 ASR 引擎。

## 7.3 llama.cpp

项目：

https://github.com/ggml-org/llama.cpp

候选能力：

- macOS Apple Silicon。
- Metal。
- Windows x64。
- Windows ARM64。
- ARM64 CPU。
- Vulkan。
- OpenCL Adreno。
- 其他已验证后端。

用于 GGUF LLM 推理。

翻译模型由应用下载到本地模型目录，并由应用内置的 llama.cpp 运行时加载；不连接外部 LLM 服务，不要求用户填写 API Base URL 或 API Key。

16 GB 统一内存目标设备默认使用 Qwen3-4B Q4_K_M（约 2.33 GiB），避免与 ASR 模型同时驻留。

## 7.4 MLX

项目：

https://github.com/ml-explore/mlx

只在 macOS Apple Silicon 使用。

用途：

- MLX LLM。
- MLX Whisper。
- 其他经过验证的 MLX 模型。

不能把 MLX 当作 Windows ARM64 推理方案。

不能因为 MLX 在 Mac 上速度好，就让应用核心架构依赖 MLX。

## 7.5 PyTorch

PyTorch 已经存在 Windows ARM64 原生构建路线。

但必须验证：

- 实际安装渠道。
- Python 版本。
- PyTorch 版本。
- Transformers 兼容性。
- 模型依赖。
- CPU 推理。
- GPU / NPU 后端。

Qwen3-ASR 的 Transformers 推理路线可以作为 Windows ARM64 的实验目标。

不得直接将其标记为完全兼容。

## 7.6 ONNX Runtime

项目：

https://onnxruntime.ai/

作为跨平台推理后端候选。

重点研究：

- Windows ARM64 CPU。
- XNNPACK。
- Arm Compute Library。
- Arm NN。
- CoreML。
- Windows DirectML。

注意：

某些执行提供程序仍处于预览或依赖特定设备。

不能将 Windows 11 专属执行提供程序作为 Windows 10 的基础要求。

## 7.7 ARM64 兼容性原则

模型在 ARM64 上满足以下条件后才显示为正式支持：

1. 原生 ARM64 推理组件。
2. 可以正常加载模型。
3. 可以完整执行推理。
4. 没有明显数值错误。
5. 不依赖 x64 模拟。
6. 内存占用合理。
7. 测试通过。

如果只能 CPU 运行：

显示：

```text
Supported: Yes
Acceleration: CPU Only
```

如果模型可以加载但推理不稳定：

显示：

```text
Experimental
```

如果无法运行：

显示：

```text
Unsupported on this platform
```

必须展示具体原因。

---

# 8. 模型下载与安装

模型管理必须在 UI 内完成。

支持：

- 在线模型目录。
- 模型搜索。
- 模型下载。
- 断点续传。
- 下载暂停。
- 下载恢复。
- SHA256 校验。
- 模型版本管理。
- 模型删除。
- 自定义存储目录。

应用主体不能包含大型模型。

模型文件独立下载。

模型目录建议：

```text
KoeSubData/
├── models/
│   ├── asr/
│   ├── aligner/
│   ├── vad/
│   └── llm/
├── engines/
│   ├── macos-arm64/
│   ├── windows-x64/
│   └── windows-arm64/
├── projects/
├── cache/
├── database/
└── logs/
```

模型和引擎必须分开管理。

删除模型不应自动删除其他模型共享的推理引擎。

---

# 9. 音频处理

## 9.1 音轨检测

导入影片后自动检测：

- 音轨数量。
- 音轨语言。
- 编码格式。
- 声道。
- 采样率。
- 音轨起始时间。
- 音轨时长。

用户可以手动选择日语音轨。

不允许永远默认使用第一条音轨。

## 9.2 音频提取

使用 FFmpeg。

基础格式：

- 16kHz。
- PCM。
- Mono。

但必须保留原始音轨。

记录：

- 视频时间基准。
- 音轨时间偏移。
- 原始采样率。
- 原始声道。
- 处理后的音频信息。

不能在重采样时丢失视频与音频之间的时间偏移。

## 9.3 VAD

采用 Silero VAD。

功能：

- 检测语音。
- 检测静音。
- 记录语音区间。
- 标记异常噪声。
- 保留短促对白。

短促语气词、应答词不能直接删除。

## 9.4 智能切片

初始参数：

| 参数 | 默认值 |
|---|---:|
| 目标片段 | 15–25 秒 |
| 最大长度 | 30 秒 |
| 前置上下文 | 1–2 秒 |
| 后置上下文 | 1–2 秒 |
| 切片边界 | 优先语音停顿 |

禁止机械地每 30 秒硬切。

切片必须保存全局时间偏移。

合并时必须处理重叠文本，防止重复。

---

# 10. 多模型日语识别

用户可以在 UI 中选择：

- 单模型识别。
- 双模型交叉识别。
- 多模型比较。

每个模型独立处理同一份标准化音频。

流程：

```text
标准化音频
   │
   ├── ASR A
   │
   ├── ASR B
   │
   └── ASR C（可选）
         │
         ▼
     时间匹配
         │
         ▼
     文本差异比较
         │
         ▼
     疑点分类
         │
         ▼
     人工校对
```

不能让第二个模型直接使用第一个模型的识别文本。

必须保留每个模型的原始输出。

比较内容：

- 文字差异。
- 漏句。
- 重复。
- 时间戳差异。
- 异常长句。
- 空识别。
- 语音存在但无识别结果。

不能仅按照字幕序号比较。

---

# 11. 日语原文校对中心

这是应用的核心功能。

界面需要：

- 视频预览。
- 音频波形。
- ASR A 文本。
- ASR B 文本。
- 最终日语文本。
- 当前字幕时间。
- 播放控制。
- 上一条 / 下一条。
- 确认。
- 忽略。
- 无法辨认。

必须支持：

- 点击疑点播放对应音频。
- 扩展播放区间。
- 修改日语原文。
- 撤销和重做。
- 修改历史。
- 快捷键。
- 批量确认。
- 疑点筛选。

状态：

```text
confirmed
needs_review
unintelligible
rejected
```

本地文本模型只允许提出修改建议。

未经人工确认不能覆盖原文。

---

# 12. 本地模型校对和翻译（禁止远程 LLM）

仅使用 KoeSub Studio 下载、校验、管理并在本机运行的模型。GGUF 模型优先使用应用内管理的 llama.cpp 推理实现；其他模型格式必须使用经过验证的本地运行时。

不提供 OpenAI-compatible 远程端点，不读取用户 API Key，也不把音频或字幕上传到第三方服务。

默认模型：Qwen3-4B Q4_K_M（约 2.33 GiB，Apache-2.0），适配 16 GB 统一内存目标设备。

设置：

- 本地模型（从模型目录选择）。
- Context Length。
- Temperature。
- Timeout。
- Max Tokens。

模型文件必须由应用下载、校验 SHA-256 并记录来源；缺失文件或运行时不可用时必须明确失败，不得回退到远程服务。

## 12.1 日语校对

本地文本模型允许：

- 比较 ASR 结果。
- 发现异常。
- 检查语法。
- 提供候选文本。
- 标记疑点。

禁止：

- 凭空补写。
- 擅自删除口语。
- 删除语气词。
- 为了通顺改写原文。
- 将推测内容标记为确认。

## 12.2 中文翻译

必须在日语原文校对完成后进行。

要求：

- 忠实原意。
- 自然中文。
- 保留语气。
- 保留情绪。
- 保留上下文。
- 统一人物称呼。
- 统一专有名词。
- 不增加原文没有的意思。

每次翻译提供：

- 当前字幕。
- 前面 5–10 条。
- 后面 5–10 条。
- 人物称呼表。
- 专有名词表。

翻译结果不得修改日语原文。

---

# 13. Forced Alignment

优先测试：

Qwen3-ForcedAligner-0.6B。

必须允许替换对齐引擎。

正确顺序：

```text
ASR
  ↓
日语原文校对
  ↓
确定最终日语文本
  ↓
Forced Alignment
  ↓
生成时间戳
  ↓
字幕断句
  ↓
质量检查
```

不能直接将 ASR 原始时间戳视为最终时间轴。

质量检查：

- 开始时间。
- 结束时间。
- 异常长字幕。
- 静音区间字幕。
- 时间重叠。
- 时间倒退。
- 字幕堆叠。
- 对齐失败。
- 有语音无文字。

字幕断句必须根据：

- 标点。
- 语法。
- 自然停顿。
- 语义完整性。
- 阅读速度。

初始参数：

| 项目 | 默认 |
|---|---:|
| 最短时长 | 0.7 秒 |
| 常规时长 | 1.5–5 秒 |
| 超过 6 秒 | 标记复核 |
| 行数 | 日语 1 行 + 中文 1 行 |

---

# 14. 双语字幕编辑器

必须在 App 内提供完整字幕编辑器。

支持：

- 视频播放。
- 音频波形。
- 时间轴。
- 字幕列表。
- 日语文本编辑。
- 中文文本编辑。
- 时间戳修改。
- 拆分。
- 合并。
- 插入。
- 删除。
- 撤销。
- 重做。
- 快捷键。

最终输出：

```text
japanese.srt
chinese.srt
japanese_chinese.srt
```

默认双语格式：

```srt
1
00:01:12,300 --> 00:01:14,100
そんなこと言わないでよ。
别这么说嘛。
```

要求：

- 日语在上。
- 中文在下。
- 共用同一条时间轴。
- 一一对应。
- 不允许中文字幕单独延长。
- UTF-8。
- 支持 BOM 开关。

---

# 15. 项目管理与断点恢复

使用 SQLite。

保存：

- 项目信息。
- 视频引用。
- 音轨信息。
- ASR 结果。
- 原文校对。
- 时间戳。
- 翻译。
- 模型配置。
- 任务状态。
- 质量检查报告。

状态：

```text
pending
running
paused
completed
failed
cancelled
needs_review
```

必须支持：

- ASR 中断后继续。
- 翻译中断后继续。
- 对齐中断后继续。
- 人工校对后继续。
- 修改文字后只重新对齐相关片段。
- 修改翻译后不重新运行 ASR。
- 更换翻译模型后不重新运行 ASR。
- 更换 ASR 后保留旧结果进行比较。

项目文件不能强制复制大型原始视频。

---

# 16. 体积和性能

## 16.1 安装包

目标：

- macOS 主程序尽量不超过 30MB。
- Windows x64 主程序尽量不超过 30MB。
- Windows ARM64 主程序尽量不超过 30MB。

这是优化目标，不允许为了达到体积指标而牺牲稳定性。

模型权重、FFmpeg 和大型推理运行时独立管理。

不能默认打包完整 Python 环境。

## 16.2 性能

- UI 不允许阻塞。
- 后台任务使用异步调度。
- 大文件采用流式处理。
- 不一次性把整部视频加载到内存。
- 模型不使用时可以卸载。
- 默认不同时加载多个大型模型。
- 支持 CPU 线程数设置。
- 支持内存限制。
- 支持 GPU 回退。
- 失败任务保留中间结果。

---

# 17. 开发阶段

开发阶段顺序与传统先 PoC 后 UI 的方式不同。

**必须先完成 UI，再通过 UI 验证模型。**

## Phase 1：UI 和应用骨架

优先级最高。

完成：

- Tauri 2。
- React。
- TypeScript。
- Rust Backend 基础。
- SQLite 基础。
- Dashboard。
- Projects。
- Subtitle Editor。
- Review Center。
- Model Center。
- Model Test Lab。
- Settings。
- 主题。
- 页面交互。



验收：

macOS ARM64 和 Windows x64 都能启动完整 UI。

Windows ARM64 应同步建立构建目标。

这一阶段不要求 ASR 真正运行，但 UI 必须完整且可交互。

## Phase 2：模型中心与运行环境检测

完成：

- CPU 架构检测。
- OS 检测。
- CPU 型号检测。
- GPU 检测。
- 内存检测。
- 推理后端检测。
- 模型目录管理。
- 模型元数据。
- 模型下载。
- 模型安装状态。
- 兼容性状态。

验收：

Model Center 可以显示当前设备适用的模型和运行后端。

## Phase 3：Model Test Lab

完成：

- 模型选择。
- 量化选择。
- 推理后端选择。
- 测试音频导入。
- 模型加载。
- 兼容性测试。
- 推理测试。
- 内存统计。
- 时间统计。
- CER 计算。
- 模型结果比较。
- 日志查看。
- 测试记录。

验收：

用户可以完全在 UI 内选择模型并执行实际推理测试。

不要求用户打开终端执行命令。

## Phase 4：第一批模型接入

按优先级：

1. whisper.cpp。
2. Kotoba Whisper。
3. Qwen3-ASR。
4. Qwen3-ForcedAligner。
5. Silero VAD。

每个模型通过 Model Test Lab 测试后才允许进入正式工作流。

## Phase 5：音频处理

完成：

- 视频导入。
- 音轨检测。
- 音轨选择。
- FFmpeg 提取。
- VAD。
- 智能切片。
- 音频预览。

## Phase 6：多模型 ASR

完成：

- 多模型独立识别。
- 文本差异比较。
- 时间匹配。
- 漏句检测。
- 重复检测。
- 疑点列表。

## Phase 7：原文校对中心

完成：

- 音频回放。
- 波形。
- 人工编辑。
- 修改历史。
- 状态管理。

## Phase 8：Forced Alignment

完成：

- 日语文本对齐。
- 时间轴重建。
- 断句。
- 时长检查。

## Phase 9：中文翻译

完成：

- 应用内置 llama.cpp 运行时。
- 本地 GGUF 模型下载与 SHA-256 校验。
- Qwen3-4B 上下文翻译。
- 术语表。
- 翻译检查。

## Phase 10：双语编辑与导出

完成：

- 双语字幕编辑。
- SRT。
- 质量报告。
- Jellyfin 兼容性测试。

## Phase 11：平台优化与发布

完成：

- macOS ARM64。
- Windows x64。
- Windows ARM64。
- 安装包。
- 自动更新。
- 崩溃恢复。
- 体积优化。
- 性能优化。

---

# 18. 技术验证必须集成在 UI 中

不允许将所有技术验证作为 UI 开发前的独立命令行阶段。

但是，开发人员可以在开发期间使用命令行、单元测试和 CI 测试。

关键区别：

- 用户操作必须在 UI 内完成。
- 开发验证可以使用命令行。
- 模型兼容性测试必须有 UI 展示。
- 模型测试结果必须保存。

如果某个模型尚未实现：

在 Model Center 显示：

```text
Coming Soon
```

如果模型运行失败：

显示：

```text
Compatibility Test Failed
Reason: Missing runtime dependency
```

不允许显示假成功。

---

# 19. 质量测试

测试音频至少包括：

1. 正常语速日语对白。
2. 快速日语对白。
3. 低声对白。
4. 背景音乐。
5. 短促语气词。
6. 多人交替对白。
7. 长时间静音。
8. 连续长句。
9. 切片边界对白。

指标：

- CER。
- 漏句率。
- 重复率。
- 时间轴误差。
- 双语对应率。
- 处理时间。
- 峰值内存。

必须使用人工校对参考文本。

不能使用普通朗读语音的测试成绩，直接推断成人影视对白的识别效果。

---

# 20. 安全与隐私

默认且只做本地处理。

不提供音频、视频、字幕的远程上传通道，也不读取 API Key。

日志不得包含模型文件的完整本地路径。

必须明确显示：

- 当前模型是否本地运行。
- 当前翻译模型是否已安装。
- 当前运行时（llama.cpp / whisper.cpp 等）是否可用。

对外部命令参数必须正确转义。

不允许 Shell 字符串拼接执行用户输入。

---

# 21. OpenCode 开发规范

OpenCode 必须先阅读本文件。

然后创建：

```text
AGENTS.md
docs/
├── ARCHITECTURE.md
├── UI_SPEC.md
├── MODEL_COMPATIBILITY.md
├── PLATFORM_SUPPORT.md
├── ROADMAP.md
└── TECHNICAL_RISKS.md
```

## 21.1 第一条任务

第一步不是开发 ASR，也不是运行模型测试。

**第一步是完成 UI。**

要求：

1. 创建 Tauri 2 项目。
2. 创建 React + TypeScript。
3. 完成全局 UI 设计。
4. 完成所有页面结构。
5. 使用真实系统信息、真实数据库和真实本地状态；未实现的功能显示明确占位状态，不填充假数据。
6. 完成 Model Center。
7. 完成 Model Test Lab。
8. 完成 Settings。
9. 完成 Dashboard。
10. 建立 macOS ARM64、Windows x64、Windows ARM64 构建配置。

第一阶段必须让用户可以打开应用、浏览所有页面、操作 UI。

模型相关页面不得使用 Mock Engine 冒充实际运行结果。UI 阶段可以展示空状态、未实现状态和设计占位，但不能伪造模型安装、加载、推理或测试数据。

## 21.2 第二条任务

UI 完成后：

1. 实现硬件检测。
2. 实现平台检测。
3. 实现 Model Registry。
4. 实现模型元数据。
5. 实现模型下载。
6. 实现 Model Test Lab 后端。
7. 接入第一个真实 ASR 引擎。
8. 在 UI 中运行真实测试。

## 21.3 Agent 工作方式

每个阶段：

```text
分析需求
  ↓
制定计划
  ↓
实现最小功能
  ↓
运行测试
  ↓
检查结果
  ↓
修复问题
  ↓
汇报
```

必须：

- 每个 Phase 独立验收。
- 每次修改可回滚。
- 不允许虚构测试结果。
- 不允许把 TODO 说成已完成。
- 不允许删除失败测试。
- 不允许随意增加大型依赖。
- 不允许覆盖用户数据。
- 不允许无限 Debug 循环。

每个阶段结束汇报：

1. 完成内容。
2. 修改文件。
3. 新增依赖。
4. 构建结果。
5. 测试结果。
6. 未解决问题。
7. 下一阶段计划。

---

# 22. 官方参考项目

桌面框架：

- https://v2.tauri.app/
- https://doc.rust-lang.org/

推理框架：

- https://github.com/ggml-org/whisper.cpp
- https://github.com/ggml-org/llama.cpp
- https://github.com/ml-explore/mlx
- https://onnxruntime.ai/

模型：

- https://github.com/QwenLM/Qwen3-ASR
- https://huggingface.co/Qwen/Qwen3-ASR-1.7B
- https://huggingface.co/Qwen/Qwen3-ForcedAligner-0.6B
- https://huggingface.co/kotoba-tech/kotoba-whisper-v2.2

音频：

- https://github.com/snakers4/silero-vad
- https://ffmpeg.org/

Windows ARM64：

- https://learn.microsoft.com/windows/arm/
- https://doc.rust-lang.org/rustc/platform-support/windows-msvc.html

---

---

# 23. 最终产品定位

KoeSub Studio 是一个本地优先的 AI 日语双语字幕生产和校对工作站。

不是简单的 Whisper GUI。

核心能力：

1. 跨平台原生桌面应用。
2. Apple Silicon 优化。
3. Windows x64 支持。
4. Windows ARM64 支持。
5. 模型可视化管理。
6. UI 内模型兼容性测试。
7. 多模型交叉识别。
8. 日语原文人工辅助校对。
9. Forced Alignment。
10. 高质量中文翻译。
11. 双语字幕编辑。
12. SRT 自动生成。
13. 项目管理和断点恢复。

最高优先级：

**日语原文准确性、时间轴准确性、双语字幕质量。**

第二优先级：

**UI 体验、跨平台兼容性和运行稳定性。**

第三优先级：

**应用体积、内存占用和推理速度。**

开发原则：

**先让用户拥有一个完整、可交互的应用，再让模型在这个应用中被选择、安装、测试和使用。**
No newline at end of file

---

# 24. 强制开发规范：真实数据、可读代码、阶段记录

本章为全项目强制规范，优先级高于任何允许 Mock、快速原型、占位功能或临时实现的旧描述。若其他章节与本章冲突，以本章为准，并应同步修正冲突章节。

## 24.1 禁止假数据与 Mock Engine

- 禁止使用 Mock Data、Mock Engine、随机值、静态伪造数据或模拟状态冒充真实业务功能。
- 禁止伪造模型列表、模型下载进度、安装状态、加载状态、设备信息、推理结果、耗时、内存占用、兼容性结果或字幕结果。
- UI 开发阶段可使用设计占位、空状态、禁用控件及明确标记的 `NOT_IMPLEMENTED` 状态，但不得将其呈现为已经运行的功能。
- 若测试数据用于 UI 布局演示或自动化测试，必须与应用真实用户数据隔离，并明确标记为测试 fixture；不得进入正式运行流程或被展示为真实测试结果。
- 每个按钮必须有实际行为，或明确显示尚未实现/不可用。禁止无行为的伪交互。
- 真实状态必须来自系统检测、实际数据库、实际下载任务、实际模型加载/推理和真实日志。

## 24.2 本地推理与隐私边界

- 所有核心 AI 工作均由应用直接调用本机模型完成。
- 不依赖 OpenAI、Strata、LM Studio、Ollama、其他 OpenAI-compatible 服务、远程 LLM API 或用户 API Key。
- 不要求用户另行启动模型服务器或配置 API Base URL。
- 模型下载源可以是联网的模型仓库/镜像，但模型推理、音视频、字幕、项目内容不得上传给远程 AI 服务。下载源仅提供模型文件与必要元数据。
- 本地模型运行时、模型文件和模型 Adapter 应由应用统一管理其安装、校验、配置、加载、卸载、日志及生命周期。
- 不同模型可采用不同本地运行时，统一接口不意味着强制同一框架或同一模型格式。
- 模型、运行时、设备或平台尚未验证时，状态必须显示 `NOT_TESTED`/`EXPERIMENTAL` 等准确状态，不能宣称已支持。

## 24.3 UI First 的真实状态原则

UI First 的目标是先完成 UI 信息架构、布局、导航和交互，不代表允许以假数据实现业务。

第一阶段：
- 完成主窗口、导航、各页面结构、主题、响应式布局、空状态、错误状态、加载状态及可验证的页面交互。
- 页面使用真实系统信息、真实本地存储和真实应用状态（在相应能力已实现的范围内）。
- 未接入后端的功能显示明确的 `NOT_IMPLEMENTED` 状态，禁止模拟成功。
- 允许使用隔离的测试 fixture 进行组件/自动化测试，但不得在正式应用状态中冒充真实数据。

后续阶段必须尽早建立真实模型下载、校验、加载、推理和结果保存的端到端链路，避免长期停留在纯 UI 原型。

## 24.4 代码可读性与维护性

- 代码应让其他开发者能够理解、定位、维护和扩展，不以代码行数最少或一次性生成速度为目标。
- 命名必须表达业务意图；避免无意义缩写、泛化名称和大量魔法数字。
- 模块应有明确边界和职责；UI、业务流程、数据访问、平台能力、模型管理与推理适配分层。
- 不得将大量逻辑堆积到单一页面、组件、文件、函数或 Rust command 中。
- 避免过长函数、过深嵌套、重复逻辑、过度抽象和无必要的依赖。
- TypeScript 使用严格类型，避免滥用 `any`；Rust 应合理处理 `Result`、错误和生命周期，禁止忽略错误或用空处理掩盖失败。
- 对复杂算法、非直观业务规则、平台差异、重要架构决策添加解释性注释，说明原因而不是复述代码。
- 新增依赖前评估维护状态、体积、许可证、平台兼容性和必要性。
- 不得提交无说明的 TODO/FIXME、临时 Hack、空函数、伪实现或声称完成的占位功能。若暂时留存，必须登记、说明限制并在 UI/文档中明确标记未实现。
- 编写或修改代码时，应同时考虑可测试性，适当增加单元测试、集成测试或可重复的验证步骤。

## 24.5 每个子任务和阶段的本地记录

项目根目录必须维护以下记录文件（若已有文件，更新而非重复创建）：

- `AGENTS.md`：OpenCode 长期强制约束。
- `docs/PROJECT_SPEC.md`：本项目完整产品规格（唯一权威），每次修订必须与本文件同步；根目录 `PROJECT_SPEC.md` 只是指向本文件的索引，不复制正文（ADR-015）。
- `ARCHITECTURE.md`：架构、模块边界、依赖和数据流。
- `DEVELOPMENT_PLAN.md`：阶段计划、前置条件和验收标准。
- `TASKS.md`：当前任务、进度、阻塞项和下一步。
- `CHANGELOG.md`：变更记录。
- `TEST_REPORT.md`：测试范围、命令、结果和未通过项。
- `DECISIONS.md`：重要技术决策及理由。
- `README.md`：项目概览、实际功能、构建/运行说明。
- `docs/development/`：每个阶段独立的记录。

每完成一个有意义的子任务，立即更新任务记录，至少包含：完成内容、变更文件、关键实现、测试结果、未解决问题、风险、下一步。不得只在阶段末尾补记。

每完成一个 Phase：
1. 对照验收条件逐项检查。
2. 执行实际构建、静态检查和适用测试。
3. 记录真实测试结果，不得虚构或隐瞒失败。
4. 更新阶段文档、`TASKS.md`、`DEVELOPMENT_PLAN.md`、`CHANGELOG.md`、`TEST_REPORT.md`。
5. 标记阶段状态为 `NOT_STARTED`、`IN_PROGRESS`、`BLOCKED`、`NEEDS_REVIEW` 或 `COMPLETED`。
6. 未达到验收标准不得标记 `COMPLETED`。

## 24.6 中断恢复

每次开始工作前，必须读取 `AGENTS.md`、`PROJECT_SPEC.md`、`ARCHITECTURE.md`、`DEVELOPMENT_PLAN.md`、`TASKS.md`、最近阶段记录、`CHANGELOG.md` 和必要的 `DECISIONS.md`。根据记录恢复工作，不得依赖聊天历史或自行猜测项目状态。

每次结束工作前，必须更新 `TASKS.md`，明确当前阶段、完成到的任务、剩余任务、阻塞原因以及下一次启动时应执行的第一项操作。不得重复实现已完成内容或未经记录擅自推翻已确认决策。

## 24.7 每次工作批次结束时的汇报

OpenCode 必须报告：
1. 本次完成内容。
2. 重要文件新增、修改或删除情况。
3. 核心实现及其设计理由。
4. 实际执行的测试与结果。
5. 当前阶段及进度（进度必须有任务依据，不得凭感觉编造百分比）。
6. 遗留问题、阻塞项和风险。
7. 下一步任务。

## 24.8 文档冲突与优先级

本规格文档、`AGENTS.md`、架构文件、阶段计划和其他项目文档必须保持一致。任何修订都必须搜索并消除旧的冲突描述，不能只在末尾追加新规则。若发现冲突，以本章的真实数据、纯本地推理、可维护代码和阶段记录原则为准，并更新所有相关文件。

---
