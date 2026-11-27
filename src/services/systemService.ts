import type { HardwareProfile } from "@/domain/types";

/**
 * Hardware probing belongs to the Rust backend (`get_hardware_profile`, Phase 2).
 * Until that command exists there is no measured profile, so every surface must
 * render 「未检测」 instead of invented CPU, memory or GPU values.
 */
export const hardwareProfile: HardwareProfile | null = null;

/** Logical cores the WebView reports; not a substitute for real detection. */
export const reportedLogicalCores = Math.max(1, navigator.hardwareConcurrency || 1);
