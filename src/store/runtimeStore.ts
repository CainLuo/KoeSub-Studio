import { create } from "zustand";
import type { RuntimeComponent } from "@/domain/types";
import { useAppStore } from "@/store/appStore";
import {
  canInstallRuntimes,
  cancelRuntimeInstall,
  installRuntime,
  isRuntimeInstallCancelled,
  listRuntimes,
  listenRuntimeProgress,
  removeRuntime,
  type RuntimeProgressStage,
} from "@/services/runtimeService";

export type RuntimeListStatus = "idle" | "loading" | "ready" | "unavailable" | "failed";

export interface RuntimeProgressState {
  downloaded: number;
  total: number;
  stage: RuntimeProgressStage;
}

interface RuntimeState {
  components: RuntimeComponent[];
  status: RuntimeListStatus;
  /** Why the list cannot be read here, or why it failed. */
  error: string | null;
  /** Component id whose install is running right now. */
  installing: string | null;
  progress: RuntimeProgressState | null;
  /** Per-component failure or cancel note; never a fake success. */
  componentErrors: Record<string, string>;
  /** True when the last attempt failed on the official source, not on a cancel. */
  mirrorFallbacks: Record<string, boolean>;
  hydrate: () => Promise<void>;
  install: (componentId: string) => Promise<void>;
  /** Switches the saved source to the mirror and installs again. */
  retryWithMirror: (componentId: string) => Promise<void>;
  cancel: (componentId: string) => Promise<void>;
  remove: (componentId: string) => Promise<void>;
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Install state for the local runtimes. Everything shown comes from the
 * backend: `list_runtimes` reads the database and checks the binaries are still
 * on disk. The browser preview reports `unavailable` instead of inventing an
 * installed runtime.
 */
export const useRuntimeStore = create<RuntimeState>()((set, get) => ({
  components: [],
  status: "idle",
  error: null,
  installing: null,
  progress: null,
  componentErrors: {},
  mirrorFallbacks: {},

  hydrate: async () => {
    if (!canInstallRuntimes()) {
      set({
        status: "unavailable",
        error: "浏览器预览不安装运行时；请在桌面应用中一键安装基础运行环境。",
      });
      return;
    }
    set({ status: "loading" });
    try {
      const components = await listRuntimes();
      set({ components, status: "ready", error: null });
    } catch (error) {
      set({ status: "failed", error: `读取运行时状态失败：${describe(error)}` });
    }
  },

  install: async (componentId) => {
    if (get().installing) return;
    set((state) => ({
      installing: componentId,
      progress: null,
      componentErrors: { ...state.componentErrors, [componentId]: "" },
      mirrorFallbacks: { ...state.mirrorFallbacks, [componentId]: false },
    }));

    const source = useAppStore.getState().settings.downloadSource;
    const stopListening = await listenRuntimeProgress((event) => {
      if (event.componentId !== componentId) return;
      set({
        progress: {
          downloaded: event.downloaded,
          total: event.total,
          stage: event.stage,
        },
      });
    });

    try {
      const installed = await installRuntime(componentId, source);
      set((state) => ({
        components: state.components.map((component) =>
          component.id === componentId ? installed : component,
        ),
      }));
    } catch (error) {
      const cancelled = isRuntimeInstallCancelled(error);
      const message = cancelled
        ? "安装已取消；已下载的部分保留，再次点击可继续。"
        : describe(error);
      set((state) => ({
        componentErrors: { ...state.componentErrors, [componentId]: message },
        mirrorFallbacks: {
          ...state.mirrorFallbacks,
          // A cancel is not a network failure; offering the mirror there would
          // just move the same pause to another host.
          [componentId]: !cancelled && source === "official",
        },
      }));
    } finally {
      stopListening();
      set({ installing: null, progress: null });
    }
  },

  retryWithMirror: async (componentId) => {
    useAppStore.getState().updateSettings({ downloadSource: "mirror" });
    await get().install(componentId);
  },

  cancel: async (componentId) => {
    await cancelRuntimeInstall(componentId);
  },

  remove: async (componentId) => {
    try {
      await removeRuntime(componentId);
      set((state) => ({
        components: state.components.map((component) =>
          component.id === componentId
            ? {
                ...component,
                status: "not_installed",
                installedPath: null,
                installedBytes: null,
                installedAt: null,
              }
            : component,
        ),
        componentErrors: { ...state.componentErrors, [componentId]: "" },
        mirrorFallbacks: { ...state.mirrorFallbacks, [componentId]: false },
      }));
    } catch (error) {
      set((state) => ({
        componentErrors: { ...state.componentErrors, [componentId]: describe(error) },
      }));
    }
  },
}));
