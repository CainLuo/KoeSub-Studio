import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  TranslationEngineStatus,
  TranslationOutcome,
  TranslationProgress,
} from "@/domain/types";

export const TRANSLATION_PROGRESS_EVENT = "translation-progress";

/** True when the desktop backend can run llama.cpp. */
export function canTranslate(): boolean {
  return isTauri();
}

function assertDesktop(): void {
  if (!isTauri()) {
    throw new Error("浏览器预览不能运行本地翻译；请在桌面应用中使用。");
  }
}

/** What the backend measured: llama-server, translation model and next step. */
export async function getTranslationEngineStatus(): Promise<TranslationEngineStatus> {
  assertDesktop();
  return invoke<TranslationEngineStatus>("translation_engine_status");
}

/** Translates every recognized line and stores the Chinese in `chinese`. */
export async function translateProject(projectId: string): Promise<TranslationOutcome> {
  assertDesktop();
  return invoke<TranslationOutcome>("translate_project", { projectId });
}

/** Stops after the batch that is already running. */
export async function cancelTranslation(projectId: string): Promise<boolean> {
  assertDesktop();
  return invoke<boolean>("cancel_translation", { projectId });
}

/** Real progress from the backend: completed batches over the cue count. */
export async function listenTranslationProgress(
  handler: (progress: TranslationProgress) => void,
): Promise<UnlistenFn> {
  assertDesktop();
  return listen<TranslationProgress>(TRANSLATION_PROGRESS_EVENT, (event) =>
    handler(event.payload),
  );
}
