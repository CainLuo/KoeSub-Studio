# PHASE 05 — Audio Pipeline

- 状态：`NOT_STARTED`
- 依赖：Phase 2
- 说明：运行时安装机制已于 2026-11-29 落地（ADR-024，llama.cpp 已进目录）。FFmpeg 尚未进目录：官方不发布 macOS 二进制，常见静态包是 GPL 构建，需要先写许可与来源的 ADR，再往 `runtimes.rs` 加条目。

## 目标

从真实媒体文件提取音频、探测音轨、切分语音区间，并提供真实波形与播放。

## 范围

- FFmpeg / FFprobe 随包或受控安装，版本与许可证记录。
- 音轨枚举：语言、codec、声道、采样率、偏移；默认不选第一条。
- 统一转为 16 kHz mono WAV（或内存 PCM）。
- Silero VAD 切分，合并过短片段，保留时间偏移。
- 峰值数据生成，供波形与播放头使用。
- 取消、临时文件清理、路径含空格/Unicode 的兼容。

## 交付物

- 命令：`probe_media`、`extract_audio`、`detect_speech`、`get_waveform`。
- 进度事件与阶段错误。
- 测试素材：日语动画片段、多人对话、纯音乐、损坏文件。

## 退出标准

- 导入真实视频后可看到真实音轨、波形与 VAD 区间。
- 损坏文件给出可理解错误，不崩溃。
