# 模型兼容性

> 2026-12-01。列出当前识别、翻译与可选人声分离真正加载的权重。兼容性结论只写实测事实，不写推测。

## 1. 运行时

| 项目 | 事实 |
| --- | --- |
| 引擎 | 用户本机安装的 `whisper-cli`（应用不链接、不分发） |
| 检测顺序 | 应用 runtime 目录 → `/opt/homebrew/bin` → `/usr/local/bin` → PATH |
| 实测版本 | whisper.cpp 1.9.5（Homebrew），macOS 27.2.1 / Apple M2 Pro / arm64 |
| 音频输入 | 应用安装的 FFmpeg 提取的 16 kHz 单声道 PCM WAV |
| 语言 | 固定 `-l ja` |

## 2. 模型

| 模型 | 文件 | 大小（字节） | SHA-256 | 状态 |
| --- | --- | --- | --- | --- |
| Whisper large-v3-turbo | `ggml-large-v3-turbo-q5_0.bin` | 574,041,195 | `394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2` | 已实测；默认 |
| Whisper large-v3 | `ggml-large-v3-q5_0.bin` | 1,081,140,203 | `d75795ecff3f83b5faa89d1900604ad8c780abd5739fae406de19f23ecd98ad1` | 已实测；可选（未跑识别） |
| HTDemucs（AI 人声分离） | `htdemucs.ort` | 209,884,896 | `09dc165512d8ef7480bcb2cacea9dda82d571f8dbf421d8c44a2ca5568bec729` | 已实测分离；可选 |

来源：Whisper `https://huggingface.co/ggerganov/whisper.cpp`；HTDemucs `https://huggingface.co/gentij/htdemucs-ort`（`hf-mirror.com` 只作为传输镜像，校验值相同）。

## 3. 实测记录

- 样本：`kotoba-tech/kotoba-whisper-v2.2` 的 `sample_audio/sample_diarization_japanese.mp3`，26.644898 秒。
- 命令：`whisper-cli -m ggml-large-v3-turbo-q5_0.bin -f sample.wav -l ja -oj -of out -pp -t 8`。
- 结果：4 段日语字幕，`total time = 2115.35 ms`（含 Metal 后端），offset 为毫秒。
- 该记录只证明这一个文件、这一台机器、这一个版本可以运行；不代表其他平台或量化版本的兼容性。

## 4. 未验证

- large-v3 Q5_0 的下载与识别。
- Windows / Linux 上的 whisper-cli 构建与 GPU 后端。
- 长视频（>1 小时）、多声道、强背景音乐与多人重叠对白的识别质量。
- Windows / Linux 上的 ONNX Runtime 动态库与 HTDemucs 推理。
- AI 分离后的识别准确率提升（尚未用 Whisper 模型做对照）。
