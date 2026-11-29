import { describe, expect, it } from "vitest";
import {
  FilePickerUnavailableError,
  pickDirectory,
  pickMediaFile,
} from "@/services/dialogService";
import { inspectMediaPath, MediaProbeUnavailableError } from "@/services/mediaService";
import { listModelFiles, ModelServiceUnavailableError } from "@/services/modelService";
import { listProjects, PersistenceUnavailableError } from "@/services/projectService";
import { settingsStorage } from "@/services/settingsService";

// jsdom has no `__TAURI_INTERNALS__`, so this is the browser-preview runtime.
describe("services outside the desktop shell", () => {
  it("refuses to invent a file or directory pick", async () => {
    await expect(pickMediaFile()).rejects.toBeInstanceOf(FilePickerUnavailableError);
    await expect(pickDirectory("模型目录")).rejects.toBeInstanceOf(FilePickerUnavailableError);
    await expect(pickMediaFile()).rejects.toThrow("浏览器预览");
  });

  it("refuses to report a media path as valid", async () => {
    await expect(inspectMediaPath("/tmp/a.mkv")).rejects.toBeInstanceOf(
      MediaProbeUnavailableError,
    );
  });

  it("refuses to claim model files were read", async () => {
    await expect(listModelFiles()).rejects.toBeInstanceOf(ModelServiceUnavailableError);
  });

  it("refuses to claim projects were loaded", async () => {
    await expect(listProjects()).rejects.toBeInstanceOf(PersistenceUnavailableError);
  });

  it("names the browser store as the settings target here", () => {
    expect(settingsStorage()).toBe("browser");
  });
});
