import { invoke, isTauri } from "@tauri-apps/api/core";
import type { HardwareProfile } from "@/domain/types";

/** Mirrors the `HardwareProfile` struct returned by `src-tauri/src/hardware.rs`. */
interface DesktopHardwareProfile {
  osName: string | null;
  osVersion: string | null;
  cpuModel: string | null;
  cpuArchitecture: string;
  cpuCores: number;
  memoryGb: number;
  gpuModel: string | null;
  acceleration: string[];
  detectedAtMs: number;
  dataSource: "detected";
}

/**
 * Raised when the probe cannot run at all, e.g. in the browser preview. It is a
 * distinct state from a probe that ran and failed: neither invents a profile.
 */
export class HardwareProbeUnavailableError extends Error {}

/**
 * Reads the measured hardware profile from the Rust backend. Throws instead of
 * returning a half-filled profile: the caller decides how to show 「未检测」.
 */
export async function detectHardwareProfile(): Promise<HardwareProfile> {
  if (!isTauri()) {
    throw new HardwareProbeUnavailableError(
      "浏览器预览无法读取系统信息；请在桌面应用（npm run tauri:dev）中检测。",
    );
  }

  const raw = await invoke<DesktopHardwareProfile>("get_hardware_profile");
  return {
    osName: raw.osName,
    osVersion: raw.osVersion,
    cpuModel: raw.cpuModel,
    cpuArchitecture: raw.cpuArchitecture,
    cpuCores: raw.cpuCores,
    memoryGb: raw.memoryGb,
    gpuModel: raw.gpuModel,
    acceleration: raw.acceleration,
    detectedAt: new Date(raw.detectedAtMs).toISOString(),
    dataSource: "detected",
  };
}

/** Logical cores the WebView reports; not a substitute for real detection. */
export const reportedLogicalCores = Math.max(1, navigator.hardwareConcurrency || 1);
