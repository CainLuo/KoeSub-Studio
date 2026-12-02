import { create } from "zustand";
import type { ModelRecord } from "@/domain/types";
import { modelCatalog } from "@/data/modelCatalog";
import { modelDownloadUrl } from "@/domain/downloadSource";
import { useAppStore } from "@/store/appStore";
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
  /** Rows from `model_files`; the only evidence that a variant is installed. */
  installedFiles: InstalledModelFile[];
  /** Live byte progress per `${modelId}::${variantId}`. */
  downloads: Record<string, ModelDownloadProgress>;
  storage: ModelStorageStatus;
  storageError: string | null;
  hydrate: () => Promise<void>;
  downloadVariant: (modelId: string, variantId: string, directory: string) => Promise<void>;
  downloadVariantViaMirror: (
    modelId: string,
    variantId: string,
    directory: string,
  ) => Promise<void>;
  cancelVariantDownload: (modelId: string, variantId: string) => Promise<void>;
  uninstallVariant: (modelId: string, variantId: string, directory: string) => Promise<void>;
}

export function downloadKey(modelId: string, variantId: string): string {
  return `${modelId}::${variantId}`;
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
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

function ensureProgressSubscription(): void {
  if (!canManageModelFiles() || progressSubscription) return;
  progressSubscription = listenDownloadProgress((progress) => {
    useModelStore.setState((state) => ({
      downloads: {
        ...state.downloads,
        [downloadKey(progress.modelId, progress.variantId)]: progress,
      },
    }));
  }).catch(() => {
    // Without the event bridge the download still works; only live progress is lost.
    progressSubscription = null;
  });
}

export const useModelStore = create<ModelState>()((set, get) => ({
  models: modelCatalog,
  installedFiles: [],
  downloads: {},
  storage: "loading",
  storageError: null,

  hydrate: async () => {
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
      set((state) => ({
        installedFiles: files,
        models: withInstalledFlags(state.models, files),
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
      throw new Error("这个模型文件的 SHA-256 尚未实测，下载保持禁用。");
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
        files: [variant.fileName],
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
            state: cancelled ? "cancelled" : "failed",
          },
        },
      }));
      if (cancelled) return;
      throw error;
    }
  },

  downloadVariantViaMirror: async (modelId, variantId, directory) => {
    useAppStore.getState().updateSettings({ downloadSource: "mirror" });
    await get().downloadVariant(modelId, variantId, directory);
  },

  cancelVariantDownload: async (modelId, variantId) => {
    await cancelModelDownload(modelId, variantId);
  },

  uninstallVariant: async (modelId, variantId, directory) => {
    await removeModelFiles(modelId, variantId, directory);
    await get().hydrate();
  },
}));
