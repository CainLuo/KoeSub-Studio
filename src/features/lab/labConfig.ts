import type { DeviceKind, ModelRecord, ModelVariant, RuntimeBackend } from "@/domain/types";
import { reportedLogicalCores } from "@/services/systemService";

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
 * Runtime availability on the current machine.
 *
 * Only the CPU is assumed present. Every accelerated backend stays unavailable
 * until `get_hardware_profile` (Phase 2) actually detects it — offering Metal or
 * MLX before that would be an unmeasured claim.
 */
export const platformRuntimeAvailability: Record<RuntimeBackend, { available: boolean; note?: string }> = {
  cpu: { available: true },
  metal: { available: false, note: "设备检测尚未接入（Phase 2）" },
  mlx: { available: false, note: "设备检测尚未接入（Phase 2）" },
  coreml: { available: false, note: "设备检测尚未接入（Phase 2）" },
  onnxruntime: { available: false, note: "ONNX Runtime 尚未接入（Phase 5）" },
  vulkan: { available: false, note: "Vulkan 仅用于 Windows，尚未检测" },
  cuda: { available: false, note: "未检测到 NVIDIA CUDA" },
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

export function defaultThreadCount(): number {
  return Math.max(1, reportedLogicalCores - 2);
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
      threads: defaultThreadCount(),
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
    threads: defaultThreadCount(),
    temperature: 0,
  };
}

export function describeDevice(config: LabConfigState): string {
  if (config.device === "auto") {
    if (config.backend === "metal" || config.backend === "mlx") {
      return `${config.backend === "mlx" ? "MLX" : "Metal"} · GPU 未检测`;
    }
    return `CPU · ${config.threads} 线程`;
  }
  if (config.device === "gpu") return "GPU · 未检测";
  if (config.device === "npu") return "NPU · 未检测";

  return `CPU · ${config.threads} 线程`;
}
