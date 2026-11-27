import type { DeviceKind, ModelRecord, ModelVariant, RuntimeBackend } from "@/domain/types";
import { mockHardware } from "@/data/mockData";

export type LabMode = "compatibility" | "inference";

export interface LabConfigState {
  mode: LabMode;
  modelId: string;
  variantId: string;
  backend: RuntimeBackend;
  device: "auto" | DeviceKind;
  audioName: string;
  referenceText: string;
  language: string;
  threads: number;
  temperature: number;
}

/**
 * Runtime availability on the current machine. Mirrors the mock hardware
 * profile: macOS Apple Silicon exposes CPU/Metal/MLX/CoreML, Windows-specific
 * backends stay disabled until Phase 2 device detection replaces this table.
 */
export const platformRuntimeAvailability: Record<RuntimeBackend, { available: boolean; note?: string }> = {
  cpu: { available: true },
  metal: { available: true },
  mlx: { available: true },
  coreml: { available: true },
  onnxruntime: { available: true },
  vulkan: { available: false, note: "当前为 macOS，Vulkan 仅用于 Windows 验证" },
  cuda: { available: false, note: "当前设备没有 NVIDIA CUDA" },
  directml: { available: false, note: "DirectML 仅适用于 Windows" },
};

export const testableCategories = ["asr", "aligner", "vad"] as const;

export function getLabModels(models: ModelRecord[]): ModelRecord[] {
  return models.filter((model) => (testableCategories as readonly string[]).includes(model.category));
}

export function pickDefaultVariant(model: ModelRecord): ModelVariant {
  const preferred = model.variants.find((variant) => variant.id === model.defaultVariantId);
  if (preferred?.installed) return preferred;
  return model.variants.find((variant) => variant.installed) ?? preferred ?? model.variants[0];
}

export function pickDefaultBackend(variant: ModelVariant): RuntimeBackend {
  return (
    variant.runtimes.find((runtime) => platformRuntimeAvailability[runtime].available) ??
    variant.runtimes[0] ??
    "cpu"
  );
}

export function createDefaultLabConfig(models: ModelRecord[], preferredModelId?: string): LabConfigState {
  const labModels = getLabModels(models);
  const model =
    labModels.find((item) => item.id === preferredModelId) ??
    labModels.find((item) => item.variants.some((variant) => variant.installed)) ??
    labModels[0];
  if (!model) {
    return {
      mode: "compatibility",
      modelId: "",
      variantId: "",
      backend: "cpu",
      device: "auto",
      audioName: "",
      referenceText: "",
      language: "日语",
      threads: Math.max(1, mockHardware.cpuCores - 4),
      temperature: 0,
    };
  }
  const variant = pickDefaultVariant(model);
  return {
    mode: "compatibility",
    modelId: model.id,
    variantId: variant.id,
    backend: pickDefaultBackend(variant),
    device: "auto",
    audioName: "",
    referenceText: "",
    language: "日语",
    threads: Math.max(1, mockHardware.cpuCores - 4),
    temperature: 0,
  };
}

export function describeDevice(config: LabConfigState): string {
  if (config.device === "auto") {
    if (config.backend === "metal" || config.backend === "mlx") {
      return `${mockHardware.gpuModel} · ${config.backend === "mlx" ? "MLX" : "Metal"}`;
    }
    return `CPU · ${config.threads} 线程`;
  }
  if (config.device === "gpu") return `${mockHardware.gpuModel} · GPU`;
  if (config.device === "npu") return "NPU · 当前未检测到可用 NPU";

  return `CPU · ${config.threads} 线程`;
}
