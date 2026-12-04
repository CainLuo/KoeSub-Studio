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
    title: "保存识别结果",
    defaultPath: fileName,
    filters: [saveFilter(fileName)],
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

/**
 * The dialog filter for one file name. A subtitle name always carries its
 * extension, so the filter follows the name instead of guessing from the
 * caller.
 */
function saveFilter(fileName: string): { name: string; extensions: string[] } {
  const extension = fileName.split(".").pop()?.toLowerCase() ?? "";
  if (extension === "txt") return { name: "纯文本", extensions: ["txt"] };
  if (extension === "ass") return { name: "ASS 字幕", extensions: ["ass"] };
  return { name: "SRT 字幕", extensions: ["srt"] };
}

/** True when the app can show an OS save dialog (desktop shell only). */
export function canChooseSaveLocation(): boolean {
  return isTauri();
}

/** One file of a batch export: a bare name plus the exact bytes to write. */
export interface ExportFile {
  fileName: string;
  contents: string;
}

export type BatchExportResult =
  | { mode: "directory"; directory: string; written: Array<{ path: string; bytes: number }> }
  | { mode: "download" };

/**
 * Names that a batch export into `directory` would replace. Nothing is written,
 * so the UI can ask before overwriting.
 */
export async function planSubtitleExport(
  directory: string,
  files: ExportFile[],
): Promise<string[]> {
  const plan = await invoke<{ directory: string; existing: string[] }>("plan_subtitle_export", {
    directory,
    files,
  });
  return plan.existing;
}

/**
 * Writes the whole batch into one directory. The browser preview has no folder
 * picker, so it downloads each file rather than pretending to choose a folder.
 */
export async function exportSubtitleBatch(
  directory: string,
  files: ExportFile[],
  overwrite: boolean,
): Promise<BatchExportResult> {
  if (!isTauri()) {
    for (const file of files) downloadTextFile(file.fileName, file.contents);
    return { mode: "download" };
  }

  const result = await invoke<{
    directory: string;
    written: Array<{ bytes: number; path: string }>;
  }>("export_subtitles", { directory, files, overwrite });
  return { mode: "directory", directory: result.directory, written: result.written };
}
