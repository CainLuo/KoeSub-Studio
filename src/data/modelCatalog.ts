import type { ModelRecord, ModelVariant } from "@/domain/types";

const GB = 1024 ** 3;
const MB = 1024 ** 2;

function variant(
  input: Omit<ModelVariant, "installed" | "downloadState" | "downloadProgress">,
): ModelVariant {
  return {
    installed: false,
    downloadState: "idle",
    downloadProgress: 0,
    ...input,
  };
}

const UNVERIFIED_SOURCE =
  "文件清单、大小与 SHA-256 尚未核对，也未经本机实测；下载保持禁用，兼容性记为 not_tested。";

/**
 * Model catalogue.
 *
 * Nothing is installed and no compatibility result has been measured: every
 * variant is `not_tested` until the Model Test Lab runs on this device. Entries
 * whose files and hashes could not be verified carry `sha256: null`, which the
 * UI uses to disable downloads. Only the Qwen3-4B GGUF row has a checked source
 * (repository size + full LFS SHA-256).
 */
export const modelCatalog: ModelRecord[] = [
  {
    id: "kotoba-whisper-v2.2",
    name: "Kotoba Whisper v2.2",
    family: "Whisper",
    category: "asr",
    architecture: "Whisper large-v3 日语微调",
    version: "2.2",
    description:
      "面向日语对白优化的 Whisper 微调模型，作为日语识别基线与交叉识别模型。计划通过 ggml 格式在 whisper.cpp 中运行；ggml 转换产物的发布位置尚未核对。",
    languages: ["日语", "英语"],
    operatingSystems: ["macOS 15+", "Windows 10+"],
    cpuArchitectures: ["arm64", "x86_64"],
    runtimes: ["cpu", "metal", "vulkan"],
    devices: ["cpu", "gpu"],
    memoryRequirementGb: 2.6,
    license: "Apache-2.0",
    sourceUrl: "https://huggingface.co/kotoba-tech/kotoba-whisper-v2.2",
    defaultVariantId: "kotoba-q5_1",
    engineState: "coming_soon",
    variants: [
      variant({
        id: "kotoba-fp16",
        quantization: "fp16",
        sizeBytes: 1.55 * GB,
        files: ["ggml-model-fp16.bin"],
        sha256: null,
        downloadUrl:
          "https://huggingface.co/kotoba-tech/kotoba-whisper-v2.2/resolve/main/ggml-model-fp16.bin",
        runtimes: ["cpu", "metal", "vulkan"],
        compatibility: "not_tested",
        compatibilityNote: UNVERIFIED_SOURCE,
      }),
      variant({
        id: "kotoba-q8_0",
        quantization: "q8_0",
        sizeBytes: 830 * MB,
        files: ["ggml-model-q8_0.bin"],
        sha256: null,
        downloadUrl:
          "https://huggingface.co/kotoba-tech/kotoba-whisper-v2.2/resolve/main/ggml-model-q8_0.bin",
        runtimes: ["cpu", "metal"],
        compatibility: "not_tested",
        compatibilityNote: UNVERIFIED_SOURCE,
      }),
      variant({
        id: "kotoba-q5_1",
        quantization: "q5_1",
        sizeBytes: 592 * MB,
        files: ["ggml-model-q5_1.bin"],
        sha256: null,
        downloadUrl:
          "https://huggingface.co/kotoba-tech/kotoba-whisper-v2.2/resolve/main/ggml-model-q5_1.bin",
        runtimes: ["cpu", "metal"],
        compatibility: "not_tested",
        compatibilityNote: UNVERIFIED_SOURCE,
      }),
    ],
  },
  {
    id: "qwen3-asr-1.7b",
    name: "Qwen3-ASR-1.7B",
    family: "Qwen3-ASR",
    category: "asr",
    architecture: "Qwen3 音频编码器 + 文本解码器",
    version: "1.7B",
    description:
      "通义千问官方日语 ASR 模型，长音频识别能力较强，计划与 Kotoba Whisper 交叉比对。需要通过 Transformers / qwen-asr 运行时加载，不能直接用于 whisper.cpp。",
    languages: ["日语", "中文", "英语", "多语言"],
    operatingSystems: ["macOS 15+", "Windows 10+"],
    cpuArchitectures: ["arm64", "x86_64"],
    runtimes: ["cpu", "metal", "vulkan", "directml"],
    devices: ["cpu", "gpu"],
    memoryRequirementGb: 5.2,
    license: "Apache-2.0",
    sourceUrl: "https://huggingface.co/Qwen/Qwen3-ASR-1.7B",
    defaultVariantId: "qwen1.7b-fp16",
    engineState: "coming_soon",
    variants: [
      variant({
        id: "qwen1.7b-fp16",
        quantization: "fp16",
        sizeBytes: 3.4 * GB,
        files: ["model.safetensors", "config.json", "tokenizer.json"],
        sha256: null,
        downloadUrl: "https://huggingface.co/Qwen/Qwen3-ASR-1.7B",
        runtimes: ["cpu", "metal", "vulkan"],
        compatibility: "not_tested",
        compatibilityNote: UNVERIFIED_SOURCE,
      }),
      variant({
        id: "qwen1.7b-int8",
        quantization: "int8",
        sizeBytes: 1.9 * GB,
        files: ["model-int8.safetensors"],
        sha256: null,
        downloadUrl: "https://huggingface.co/Qwen/Qwen3-ASR-1.7B",
        runtimes: ["cpu", "metal"],
        compatibility: "not_tested",
        compatibilityNote: "量化文件是否存在尚未核对；该仓库未声明 int8 发布清单。",
      }),
      variant({
        id: "qwen1.7b-int4",
        quantization: "int4",
        sizeBytes: 982 * MB,
        files: ["model-int4.safetensors"],
        sha256: null,
        downloadUrl: "https://huggingface.co/Qwen/Qwen3-ASR-1.7B",
        runtimes: ["mlx", "cpu"],
        compatibility: "not_tested",
        compatibilityNote: "量化文件是否存在尚未核对；MLX 运行时尚未接入。",
      }),
    ],
  },
  {
    id: "qwen3-asr-0.6b",
    name: "Qwen3-ASR-0.6B",
    family: "Qwen3-ASR",
    category: "asr",
    architecture: "Qwen3 音频编码器 + 文本解码器（小参数量）",
    version: "0.6B",
    description:
      "低资源占用的日语 ASR 备选模型，适合作为第三个交叉识别模型或在内存受限设备上使用。",
    languages: ["日语", "中文", "英语"],
    operatingSystems: ["macOS 15+", "Windows 10+"],
    cpuArchitectures: ["arm64", "x86_64"],
    runtimes: ["cpu", "metal", "vulkan"],
    devices: ["cpu", "gpu"],
    memoryRequirementGb: 2.4,
    license: "Apache-2.0",
    sourceUrl: "https://huggingface.co/Qwen/Qwen3-ASR-0.6B",
    defaultVariantId: "qwen0.6b-fp16",
    engineState: "coming_soon",
    variants: [
      variant({
        id: "qwen0.6b-fp16",
        quantization: "fp16",
        sizeBytes: 1.28 * GB,
        files: ["model.safetensors", "config.json"],
        sha256: null,
        downloadUrl: "https://huggingface.co/Qwen/Qwen3-ASR-0.6B",
        runtimes: ["cpu", "metal", "vulkan"],
        compatibility: "not_tested",
        compatibilityNote: UNVERIFIED_SOURCE,
      }),
    ],
  },
  {
    id: "qwen3-forced-aligner-0.6b",
    name: "Qwen3-ForcedAligner-0.6B",
    family: "Qwen3",
    category: "aligner",
    architecture: "Qwen3 Forced Alignment",
    version: "0.6B",
    description:
      "基于最终确认的日语文本重新生成字符级 / 词级时间戳。必须在人工校对完成之后运行，不能沿用未经检查的 ASR 时间轴。",
    languages: ["日语", "中文", "英语"],
    operatingSystems: ["macOS 15+", "Windows 10+"],
    cpuArchitectures: ["arm64", "x86_64"],
    runtimes: ["cpu", "metal"],
    devices: ["cpu", "gpu"],
    memoryRequirementGb: 2.8,
    license: "Apache-2.0",
    sourceUrl: "https://huggingface.co/Qwen/Qwen3-ForcedAligner-0.6B",
    defaultVariantId: "aligner-fp16",
    engineState: "coming_soon",
    variants: [
      variant({
        id: "aligner-fp16",
        quantization: "fp16",
        sizeBytes: 1.3 * GB,
        files: ["model.safetensors", "config.json"],
        sha256: null,
        downloadUrl: "https://huggingface.co/Qwen/Qwen3-ForcedAligner-0.6B",
        runtimes: ["cpu", "metal"],
        compatibility: "not_tested",
        compatibilityNote: UNVERIFIED_SOURCE,
      }),
    ],
  },
  {
    id: "silero-vad",
    name: "Silero VAD",
    family: "Silero",
    category: "vad",
    architecture: "轻量级语音活动检测网络",
    version: "5.1",
    description:
      "检测语音与静音区间，为智能切片提供边界。计划使用 ONNX Runtime 版本以避免 Python 依赖。",
    languages: ["语言无关"],
    operatingSystems: ["macOS 15+", "Windows 10+"],
    cpuArchitectures: ["arm64", "x86_64"],
    runtimes: ["onnxruntime", "cpu", "coreml"],
    devices: ["cpu"],
    memoryRequirementGb: 0.1,
    license: "MIT",
    sourceUrl: "https://github.com/snakers4/silero-vad",
    defaultVariantId: "silero-onnx",
    engineState: "coming_soon",
    variants: [
      variant({
        id: "silero-onnx",
        quantization: "onnx",
        sizeBytes: 2.2 * MB,
        files: ["silero_vad.onnx"],
        sha256: null,
        // The repository path/branch referenced here may have moved; unverified.
        downloadUrl:
          "https://github.com/snakers4/silero-vad/raw/master/src/silero_vad/data/silero_vad.onnx",
        runtimes: ["onnxruntime", "cpu"],
        compatibility: "not_tested",
        compatibilityNote: "下载路径与哈希尚未核对；Silero VAD 运行时尚未接入。",
      }),
    ],
  },
  {
    id: "qwen3-4b-gguf",
    name: "Qwen3-4B",
    family: "Qwen3",
    category: "llm",
    architecture: "Dense 4B 大语言模型（GGUF）",
    version: "Q4_K_M",
    description:
      "在本机通过 llama.cpp 运行的中文/日文翻译模型。权重与推理全部留在本地，不连接任何远程 API；16 GB 统一内存设备可加载，实际速度尚未测量。",
    languages: ["中文", "日语", "英语"],
    operatingSystems: ["macOS 15+", "Windows 10+"],
    cpuArchitectures: ["arm64", "x86_64"],
    runtimes: ["cpu", "metal", "vulkan"],
    devices: ["cpu", "gpu"],
    memoryRequirementGb: 6,
    license: "Apache-2.0",
    sourceUrl: "https://huggingface.co/Qwen/Qwen3-4B-GGUF",
    defaultVariantId: "qwen3-4b-q4km",
    engineState: "coming_soon",
    variants: [
      variant({
        id: "qwen3-4b-q4km",
        quantization: "q4_k_m",
        sizeBytes: 2_497_280_256,
        files: ["Qwen3-4B-Q4_K_M.gguf"],
        // Full LFS object id from the Hugging Face repository metadata.
        sha256: "7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5",
        downloadUrl:
          "https://huggingface.co/Qwen/Qwen3-4B-GGUF/resolve/main/Qwen3-4B-Q4_K_M.gguf",
        runtimes: ["cpu", "metal", "vulkan"],
        compatibility: "not_tested",
        compatibilityNote:
          "权重来源与大小已核对；llama.cpp 运行时尚未接入，未做真实推理或速度验证。",
      }),
    ],
  },
];

export function modelById(id: string): ModelRecord | undefined {
  return modelCatalog.find((model) => model.id === id);
}

export function variantById(model: ModelRecord, variantId: string): ModelVariant | undefined {
  return model.variants.find((item) => item.id === variantId);
}

export function installedBytes(models: ModelRecord[]): number {
  return models.reduce(
    (sum, model) =>
      sum +
      model.variants
        .filter((item) => item.installed)
        .reduce((inner, item) => inner + item.sizeBytes, 0),
    0,
  );
}
