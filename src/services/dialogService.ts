import { isTauri } from "@tauri-apps/api/core";
import { open, type OpenDialogOptions } from "@tauri-apps/plugin-dialog";

/**
 * Raised when the OS dialog cannot be shown at all, e.g. in the browser
 * preview. It is distinct from a cancelled pick: neither invents a path.
 */
export class FilePickerUnavailableError extends Error {}

/** Containers FFprobe is expected to handle; the picker only narrows browsing. */
const mediaExtensions = [
  "mkv",
  "mp4",
  "m4v",
  "mov",
  "webm",
  "avi",
  "ts",
  "m2ts",
  "flac",
  "wav",
  "m4a",
  "aac",
  "mp3",
  "opus",
  "ogg",
];

/** True when a native dialog exists in this runtime (desktop shell only). */
export function canPickFiles(): boolean {
  return isTauri();
}

function assertDesktop(message: string): void {
  if (!isTauri()) throw new FilePickerUnavailableError(message);
}

/** One selection, path only; a cancelled dialog yields `null`. */
async function openOnePath(options: OpenDialogOptions): Promise<string | null> {
  const selected = await open({ ...options, multiple: false });
  return typeof selected === "string" ? selected : null;
}

/**
 * Opens the OS file dialog. Nothing is read or copied here — the path is a
 * reference that `inspectMediaPath` verifies before a project is created.
 */
export async function pickMediaFile(): Promise<string | null> {
  assertDesktop("浏览器预览没有系统文件选择器；请在桌面应用中新建项目。");
  return openOnePath({
    title: "选择视频或音频文件",
    directory: false,
    filters: [{ name: "视频与音频", extensions: mediaExtensions }],
  });
}

/** Subtitle files the importer can parse. */
const subtitleExtensions = ["srt", "ass", "ssa"];

/**
 * Opens the OS file dialog for a subtitle to import. The path is only a
 * reference: `readSubtitleFile` reads the bytes and reports an unsupported
 * encoding instead of guessing.
 */
export async function pickSubtitleFile(): Promise<string | null> {
  assertDesktop("浏览器预览没有系统文件选择器；请在桌面应用中导入字幕。");
  return openOnePath({
    title: "选择字幕文件",
    directory: false,
    filters: [{ name: "字幕", extensions: subtitleExtensions }],
  });
}

/** Opens the OS directory dialog for settings that store a folder. */export async function pickDirectory(title: string): Promise<string | null> {
  assertDesktop("浏览器预览没有系统目录选择器；请在桌面应用中选择目录。");
  return openOnePath({ title, directory: true });
}
