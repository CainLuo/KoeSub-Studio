import type { ModelRecord, ModelVariant } from "@/domain/types";

function variant(input: Omit<ModelVariant, "installed">): ModelVariant {
  return { installed: false, ...input };
}

/**
 * Whisper GGML weights that `whisper-cli` can load directly.
 *
 * File names and byte counts are the published sizes. `sha256` stays `null`
 * until the exact file was downloaded and hashed here: the download must not be
 * enabled against a digest copied from a release note.
 */
export const modelCatalog: ModelRecord[] = [
  {
    id: "whisper-large-v3-turbo",
    name: "Whisper large-v3-turbo",
    family: "Whisper",
    category: "asr",
    version: "large-v3-turbo",
    description:
      "日语识别的默认模型：turbo 结构，识别速度明显快于 large-v3，日常对白足够准确。",
    license: "MIT",
    sourceUrl: "https://huggingface.co/ggerganov/whisper.cpp",
    memoryRequirementGb: 2,
    defaultVariantId: "turbo-q5_0",
    variants: [
      variant({
        id: "turbo-q5_0",
        quantization: "q5_0",
        sizeBytes: 574_041_195,
        fileName: "ggml-large-v3-turbo-q5_0.bin",
        // Measured locally on 2026-11-30: shasum -a 256 of the 574,041,195-byte
        // download from ggerganov/whisper.cpp.
        sha256: "394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2",
        downloadUrl:
          "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin",
        note: "默认 · 速度优先",
      }),
    ],
  },
  {
    id: "whisper-large-v3",
    name: "Whisper large-v3",
    family: "Whisper",
    category: "asr",
    version: "large-v3",
    description:
      "精度更高但更慢的模型，适合背景音复杂或口音较重的素材。安装后可在识别时替换默认模型。",
    license: "MIT",
    sourceUrl: "https://huggingface.co/ggerganov/whisper.cpp",
    memoryRequirementGb: 4,
    defaultVariantId: "large-v3-q5_0",
    variants: [
      variant({
        id: "large-v3-q5_0",
        quantization: "q5_0",
        sizeBytes: 1_081_140_203,
        fileName: "ggml-large-v3-q5_0.bin",
        // Measured locally on 2026-12-02: shasum -a 256 of the 1,081,140,203-byte
        // download from ggerganov/whisper.cpp.
        sha256: "d75795ecff3f83b5faa89d1900604ad8c780abd5739fae406de19f23ecd98ad1",
        downloadUrl:
          "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-q5_0.bin",
        note: "精度优先",
      }),
    ],
  },
  {
    id: "qwen3-4b-gguf",
    name: "Qwen3-4B",
    family: "Qwen3",
    category: "translation",
    version: "Q4_K_M",
    description:
      "本地日中字幕翻译模型：由应用安装的 llama.cpp 加载，权重与推理都留在本机，不调用远程 API。",
    license: "Apache-2.0",
    sourceUrl: "https://huggingface.co/Qwen/Qwen3-4B-GGUF",
    memoryRequirementGb: 6,
    defaultVariantId: "qwen3-4b-q4km",
    variants: [
      variant({
        id: "qwen3-4b-q4km",
        quantization: "q4_k_m",
        sizeBytes: 2_497_280_256,
        fileName: "Qwen3-4B-Q4_K_M.gguf",
        // Measured by the previous local runtime test: the full LFS object id.
        sha256: "7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5",
        downloadUrl:
          "https://huggingface.co/Qwen/Qwen3-4B-GGUF/resolve/main/Qwen3-4B-Q4_K_M.gguf",
        note: "翻译模型 · 约 2.3 GB · CPU 推理",
      }),
    ],
  },
  {
    id: "htdemucs-ort",
    name: "HTDemucs",
    family: "Demucs v4",
    category: "separation",
    version: "ONNX · 4 stems",
    description:
      "AI 人声分离：把立体声音轨拆成 vocals / drums / bass / other，识别前只取 vocals。比标准人声加强慢，适合背景音乐明显的素材。",
    license: "MIT",
    sourceUrl: "https://huggingface.co/gentij/htdemucs-ort",
    memoryRequirementGb: 4,
    defaultVariantId: "htdemucs-ort-fp32",
    variants: [
      variant({
        id: "htdemucs-ort-fp32",
        quantization: "fp32",
        sizeBytes: 209_884_896,
        fileName: "htdemucs.ort",
        // Measured locally on 2026-12-01: shasum -a 256 of the 209,884,896-byte
        // download through hf-mirror.com.
        sha256: "09dc165512d8ef7480bcb2cacea9dda82d571f8dbf421d8c44a2ca5568bec729",
        downloadUrl:
          "https://huggingface.co/gentij/htdemucs-ort/resolve/main/htdemucs.ort",
        note: "AI 分离 · 约 210 MB · 44.1 kHz",
      }),
    ],
  },
];

export function modelById(id: string): ModelRecord | undefined {
  return modelCatalog.find((model) => model.id === id);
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
