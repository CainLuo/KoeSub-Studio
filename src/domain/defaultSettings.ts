import type { AppSettings } from "@/domain/types";

/**
 * The pre-2026-12-01 default. The backend still expands `~`, but Windows does
 * not, so a saved value is migrated to the platform's absolute path on launch.
 */
export const LEGACY_DEFAULT_MODEL_DIRECTORY = "~/KoeSubData/models";

export const defaultSettings: AppSettings = {
  theme: "dark",
  density: "comfortable",
  modelDirectory: LEGACY_DEFAULT_MODEL_DIRECTORY,
  asrModelId: null,
  exportFileNamePrefix: "",
  exportLineEnding: "lf",
  cpuThreads: 4,
  vocalEnhancement: true,
  mlSeparation: false,
  srtBom: false,
  downloadSource: "official",
  reduceMotion: false,
};
