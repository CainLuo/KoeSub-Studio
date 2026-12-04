import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SubtitleCue } from "@/domain/types";

const saveMock = vi.fn();
const planMock = vi.fn();
const batchMock = vi.fn();

vi.mock("@/services/exportService", () => ({
  canChooseSaveLocation: () => true,
  saveSubtitleFile: (fileName: string, contents: string) => saveMock(fileName, contents),
  planSubtitleExport: (directory: string, files: unknown) => planMock(directory, files),
  exportSubtitleBatch: (directory: string, files: unknown, overwrite: boolean) =>
    batchMock(directory, files, overwrite),
}));

const pickDirectoryMock = vi.fn();
vi.mock("@/services/dialogService", () => ({
  canPickFiles: () => true,
  pickDirectory: (title: string) => pickDirectoryMock(title),
}));

import { defaultSettings } from "@/domain/defaultSettings";
import { useAppStore } from "@/store/appStore";
import { ExportModal } from "@/features/export/ExportModal";

function cue(id: string, order: number): SubtitleCue {
  return {
    id,
    order,
    startMs: (order - 1) * 2_000,
    endMs: (order - 1) * 2_000 + 1_800,
    japanese: `こんにちは ${order}`,
    chinese: `你好 ${order}`,
    status: "needs_review",
  };
}

const office = {
  projectId: "project-1",
  title: "夜明けのオフィス 第4話",
  cues: [cue("c-1", 1)],
};

function renderModal(projects = [office]) {
  return render(
    <ExportModal open onClose={() => {}} projects={projects} />,
  );
}

describe("ExportModal", () => {
  beforeEach(() => {
    saveMock.mockReset().mockResolvedValue({ mode: "file", path: "/out/a.srt", bytes: 10 });
    planMock.mockReset().mockResolvedValue([]);
    batchMock.mockReset().mockResolvedValue({ mode: "directory", directory: "/out", written: [] });
    pickDirectoryMock.mockReset().mockResolvedValue("/out");
    useAppStore.setState({
      settings: { ...defaultSettings, exportFileNamePrefix: "", exportLineEnding: "lf" },
      toasts: [],
    });
  });

  it("shows the exact file names it will write", () => {
    renderModal();

    expect(screen.getByText("将写入 1 个文件")).toBeInTheDocument();
    expect(screen.getByText("japanese_chinese.srt")).toBeInTheDocument();
  });

  it("follows the chosen format", async () => {
    renderModal();

    await userEvent.selectOptions(screen.getByLabelText("格式"), "ass");
    expect(screen.getByText("japanese_chinese.ass")).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText("格式"), "txt");
    expect(screen.getByText("transcript.txt")).toBeInTheDocument();
  });

  it("adds the report file only when the switch is on", async () => {
    renderModal();

    await userEvent.click(screen.getByRole("switch", { name: "导出报告" }));
    expect(screen.getByText("report.txt")).toBeInTheDocument();
    expect(screen.getByText("将写入 2 个文件")).toBeInTheDocument();
  });

  it("writes one file with the OS dialog", async () => {
    renderModal();

    await userEvent.click(screen.getByRole("button", { name: "导出" }));

    expect(saveMock).toHaveBeenCalledWith(
      "japanese_chinese.srt",
      expect.stringContaining("こんにちは 1\n你好 1"),
    );
  });

  it("refuses duplicate names instead of letting the backend reject the batch", async () => {
    renderModal([
      office,
      { projectId: "project-2", title: "夜明けのオフィス 第4話", cues: [cue("c-2", 1)] },
    ]);

    await userEvent.click(screen.getByRole("button", { name: "导出" }));

    expect(screen.getByText(/文件名重复/)).toBeInTheDocument();
    expect(saveMock).not.toHaveBeenCalled();
  });

  it("asks before overwriting and writes the batch into the chosen directory", async () => {
    planMock.mockResolvedValue(["japanese_chinese.srt"]);
    renderModal();

    await userEvent.click(screen.getByRole("button", { name: "同一目录" }));
    await userEvent.click(screen.getByRole("button", { name: "选择目录并导出" }));

    expect(pickDirectoryMock).toHaveBeenCalledWith("选择导出目录");
    expect(planMock).toHaveBeenCalledWith("/out", expect.any(Array));
    expect(await screen.findByText(/确认后才会覆盖/)).toBeInTheDocument();
    expect(batchMock).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "覆盖并导出" }));
    expect(batchMock).toHaveBeenCalledWith("/out", expect.any(Array), true);
  });
});
