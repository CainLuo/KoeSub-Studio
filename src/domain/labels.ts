import type {
  CompatibilityStatus,
  CueStatus,
  DeviceKind,
  JobStatus,
  ModelCategory,
  PipelineStage,
  ProjectStatus,
  Quantization,
  RuntimeBackend,
} from "@/domain/types";

export type Tone = "good" | "warn" | "bad" | "info" | "accent" | "neutral";

export const modelCategoryLabels: Record<ModelCategory, string> = {
  asr: "ASR 语音识别",
  aligner: "Forced Alignment",
  vad: "VAD 语音检测",
  llm: "LLM 大语言模型",
  translation: "翻译模型",
};

export const modelCategoryShortLabels: Record<ModelCategory, string> = {
  asr: "ASR",
  aligner: "Alignment",
  vad: "VAD",
  llm: "LLM",
  translation: "翻译",
};

export const compatibilityMeta: Record<
  CompatibilityStatus,
  { label: string; tone: Tone; description: string }
> = {
  supported: {
    label: "Supported",
    tone: "good",
    description: "在当前设备完成过真实推理验证。",
  },
  supported_cpu: {
    label: "Supported · CPU",
    tone: "good",
    description: "验证通过，但仅使用 CPU 推理。",
  },
  supported_accelerated: {
    label: "Supported · 加速",
    tone: "good",
    description: "验证通过，并可使用的硬件加速后端。",
  },
  experimental: {
    label: "Experimental",
    tone: "warn",
    description: "可以加载并运行，但稳定性或数值结果仍需观察。",
  },
  unsupported: {
    label: "Unsupported",
    tone: "bad",
    description: "当前平台缺少原生推理路径或无法加载。",
  },
  not_tested: {
    label: "Not Tested",
    tone: "neutral",
    description: "尚未在当前设备执行兼容性测试。",
  },
  missing_dependency: {
    label: "Missing Dependency",
    tone: "bad",
    description: "缺少运行库、驱动或模型文件。",
  },
  insufficient_memory: {
    label: "Insufficient Memory",
    tone: "warn",
    description: "可用内存低于模型推荐值。",
  },
  coming_soon: {
    label: "Coming Soon",
    tone: "neutral",
    description: "引擎适配尚未开始。",
  },
};

export const projectStatusMeta: Record<ProjectStatus, { label: string; tone: Tone }> = {
  in_progress: { label: "处理中", tone: "info" },
  needs_review: { label: "待校对", tone: "warn" },
  completed: { label: "已完成", tone: "good" },
  paused: { label: "已暂停", tone: "neutral" },
  failed: { label: "失败", tone: "bad" },
};

export const pipelineStageLabels: Record<PipelineStage, string> = {
  import: "导入素材",
  audio_extract: "音频提取",
  vad: "VAD 检测",
  asr: "日语识别",
  compare: "差异比较",
  review: "原文校对",
  alignment: "时间轴对齐",
  translation: "中文翻译",
  export: "字幕导出",
};

export const pipelineStages: PipelineStage[] = [
  "import",
  "audio_extract",
  "vad",
  "asr",
  "compare",
  "review",
  "alignment",
  "translation",
  "export",
];

export const jobStatusMeta: Record<JobStatus, { label: string; tone: Tone }> = {
  running: { label: "运行中", tone: "info" },
  paused: { label: "已暂停", tone: "neutral" },
  queued: { label: "排队中", tone: "neutral" },
  completed: { label: "已完成", tone: "good" },
  failed: { label: "失败", tone: "bad" },
};

export const cueStatusMeta: Record<CueStatus, { label: string; tone: Tone }> = {
  confirmed: { label: "已确认", tone: "good" },
  needs_review: { label: "待校对", tone: "warn" },
  unintelligible: { label: "无法辨认", tone: "bad" },
  rejected: { label: "已忽略", tone: "neutral" },
};

export const issueLabels: Record<string, string> = {
  text_diff: "模型文本不一致",
  missing_line: "疑似漏句",
  duplicate: "疑似重复",
  timing: "时间戳异常",
  long_line: "异常长句",
  empty_asr: "有语音无文本",
};

export const quantizationLabels: Record<Quantization, string> = {
  fp32: "FP32",
  fp16: "FP16",
  bf16: "BF16",
  int8: "INT8",
  int4: "INT4",
  q8_0: "Q8_0",
  q5_1: "Q5_1",
  q5_0: "Q5_0",
  q4_k_m: "Q4_K_M",
  onnx: "ONNX",
  none: "—",
};

export const runtimeLabels: Record<RuntimeBackend, string> = {
  cpu: "CPU",
  metal: "Metal",
  mlx: "MLX",
  vulkan: "Vulkan",
  cuda: "CUDA",
  directml: "DirectML",
  coreml: "CoreML",
  onnxruntime: "ONNX Runtime",
};

export const deviceLabels: Record<DeviceKind, string> = {
  cpu: "CPU",
  gpu: "GPU",
  npu: "NPU",
};

export const modelCategoryOrder: ModelCategory[] = [
  "asr",
  "aligner",
  "vad",
  "llm",
  "translation",
];
