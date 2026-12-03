import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/asrService", () => ({
  canTranscribe: () => true,
  getAsrEngineStatus: vi.fn().mockResolvedValue({
    available: true,
    binaryPath: "/opt/homebrew/bin/whisper-cli",
    version: "1.9.5",
    model: {
      modelId: "whisper-large-v3-turbo",
      variantId: "turbo-q5_0",
      fileName: "ggml-large-v3-turbo-q5_0.bin",
      sizeBytes: 574_041_195,
    },
    ffmpegPath: "/opt/homebrew/bin/ffmpeg",
    hint: null,
  }),
  cancelTranscription: vi.fn(),
  listenTranscriptionProgress: vi.fn().mockResolvedValue(() => {}),
  transcribeProject: vi.fn(),
}));

vi.mock("@/services/settingsService", () => ({
  settingsStorage: () => "database",
  loadSettings: vi.fn().mockResolvedValue({}),
  saveSettings: vi.fn().mockResolvedValue(undefined),
  getDefaultModelDirectory: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/services/runtimeService", () => ({
  canInstallRuntimes: () => true,
  listRuntimes: vi.fn().mockResolvedValue([]),
  installRuntime: vi.fn(),
  cancelRuntimeInstall: vi.fn(),
  removeRuntime: vi.fn(),
  listenRuntimeProgress: vi.fn().mockResolvedValue(() => {}),
  isRuntimeInstallCancelled: () => false,
}));

vi.mock("@/services/dialogService", () => ({
  canPickFiles: () => false,
  pickMediaFile: vi.fn(),
  pickDirectory: vi.fn(),
}));

import { defaultSettings } from "@/domain/defaultSettings";
import { useAppStore } from "@/store/appStore";
import { useModelStore } from "@/store/modelStore";
import { SettingsPage } from "@/features/settings/SettingsPage";

describe("SettingsPage", () => {
  beforeEach(() => {
    useAppStore.setState({ settings: defaultSettings, settingsError: null });
    useModelStore.setState({
      models: [],
      installedFiles: [],
      downloads: {},
      storage: "ready",
      storageError: null,
    });
  });

  it("writes the chosen theme into the settings, not just the button state", async () => {
    render(<SettingsPage />);

    await userEvent.click(screen.getByRole("button", { name: "浅色" }));

    expect(useAppStore.getState().settings.theme).toBe("light");
    expect(screen.getByRole("button", { name: "浅色" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("flips a switch and keeps the change in the settings", async () => {
    const before = useAppStore.getState().settings.vocalEnhancement;
    render(<SettingsPage />);

    await userEvent.click(screen.getByRole("switch", { name: "人声加强" }));

    expect(useAppStore.getState().settings.vocalEnhancement).toBe(!before);
  });

  it("warns that AI separation needs a model that is not installed", async () => {
    // The warning belongs to the enabled switch, not to the panel as a whole.
    useAppStore.setState({ settings: { ...defaultSettings, mlSeparation: true } });

    render(<SettingsPage />);

    expect(await screen.findByText(/尚未下载 HTDemucs/)).toBeInTheDocument();
  });
});
