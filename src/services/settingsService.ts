import { invoke, isTauri } from "@tauri-apps/api/core";
import type { AppSettings } from "@/domain/types";
import { defaultSettings } from "@/domain/defaultSettings";

/** Where this environment keeps the settings snapshot. */
export type SettingsStorage = "database" | "browser";

const PREVIEW_KEY = "koesub.settings";

/**
 * The desktop app writes settings to SQLite. The browser preview has no
 * database, so it uses localStorage — real storage, but not the app's data
 * directory. Nothing here reports success for a write that did not happen.
 */
export function settingsStorage(): SettingsStorage {
  return isTauri() ? "database" : "browser";
}

/**
 * Keeps only the keys the current `AppSettings` knows about, so a field removed
 * by an older build — or a stale secret such as `llmApiKey` — can never reach
 * the UI.
 */
function knownSettings(saved: unknown): Partial<AppSettings> {
  if (typeof saved !== "object" || saved === null) return {};
  const stored = saved as Record<string, unknown>;
  const known: Record<string, unknown> = {};
  for (const key of Object.keys(defaultSettings)) {
    if (key in stored) known[key] = stored[key];
  }
  return known as Partial<AppSettings>;
}

/**
 * Reads the saved snapshot. An empty object means "nothing saved yet": the
 * caller keeps its defaults instead of pretending the user chose them.
 */
export async function loadSettings(): Promise<Partial<AppSettings>> {
  if (!isTauri()) {
    const raw = window.localStorage.getItem(PREVIEW_KEY);
    if (!raw) return {};
    try {
      return knownSettings(JSON.parse(raw));
    } catch (error) {
      // A corrupt preview snapshot falls back to defaults; it is never trusted.
      console.warn("浏览器预览的设置无法解析，已回退到默认值。", error);
      return {};
    }
  }
  return knownSettings(await invoke<unknown>("load_settings"));
}

/**
 * The first-run model directory in this platform's own form. The browser
 * preview has no home directory, so it reports `null` instead of guessing one.
 */
export async function getDefaultModelDirectory(): Promise<string | null> {
  if (!isTauri()) return null;
  return invoke<string>("default_model_directory");
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  if (!isTauri()) {
    window.localStorage.setItem(PREVIEW_KEY, JSON.stringify(settings));
    return;
  }
  await invoke("save_settings", { settingsValue: settings });
}
