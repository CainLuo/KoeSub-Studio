import { invoke, isTauri } from "@tauri-apps/api/core";

/** Mirrors the `MediaPathInfo` struct returned by `src-tauri/src/media.rs`. */
export interface MediaPathInfo {
  exists: boolean;
  isFile: boolean;
}

/**
 * Raised when the path cannot be checked at all, e.g. in the browser preview.
 * It is distinct from "the file is gone": neither is reported as valid.
 */
export class MediaProbeUnavailableError extends Error {}

/** Checks the filesystem for a media path the user picked. */
export async function inspectMediaPath(path: string): Promise<MediaPathInfo> {
  if (!isTauri()) {
    throw new MediaProbeUnavailableError(
      "浏览器预览无法访问本地文件；请在桌面应用中新建项目。",
    );
  }
  return invoke<MediaPathInfo>("inspect_media_path", { path });
}
