import { isTauri } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";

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

/**
 * Opens the OS file dialog. Returns the absolute path, or `null` when the user
 * cancels. Nothing is read or copied here — the path is a reference only.
 */
export async function pickMediaFile(): Promise<string | null> {
  if (!isTauri()) {
    throw new FilePickerUnavailableError(
      "浏览器预览没有系统文件选择器；请在桌面应用中新建项目。",
    );
  }

  const selected = await open({
    title: "选择视频或音频文件",
    multiple: false,
    directory: false,
    filters: [{ name: "视频与音频", extensions: mediaExtensions }],
  });
  return typeof selected === "string" ? selected : null;
}

/**
 * Opens the OS directory dialog. Returns the absolute path, or `null` when the
 * user cancels. The caller decides whether a relative or missing path is usable.
 */
export async function pickDirectory(title: string): Promise<string | null> {
  if (!isTauri()) {
    throw new FilePickerUnavailableError(
      "浏览器预览没有系统目录选择器；请在桌面应用中选择目录。",
    );
  }

  const selected = await open({ title, multiple: false, directory: true });
  return typeof selected === "string" ? selected : null;
}
