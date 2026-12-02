import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppSettings } from "@/domain/types";

vi.mock("@/services/settingsService", () => ({
  settingsStorage: () => "database",
  loadSettings: vi.fn(),
  saveSettings: vi.fn(),
  getDefaultModelDirectory: vi.fn(),
}));

import {
  defaultSettings,
  LEGACY_DEFAULT_MODEL_DIRECTORY,
} from "@/domain/defaultSettings";
import {
  getDefaultModelDirectory,
  loadSettings,
  saveSettings,
} from "@/services/settingsService";
import { useAppStore } from "@/store/appStore";

const load = vi.mocked(loadSettings);
const save = vi.mocked(saveSettings);
const platformDirectory = vi.mocked(getDefaultModelDirectory);
const pristine = useAppStore.getState();

describe("appStore settings persistence", () => {
  beforeEach(() => {
    vi.useRealTimers();
    useAppStore.setState(pristine, true);
    load.mockReset();
    save.mockReset();
    platformDirectory.mockReset().mockResolvedValue(null);
    window.localStorage.clear();
  });

  it("merges the saved snapshot over the defaults and drops the old key", async () => {
    const saved: Partial<AppSettings> = { theme: "light", density: "compact" };
    load.mockResolvedValue(saved);
    window.localStorage.setItem("koesub.app", JSON.stringify({ llmApiKey: "sk-old" }));

    await useAppStore.getState().hydrate();

    const state = useAppStore.getState();
    expect(state.settings.theme).toBe("light");
    expect(state.settings.density).toBe("compact");
    expect(state.settings.cpuThreads).toBe(defaultSettings.cpuThreads);
    expect(state.settingsError).toBeNull();
    expect(window.localStorage.getItem("koesub.app")).toBeNull();
  });

  it("uses the platform's absolute model path when nothing was saved", async () => {
    load.mockResolvedValue({});
    platformDirectory.mockResolvedValue("/Users/test/KoeSubData/models");

    await useAppStore.getState().hydrate();

    expect(useAppStore.getState().settings.modelDirectory).toBe(
      "/Users/test/KoeSubData/models",
    );
  });

  it("migrates the old shell-only default to the platform path", async () => {
    vi.useFakeTimers();
    load.mockResolvedValue({ modelDirectory: LEGACY_DEFAULT_MODEL_DIRECTORY });
    platformDirectory.mockResolvedValue("/Users/test/KoeSubData/models");
    save.mockResolvedValue(undefined);

    await useAppStore.getState().hydrate();

    expect(useAppStore.getState().settings.modelDirectory).toBe(
      "/Users/test/KoeSubData/models",
    );
    await vi.advanceTimersByTimeAsync(300);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]?.[0]).toMatchObject({
      modelDirectory: "/Users/test/KoeSubData/models",
    });
  });

  it("keeps a saved model path instead of replacing it", async () => {
    load.mockResolvedValue({ modelDirectory: "D:\\KoeSubData\\models" });

    await useAppStore.getState().hydrate();

    expect(platformDirectory).not.toHaveBeenCalled();
    expect(useAppStore.getState().settings.modelDirectory).toBe("D:\\KoeSubData\\models");
  });

  it("says the read failed and keeps the defaults visible", async () => {
    load.mockRejectedValue(new Error("database is locked"));

    await useAppStore.getState().hydrate();

    const state = useAppStore.getState();
    expect(state.settingsError).toContain("读取已保存的设置失败");
    expect(state.settingsError).toContain("database is locked");
    expect(state.settings.theme).toBe(defaultSettings.theme);
  });

  it("coalesces a burst of edits into one write of the latest snapshot", async () => {
    vi.useFakeTimers();
    save.mockResolvedValue(undefined);

    useAppStore.getState().updateSettings({ theme: "light" });
    useAppStore.getState().updateSettings({ density: "compact" });
    expect(save).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(300);

    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]?.[0]).toMatchObject({ theme: "light", density: "compact" });
    expect(useAppStore.getState().settingsError).toBeNull();
  });

  it("reports a failed write instead of pretending the change was saved", async () => {
    vi.useFakeTimers();
    save.mockRejectedValue(new Error("disk full"));

    useAppStore.getState().updateSettings({ density: "compact" });
    await vi.advanceTimersByTimeAsync(300);

    const state = useAppStore.getState();
    expect(state.settingsError).toContain("设置没有写入本地数据库");
    expect(state.settingsError).toContain("disk full");
    // The edit stays on screen, labelled as session-only rather than saved.
    expect(state.settings.density).toBe("compact");
  });

  it("clears the error once a later write succeeds", async () => {
    vi.useFakeTimers();
    save.mockRejectedValueOnce(new Error("disk full"));
    useAppStore.getState().updateSettings({ theme: "light" });
    await vi.advanceTimersByTimeAsync(300);
    expect(useAppStore.getState().settingsError).not.toBeNull();

    save.mockResolvedValue(undefined);
    useAppStore.getState().updateSettings({ theme: "dark" });
    await vi.advanceTimersByTimeAsync(300);

    expect(useAppStore.getState().settingsError).toBeNull();
  });
});
