import { create } from "zustand";
import type { ModelRecord, TestRun } from "@/domain/types";
import { modelCatalog } from "@/data/modelCatalog";
import { modelDownloadUrl } from "@/domain/downloadSource";
import { useAppStore } from "@/store/appStore";
import { demoFixturesEnabled, demoTestRuns } from "@/fixtures";
import {
  clearTestRuns as clearStoredTestRuns,
  listTestRuns,
} from "@/services/labService";
import {
  canManageModelFiles,
  cancelModelDownload,
  downloadModel,
  isDownloadCancelled,
  listenDownloadProgress,
  listModelFiles,
  ModelServiceUnavailableError,
  removeModelFiles,
  type InstalledModelFile,
  type ModelDownloadProgress,
} from "@/services/modelService";

export type ModelStorageStatus = "loading" | "ready" | "unavailable" | "error";

interface ModelState {
  models: ModelRecord[];
  testRuns: TestRun[];
  /** Rows from `model_files`; the only evidence that a variant is installed. */
  installedFiles: InstalledModelFile[];
  /** Live byte progress per `${modelId}::${variantId}`. */
  downloads: Record<string, ModelDownloadProgress>;
  storage: ModelStorageStatus;
  storageError: string | null;
  hydrate: () => Promise<void>;
  downloadVariant: (modelId: string, variantId: string, directory: string) => Promise<void>;
  /** Switches the saved source to the mirror and downloads again. */
  downloadVariantViaMirror: (
    modelId: string,
    variantId: string,
    directory: string,
  ) => Promise<void>;
  cancelVariantDownload: (modelId: string, variantId: string) => Promise<void>;
  uninstallVariant: (modelId: string, variantId: string, directory: string) => Promise<void>;
  setDefaultVariant: (modelId: string, variantId: string) => void;
  addTestRun: (run: TestRun) => void;
  clearTestRuns: () => Promise<void>;
}

export function downloadKey(modelId: string, variantId: string): string {
  return `${modelId}::${variantId}`;
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

function statusFromError(error: unknown): ModelStorageStatus {
  return error instanceof ModelServiceUnavailableError ? "unavailable" : "error";
}

/** Marks exactly the variants whose files are recorded as installed. */
function withInstalledFlags(
  models: ModelRecord[],
  files: InstalledModelFile[],
): ModelRecord[] {
  return models.map((model) => ({
    ...model,
    variants: model.variants.map((variant) => ({
      ...variant,
      installed: files.some(
        (file) => file.modelId === model.id && file.variantId === variant.id,
      ),
    })),
  }));
}

let progressSubscription: Promise<unknown> | null = null;

/**
 * One listener per launch; the backend emits real byte counts, so there is
 * nothing to poll and no simulated progress.
 */
function ensureProgressSubscription(): void {
  if (demoFixturesEnabled || !canManageModelFiles() || progressSubscription) return;
  progressSubscription = listenDownloadProgress((progress) => {
    useModelStore.setState((state) => ({
      downloads: {
        ...state.downloads,
        [downloadKey(progress.modelId, progress.variantId)]: progress,
      },
    }));
  }).catch(() => {
    // A missing event bridge only means no live progress; downloads still work.
    progressSubscription = null;
  });
}

/**
 * Model installation state comes from SQLite rows written after a verified
 * download. Nothing is installed until that happened, and no progress is
 * simulated. Test history is read from `test_runs`; every stored row names what
 * produced it (inference, file inspection or demo fixture).
 */
export const useModelStore = create<ModelState>()((set, get) => ({
  models: modelCatalog,
  testRuns: demoFixturesEnabled ? demoTestRuns : [],
  installedFiles: [],
  downloads: {},
  storage: demoFixturesEnabled ? "ready" : "loading",
  storageError: null,

  hydrate: async () => {
    if (demoFixturesEnabled) {
      set({ storage: "ready" });
      return;
    }
    if (!canManageModelFiles()) {
      set({
        storage: "unavailable",
        storageError: "浏览器预览不读写模型文件；请在桌面应用中下载与管理模型。",
      });
      return;
    }

    ensureProgressSubscription();
    set({ storage: "loading", storageError: null });
    try {
      const files = await listModelFiles();
      const runs = await listTestRuns();
      set((state) => ({
        installedFiles: files,
        models: withInstalledFlags(state.models, files),
        testRuns: runs,
        storage: "ready",
        storageError: null,
      }));
    } catch (error) {
      set({ storage: statusFromError(error), storageError: describeError(error) });
    }
  },

  downloadVariant: async (modelId, variantId, directory) => {
    const model = get().models.find((item) => item.id === modelId);
    const variant = model?.variants.find((item) => item.id === variantId);
    if (!model || !variant) return;
    if (variant.sha256 === null) {
      throw new Error("这个变体没有可核对的 SHA-256，下载保持禁用。");
    }

    const key = downloadKey(modelId, variantId);
    set((state) => ({
      downloads: {
        ...state.downloads,
        [key]: {
          modelId,
          variantId,
          downloaded: 0,
          total: variant.sizeBytes,
          state: "downloading",
        },
      },
    }));

    try {
      await downloadModel({
        modelId,
        variantId,
        category: model.category,
        directory,
        files: variant.files,
        url: modelDownloadUrl(
          variant.downloadUrl,
          useAppStore.getState().settings.downloadSource,
        ),
        sizeBytes: variant.sizeBytes,
        sha256: variant.sha256,
      });
      await get().hydrate();
    } catch (error) {
      const cancelled = isDownloadCancelled(error);
      set((state) => ({
        downloads: {
          ...state.downloads,
          [key]: {
            ...(state.downloads[key] ?? {
              modelId,
              variantId,
              downloaded: 0,
              total: variant.sizeBytes,
            }),
            // A cancel keeps `.part`, so the variant is paused and resumable.
            state: cancelled ? "cancelled" : "failed",
          },
        },
      }));
      if (cancelled) return;
      throw error;
    }
  },

  cancelVariantDownload: async (modelId, variantId) => {
    await cancelModelDownload(modelId, variantId);
  },

  downloadVariantViaMirror: async (modelId, variantId, directory) => {
    useAppStore.getState().updateSettings({ downloadSource: "mirror" });
    await get().downloadVariant(modelId, variantId, directory);
  },

  uninstallVariant: async (modelId, variantId, directory) => {
    if (demoFixturesEnabled) {
      set((state) => ({
        installedFiles: state.installedFiles.filter(
          (file) => !(file.modelId === modelId && file.variantId === variantId),
        ),
        models: state.models.map((model) =>
          model.id !== modelId
            ? model
            : {
                ...model,
                variants: model.variants.map((variant) =>
                  variant.id === variantId ? { ...variant, installed: false } : variant,
                ),
              },
        ),
      }));
      return;
    }

    await removeModelFiles(modelId, variantId, directory);
    await get().hydrate();
  },

  setDefaultVariant: (modelId, variantId) =>
    set((state) => ({
      models: state.models.map((model) =>
        model.id === modelId ? { ...model, defaultVariantId: variantId } : model,
      ),
    })),

  addTestRun: (run) => set((state) => ({ testRuns: [run, ...state.testRuns].slice(0, 40) })),

  clearTestRuns: async () => {
    // The desktop history lives in SQLite; clearing only the in-memory copy
    // would show the rows again on the next launch.
    if (!demoFixturesEnabled && canManageModelFiles()) {
      await clearStoredTestRuns();
    }
    set({ testRuns: [] });
  },
}));
