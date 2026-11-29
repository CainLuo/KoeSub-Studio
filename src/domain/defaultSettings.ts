import type { AppSettings } from "@/domain/types";

export const defaultSettings: AppSettings = {
  theme: "dark",
  density: "comfortable",
  modelDirectory: "~/KoeSubData/models",
  cacheDirectory: "~/KoeSubData/cache",
  cpuThreads: 8,
  memoryPolicy: "balanced",
  concurrentJobs: 1,
  maxLoadedModels: 1,
  translationModelId: "qwen3-4b-gguf",
  llmContextLength: 16384,
  llmTemperature: 0.3,
  llmTimeoutSeconds: 120,
  srtBom: false,
  exportFileNamePrefix: "",
  downloadSource: "official",
  reduceMotion: false,
};
