import { invoke, isTauri } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { downloadTextFile } from "@/domain/srt";

/** Where the file ended up: written through the OS dialog, or a browser download. */
export type ExportResult =
  | { mode: "file"; path: string; bytes: number }
  | { mode: "download" }
  | { mode: "cancelled" };

/**
 * Saves one subtitle file.
 *
 * In the desktop shell the user picks the location in the OS save dialog and the
 * Rust side writes the exact bytes; the browser preview falls back to a
 * download, which is the only file path a web page has. A cancelled dialog
 * writes nothing.
 */
export async function saveSubtitleFile(
  fileName: string,
  contents: string,
): Promise<ExportResult> {
  if (!isTauri()) {
    downloadTextFile(fileName, contents);
    return { mode: "download" };
  }

  const path = await save({
    title: "保存字幕",
    defaultPath: fileName,
    filters: [{ name: "SRT 字幕", extensions: ["srt"] }],
  });
  if (typeof path !== "string" || path.trim().length === 0) {
    return { mode: "cancelled" };
  }

  try {
    const written = await invoke<{ bytes: number; path: string }>("write_subtitle_file", {
      path,
      contents,
    });
    return { mode: "file", path: written.path, bytes: written.bytes };
  } catch (error) {
    throw error instanceof Error ? error : new Error(String(error));
  }
}

/** True when the app can show an OS save dialog (desktop shell only). */
export function canChooseSaveLocation(): boolean {
  return isTauri();
}
