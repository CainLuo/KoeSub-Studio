import { beforeEach, describe, expect, it, vi } from "vitest";

const saveMock = vi.fn();
const invokeMock = vi.fn();
const downloadMock = vi.fn();

vi.mock("@tauri-apps/api/core", () => ({
  isTauri: () => Boolean((globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__),
  invoke: (...args: unknown[]) => invokeMock(...args),
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({
  save: (...args: unknown[]) => saveMock(...args),
}));
vi.mock("@/domain/srt", () => ({
  downloadTextFile: (...args: unknown[]) => downloadMock(...args),
}));

import { saveSubtitleFile } from "@/services/exportService";

function useDesktop(desktop: boolean) {
  if (desktop) {
    (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
  } else {
    delete (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  }
}

const content = "1\n00:00:01,000 --> 00:00:02,000\nこんにちは\n";

describe("saveSubtitleFile", () => {
  beforeEach(() => {
    saveMock.mockReset();
    invokeMock.mockReset();
    downloadMock.mockReset();
    useDesktop(false);
  });

  it("downloads in the browser preview, which is the only path a web page has", async () => {
    const result = await saveSubtitleFile("japanese.srt", content);

    expect(result).toEqual({ mode: "download" });
    expect(downloadMock).toHaveBeenCalledWith("japanese.srt", content);
    expect(saveMock).not.toHaveBeenCalled();
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it("writes through the chosen path in the desktop shell", async () => {
    useDesktop(true);
    saveMock.mockResolvedValue("/Users/someone/Movies/japanese.srt");
    invokeMock.mockResolvedValue({ bytes: content.length, path: "/Users/someone/Movies/japanese.srt" });

    const result = await saveSubtitleFile("japanese.srt", content);

    expect(saveMock).toHaveBeenCalledWith(
      expect.objectContaining({ defaultPath: "japanese.srt" }),
    );
    expect(invokeMock).toHaveBeenCalledWith("write_subtitle_file", {
      path: "/Users/someone/Movies/japanese.srt",
      contents: content,
    });
    expect(result).toEqual({
      mode: "file",
      path: "/Users/someone/Movies/japanese.srt",
      bytes: content.length,
    });
    expect(downloadMock).not.toHaveBeenCalled();
  });

  it("writes nothing when the dialog is cancelled", async () => {
    useDesktop(true);
    saveMock.mockResolvedValue(null);

    const result = await saveSubtitleFile("japanese.srt", content);

    expect(result).toEqual({ mode: "cancelled" });
    expect(invokeMock).not.toHaveBeenCalled();
    expect(downloadMock).not.toHaveBeenCalled();
  });

  it("surfaces the backend write error instead of claiming a save", async () => {
    useDesktop(true);
    saveMock.mockResolvedValue("/readonly/out.srt");
    invokeMock.mockRejectedValue("保存目录不存在：/readonly。请重新选择位置。");

    await expect(saveSubtitleFile("japanese.srt", content)).rejects.toThrow(
      "保存目录不存在",
    );
  });
});
