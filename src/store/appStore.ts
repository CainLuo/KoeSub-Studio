import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { AppSettings } from "@/domain/types";
import { defaultSettings } from "@/domain/defaultSettings";
import type { Tone } from "@/domain/labels";

export interface Toast {
  id: string;
  title: string;
  description?: string;
  tone: Tone;
}

interface AppState {
  settings: AppSettings;
  commandPaletteOpen: boolean;
  sidebarCollapsed: boolean;
  toasts: Toast[];
  updateSettings: (patch: Partial<AppSettings>) => void;
  resetSettings: () => void;
  setCommandPaletteOpen: (open: boolean) => void;
  toggleSidebar: () => void;
  pushToast: (toast: Omit<Toast, "id">) => string;
  dismissToast: (id: string) => void;
}

let toastSequence = 0;

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      settings: defaultSettings,
      commandPaletteOpen: false,
      sidebarCollapsed: false,
      toasts: [],
      updateSettings: (patch) =>
        set((state) => ({ settings: { ...state.settings, ...patch } })),
      resetSettings: () => set({ settings: defaultSettings }),
      setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
      toggleSidebar: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
      pushToast: (toast) => {
        toastSequence += 1;
        const id = `toast-${toastSequence}`;
        set((state) => ({ toasts: [...state.toasts, { ...toast, id }] }));
        return id;
      },
      dismissToast: (id) =>
        set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) })),
    }),
    {
      name: "koesub.app",
      // Toasts and transient panels must not survive a reload.
      partialize: (state) => ({
        settings: state.settings,
        sidebarCollapsed: state.sidebarCollapsed,
      }),
      // Older builds stored `llmApiKey` (and other removed fields). Merge only
      // the known settings so stale secrets never reach the UI.
      merge: (persisted, current) => {
        const saved = persisted as
          | { settings?: Partial<AppSettings> & { llmApiKey?: unknown }; sidebarCollapsed?: boolean }
          | undefined;
        const savedSettings = { ...saved?.settings };
        delete savedSettings.llmApiKey;
        return {
          ...current,
          sidebarCollapsed: saved?.sidebarCollapsed ?? current.sidebarCollapsed,
          settings: { ...current.settings, ...savedSettings },
        };
      },
      // Rewrite the persisted snapshot once so a key stored by an older build
      // does not linger in localStorage.

      onRehydrateStorage: () => () => {
        const raw = localStorage.getItem("koesub.app");
        if (!raw) return;
        try {
          const parsed: unknown = JSON.parse(raw);
          const snapshot = parsed as {
            state?: { settings?: { llmApiKey?: unknown } };
          };
          const savedSettings = snapshot.state?.settings;
          if (typeof savedSettings?.llmApiKey === "string" && savedSettings.llmApiKey !== "") {
            delete savedSettings.llmApiKey;
            localStorage.setItem("koesub.app", JSON.stringify(snapshot));
          }
        } catch (error) {
          // A corrupt snapshot falls back to defaults; log without touching it.
          console.warn("无法解析已保存的设置，已回退到默认值。", error);
        }
      },
    },
  ),
);
