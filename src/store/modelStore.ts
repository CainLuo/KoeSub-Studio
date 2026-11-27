import { create } from "zustand";
import type { ModelRecord, TestRun } from "@/domain/types";
import { modelCatalog } from "@/data/modelCatalog";
import { mockTestRuns } from "@/data/mockData";
import { useAppStore } from "@/store/appStore";

const downloadTimers = new Map<string, ReturnType<typeof setInterval>>();
const verifyTimers = new Map<string, ReturnType<typeof setTimeout>>();

function variantKey(modelId: string, variantId: string): string {
  return `${modelId}:${variantId}`;
}

function stopTimers(modelId: string, variantId: string): void {
  const key = variantKey(modelId, variantId);
  const downloadTimer = downloadTimers.get(key);
  if (downloadTimer) {
    clearInterval(downloadTimer);
    downloadTimers.delete(key);
  }
  const verifyTimer = verifyTimers.get(key);
  if (verifyTimer) {
    clearTimeout(verifyTimer);
    verifyTimers.delete(key);
  }
}

interface ModelState {
  models: ModelRecord[];
  testRuns: TestRun[];
  startDownload: (modelId: string, variantId: string) => void;
  pauseDownload: (modelId: string, variantId: string) => void;
  resumeDownload: (modelId: string, variantId: string) => void;
  cancelDownload: (modelId: string, variantId: string) => void;
  removeVariant: (modelId: string, variantId: string) => void;
  setDefaultVariant: (modelId: string, variantId: string) => void;
  addTestRun: (run: TestRun) => void;
  clearTestRuns: () => void;
}

/**
 * Model installation state.
 *
 * Downloads are simulated in Phase 1. Progress writes are intentionally isolated
 * to the affected variant so a long download never re-renders unrelated pages.
 */
export const useModelStore = create<ModelState>()((set, get) => {
  const patchVariant = (
    modelId: string,
    variantId: string,
    patch: Partial<ModelRecord["variants"][number]>,
  ) => {
    set((state) => ({
      models: state.models.map((model) =>
        model.id !== modelId
          ? model
          : {
              ...model,
              variants: model.variants.map((variant) =>
                variant.id !== variantId ? variant : { ...variant, ...patch },
              ),
            },
      ),
    }));
  };

  const beginDownload = (modelId: string, variantId: string) => {
    const key = variantKey(modelId, variantId);
    stopTimers(modelId, variantId);
    const timer = setInterval(() => {
      const model = get().models.find((item) => item.id === modelId);
      const variant = model?.variants.find((item) => item.id === variantId);
      if (!model || !variant) {
        stopTimers(modelId, variantId);
        return;
      }
      const current = variant.downloadProgress ?? 0;
      if (current >= 97) {
        clearInterval(timer);
        downloadTimers.delete(key);
        patchVariant(modelId, variantId, {
          downloadState: "verifying",
          downloadProgress: 99,
        });
        const verify = setTimeout(() => {
          patchVariant(modelId, variantId, {
            downloadState: "idle",
            downloadProgress: 100,
            installed: true,
          });
          verifyTimers.delete(key);
          useAppStore.getState().pushToast({
            tone: "good",
            title: `${model.name} 已安装`,
            description: `${variantId} 通过 SHA256 校验（模拟流程）。`,
          });
        }, 900);
        verifyTimers.set(key, verify);
        return;
      }
      const step = 2 + Math.random() * 4;
      patchVariant(modelId, variantId, {
        downloadProgress: Math.min(97, current + step),
      });
    }, 420);
    downloadTimers.set(key, timer);
  };

  return {
    models: modelCatalog,
    testRuns: mockTestRuns,

    startDownload: (modelId, variantId) => {
      const model = get().models.find((item) => item.id === modelId);
      const variant = model?.variants.find((item) => item.id === variantId);
      if (!model || !variant) return;
      patchVariant(modelId, variantId, {
        downloadState: "downloading",
        downloadProgress: variant.downloadProgress && variant.downloadProgress < 100 ? variant.downloadProgress : 0,
      });
      beginDownload(modelId, variantId);
      useAppStore.getState().pushToast({
        tone: "info",
        title: `开始下载 ${model.name}`,
        description: `${variant.quantization.toUpperCase()} · 支持断点续传（模拟）。`,
      });
    },

    pauseDownload: (modelId, variantId) => {
      stopTimers(modelId, variantId);
      patchVariant(modelId, variantId, { downloadState: "paused" });
    },

    resumeDownload: (modelId, variantId) => {
      patchVariant(modelId, variantId, { downloadState: "downloading" });
      beginDownload(modelId, variantId);
    },

    cancelDownload: (modelId, variantId) => {
      stopTimers(modelId, variantId);
      patchVariant(modelId, variantId, {
        downloadState: "idle",
        downloadProgress: 0,
      });
    },

    removeVariant: (modelId, variantId) => {
      stopTimers(modelId, variantId);
      patchVariant(modelId, variantId, {
        installed: false,
        downloadState: "idle",
        downloadProgress: 0,
      });
      const model = get().models.find((item) => item.id === modelId);
      useAppStore.getState().pushToast({
        tone: "neutral",
        title: `已删除 ${model?.name ?? "模型"} 文件`,
        description: "共享推理引擎不会被删除。",
      });
    },

    setDefaultVariant: (modelId, variantId) =>
      set((state) => ({
        models: state.models.map((model) =>
          model.id === modelId ? { ...model, defaultVariantId: variantId } : model,
        ),
      })),

    addTestRun: (run) => set((state) => ({ testRuns: [run, ...state.testRuns].slice(0, 40) })),

    clearTestRuns: () => set({ testRuns: [] }),
  };
});
