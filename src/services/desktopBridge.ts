import { invoke, isTauri } from "@tauri-apps/api/core";

/** Mirrors the `BuildInfo` struct returned by `src-tauri/src/lib.rs`. */
export interface DesktopBuildInfo {
  appVersion: string;
  osFamily: string;
  osName: string;
  cpuArchitecture: string;
  logicalCores: number;
  debugBuild: boolean;
}

/**
 * Returns real build facts when running inside Tauri, and `null` in the browser
 * preview used during UI development. Never fabricates a desktop response.
 */
export async function fetchDesktopBuildInfo(): Promise<DesktopBuildInfo | null> {
  if (!isTauri()) return null;
  try {
    return await invoke<DesktopBuildInfo>("get_build_info");
  } catch (error) {
    console.warn("Failed to read desktop build info", error);
    return null;
  }
}

export function isDesktopRuntime(): boolean {
  return isTauri();
}
