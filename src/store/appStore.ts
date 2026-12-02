import { create } from "zustand";
import type { AppSettings } from "@/domain/types";
import {
  defaultSettings,
  LEGACY_DEFAULT_MODEL_DIRECTORY,
} from "@/domain/defaultSettings";
import type { Tone } from "@/domain/labels";
import {
  getDefaultModelDirectory,
  loadSettings,
  saveSettings,
  settingsStorage,
} from "@/services/settingsService";

export interface Toast {
  id: string;
  title: string;
  description?: string;
  tone: Tone;
}

interface AppState {
  settings: AppSettings;
  /** Set only when reading or writing the stored settings failed. */
  settingsError: string | null;
  sidebarCollapsed: boolean;
  toasts: Toast[];
  /** Loads the saved settings once per launch. */
  hydrate: () => Promise<void>;
  updateSettings: (patch: Partial<AppSettings>) => void;
  resetSettings: () => void;
  toggleSidebar: () => void;
  pushToast: (toast: Omit<Toast, "id">) => string;
  dismissToast: (id: string) => void;
}

/** Window layout is UI state, not a setting: it stays local to this machine. */
const LAYOUT_KEY = "koesub.layout";
/** Settings lived here before the `settings` table was wired up. */
const LEGACY_SETTINGS_KEY = "koesub.app";

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function readSidebarCollapsed(): boolean {
  try {
    const raw = window.localStorage.getItem(LAYOUT_KEY);
    if (!raw) return false;
    const parsed: unknown = JSON.parse(raw);
    return (parsed as { sidebarCollapsed?: unknown }).sidebarCollapsed === true;
  } catch (error) {
    console.warn("无法读取窗口布局，已使用默认展开。", error);
    return false;
  }
}

let layoutTimer: ReturnType<typeof setTimeout> | null = null;

function persistLayout(sidebarCollapsed: boolean): void {
  if (layoutTimer) clearTimeout(layoutTimer);
  layoutTimer = setTimeout(() => {
    layoutTimer = null;
    try {
      window.localStorage.setItem(LAYOUT_KEY, JSON.stringify({ sidebarCollapsed }));
    } catch (error) {
      // A layout that cannot be saved is cosmetic; the session still works.
      console.warn("无法保存窗口布局。", error);
    }
  }, 200);
}

let settingsTimer: ReturnType<typeof setTimeout> | null = null;

/** Coalesces a burst of changes into one write, and surfaces a write failure. */
function scheduleSettingsSave(settings: AppSettings): void {
  if (settingsTimer) clearTimeout(settingsTimer);
  settingsTimer = setTimeout(() => {
    settingsTimer = null;
    void saveSettings(settings).then(
      () => useAppStore.setState({ settingsError: null }),
      (error: unknown) => {
        const where = settingsStorage() === "database" ? "本地数据库" : "浏览器存储";
        useAppStore.setState({
          settingsError: `设置没有写入${where}：${describeError(error)}。界面上的改动只在本次运行有效。`,
        });
      },
    );
  }, 300);
}

let toastSequence = 0;

export const useAppStore = create<AppState>()((set, get) => ({
  settings: defaultSettings,
  settingsError: null,
  sidebarCollapsed: readSidebarCollapsed(),
  toasts: [],

  hydrate: async () => {
    // The old snapshot may still carry a removed API key; it is not read again.
    window.localStorage.removeItem(LEGACY_SETTINGS_KEY);
    try {
      const saved = await loadSettings();
      // The first run gets the platform's absolute path: `~/KoeSubData/models`
      // is a macOS/Linux spelling, while Windows needs `C:\Users\…`. A saved
      // legacy default is migrated once; a custom path the user chose stays.
      const legacy =
        !saved.modelDirectory ||
        saved.modelDirectory === LEGACY_DEFAULT_MODEL_DIRECTORY;
      let modelDirectory = legacy ? undefined : saved.modelDirectory;
      if (legacy) {
        try {
          modelDirectory = (await getDefaultModelDirectory()) ?? undefined;
        } catch (error) {
          // The backend still expands `~`; a missing home directory only means
          // the default stays in its shell form.
          console.warn("无法读取平台默认模型目录，沿用默认值。", error);
        }
      }
      set((state) => ({
        settings: {
          ...state.settings,
          ...saved,
          ...(modelDirectory ? { modelDirectory } : {}),
        },
        settingsError: null,
      }));
      // Persist the migration so the stored snapshot holds a real path too.
      if (legacy && modelDirectory) scheduleSettingsSave(get().settings);
    } catch (error) {
      set({
        settingsError: `读取已保存的设置失败：${describeError(error)}。当前显示默认值。`,
      });
    }
  },

  updateSettings: (patch) => {
    set((state) => ({ settings: { ...state.settings, ...patch } }));
    scheduleSettingsSave(get().settings);
  },

  resetSettings: () => {
    set({ settings: defaultSettings });
    scheduleSettingsSave(get().settings);
  },

  toggleSidebar: () =>
    set((state) => {
      const sidebarCollapsed = !state.sidebarCollapsed;
      persistLayout(sidebarCollapsed);
      return { sidebarCollapsed };
    }),

  pushToast: (toast) => {
    toastSequence += 1;
    const id = `toast-${toastSequence}`;
    set((state) => ({ toasts: [...state.toasts, { ...toast, id }] }));
    return id;
  },

  dismissToast: (id) =>
    set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) })),
}));
