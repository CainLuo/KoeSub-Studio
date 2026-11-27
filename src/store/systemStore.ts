import { create } from "zustand";
import type { HardwareProfile } from "@/domain/types";
import { detectHardwareProfile, HardwareProbeUnavailableError } from "@/services/systemService";

export type HardwareStatus = "idle" | "detecting" | "detected" | "unavailable" | "failed";

interface SystemState {
  profile: HardwareProfile | null;
  status: HardwareStatus;
  error: string | null;
  detect: () => Promise<void>;
}

/**
 * Device detection state. Deliberately not persisted: a cached profile would
 * outlive the machine it describes, so every launch probes again.
 *
 * `unavailable` means the probe cannot run here (browser preview); `failed`
 * means it ran and returned an error. Both keep `profile` at `null`.
 */
export const useSystemStore = create<SystemState>()((set, get) => ({
  profile: null,
  status: "idle",
  error: null,
  detect: async () => {
    if (get().status === "detecting") return;
    set({ status: "detecting", error: null });
    try {
      const profile = await detectHardwareProfile();
      set({ profile, status: "detected", error: null });
    } catch (error) {
      set({
        profile: null,
        status: error instanceof HardwareProbeUnavailableError ? "unavailable" : "failed",
        error: error instanceof Error ? error.message : String(error),
      });
    }
  },
}));
