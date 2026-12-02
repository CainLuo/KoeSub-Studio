import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { AsrEngineStatus, TranscriptionProgress } from "@/domain/types";

export const TRANSCRIPTION_PROGRESS_EVENT = "transcription-progress";

/** Raised when recognition cannot run here at all (browser preview). */
export class AsrUnavailableError extends Error {}

export interface TranscriptionOutcome {
  projectId: string;
  cueCount: number;
  modelName: string;
  durationMs: number;
}

export function canTranscribe(): boolean {
  return isTauri();
}

function assertDesktop(): void {
  if (!isTauri()) {
    throw new AsrUnavailableError(
      "浏览器预览不能运行识别；请在桌面应用中选择视频并识别。",
    );
  }
}

/** What the backend measured: binary, version, model file and the next step. */
export async function getAsrEngineStatus(): Promise<AsrEngineStatus> {
  assertDesktop();
  return invoke<AsrEngineStatus>("asr_engine_status");
}

/**
 * Extracts the audio, runs whisper.cpp and stores the cues. Resolves only after
 * the cue rows were written; rejects with the real reason otherwise.
 */
export async function transcribeProject(projectId: string): Promise<TranscriptionOutcome> {
  assertDesktop();
  return invoke<TranscriptionOutcome>("transcribe_project", { projectId });
}

export async function cancelTranscription(projectId: string): Promise<boolean> {
  assertDesktop();
  return invoke<boolean>("cancel_transcription", { projectId });
}

/** Real progress from whisper.cpp's own percentage output. */
export async function listenTranscriptionProgress(
  handler: (progress: TranscriptionProgress) => void,
): Promise<UnlistenFn> {
  assertDesktop();
  return listen<TranscriptionProgress>(TRANSCRIPTION_PROGRESS_EVENT, (event) =>
    handler(event.payload),
  );
}
