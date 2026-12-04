import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AsrEngineStatus, Project, SubtitleCue } from "@/domain/types";

const getStatusMock = vi.fn();
const canTranscribeMock = vi.fn();
const cancelMock = vi.fn();
const listenMock = vi.fn();

const deleteProjectRecordMock = vi.fn();
const listDeletedProjectsMock = vi.fn();
const listProjectsMock = vi.fn();
const loadProjectCuesMock = vi.fn();
const renameProjectRecordMock = vi.fn();
const restoreProjectRecordMock = vi.fn();

vi.mock("@/services/asrService", () => ({
  canTranscribe: () => canTranscribeMock(),
  getAsrEngineStatus: () => getStatusMock(),
  cancelTranscription: (projectId: string) => cancelMock(projectId),
  listenTranscriptionProgress: (handler: unknown) => listenMock(handler),
  transcribeProject: vi.fn(),
}));

vi.mock("@/services/projectService", () => ({
  PersistenceUnavailableError: class PersistenceUnavailableError extends Error {},
  createProjectRecord: vi.fn(),
  deleteProjectRecord: (projectId: string) => deleteProjectRecordMock(projectId),
  importProjectCues: vi.fn(),
  listDeletedProjects: () => listDeletedProjectsMock(),
  listProjects: () => listProjectsMock(),
  loadProjectCues: (projectId: string) => loadProjectCuesMock(projectId),
  readSubtitleFile: vi.fn(),
  renameProjectRecord: (projectId: string, title: string) =>
    renameProjectRecordMock(projectId, title),
  restoreProjectRecord: (projectId: string) => restoreProjectRecordMock(projectId),
  saveProjectCues: vi.fn(),
}));

import { useAppStore } from "@/store/appStore";
import { useProjectStore } from "@/store/projectStore";
import { defaultSettings } from "@/domain/defaultSettings";
import { HomePage } from "@/features/home/HomePage";

const engineReady: AsrEngineStatus = {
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
};

function project(overrides: Partial<Project> = {}): Project {
  return {
    id: "project-1",
    title: "夜明けのオフィス 第4話",
    originalTitle: "夜明けのオフィス 第4話",
    videoPath: "/tmp/ep04.mkv",
    durationMs: 1_440_000,
    status: "ready",
    stage: "done",
    progress: 1,
    cueCount: 12,
    updatedAt: "2026-12-03T00:00:00.000Z",
    createdAt: "2026-12-03T00:00:00.000Z",
    thumbnailHue: 12,
    asrModels: ["Whisper large-v3-turbo"],
    ...overrides,
  };
}

function cue(id: string, order: number): SubtitleCue {
  return {
    id,
    order,
    startMs: (order - 1) * 2_000,
    endMs: (order - 1) * 2_000 + 1_800,
    japanese: `こんにちは ${order}`,
    chinese: "",
    status: "needs_review",
  };
}

function renderHome() {
  return render(
    <MemoryRouter>
      <HomePage />
    </MemoryRouter>,
  );
}

describe("HomePage", () => {
  beforeEach(() => {
    getStatusMock.mockReset().mockResolvedValue(engineReady);
    canTranscribeMock.mockReset().mockReturnValue(true);
    cancelMock.mockReset().mockResolvedValue(true);
    listenMock.mockReset().mockResolvedValue(() => {});
    deleteProjectRecordMock.mockReset().mockResolvedValue(undefined);
    listDeletedProjectsMock.mockReset().mockResolvedValue([]);
    listProjectsMock.mockReset().mockResolvedValue([]);
    loadProjectCuesMock.mockReset().mockResolvedValue([cue("c-1", 1)]);
    renameProjectRecordMock.mockReset().mockResolvedValue(undefined);
    restoreProjectRecordMock.mockReset().mockResolvedValue(undefined);
    useProjectStore.setState({
      projects: [],
      cues: [],
      activeProjectId: "",
      progress: {},
      persistence: "ready",
      persistenceError: null,
      cuesLoading: false,
      saveError: null,
    });
    useAppStore.setState({ settings: { ...defaultSettings }, toasts: [] });
  });

  it("shows the detected whisper-cli, its version and the installed model", async () => {
    renderHome();

    expect(await screen.findByText("就绪")).toBeInTheDocument();
    expect(await screen.findByText(/whisper-cli · 1\.9\.5/)).toBeInTheDocument();
    expect(screen.getByText(/ggml-large-v3-turbo-q5_0\.bin/)).toBeInTheDocument();
  });

  it("says the engine is missing and names the command that installs it", async () => {
    getStatusMock.mockResolvedValue({
      ...engineReady,
      available: false,
      binaryPath: null,
      version: null,
      model: null,
    });

    renderHome();

    expect(await screen.findByText("未就绪")).toBeInTheDocument();
    expect(await screen.findByText("brew install whisper.cpp")).toBeInTheDocument();
    expect(screen.getByText("尚未下载 Whisper 模型")).toBeInTheDocument();
  });

  it("lists a finished project with its cue count and review link", async () => {
    useProjectStore.setState({ projects: [project()] });

    renderHome();

    expect(await screen.findByText("夜明けのオフィス 第4話")).toBeInTheDocument();
    expect(screen.getByText("12 条字幕")).toBeInTheDocument();
    expect(screen.getByText("查看字幕")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "重新识别" })).toBeInTheDocument();
  });

  it("stops a running recognition through the store", async () => {
    useProjectStore.setState({
      projects: [project({ status: "running", stage: "transcribe" })],
      progress: {
        "project-1": {
          projectId: "project-1",
          stage: "transcribing",
          progress: 0.4,
          message: "正在识别…",
        },
      },
    });

    renderHome();

    const stop = await screen.findByRole("button", { name: "停止" });
    await userEvent.click(stop);

    expect(cancelMock).toHaveBeenCalledWith("project-1");
  });

  it("renames a project from the list", async () => {
    useProjectStore.setState({ projects: [project()] });
    renderHome();

    await userEvent.click(await screen.findByRole("button", { name: "重命名项目" }));
    const dialog = await screen.findByRole("dialog");
    const input = within(dialog).getByLabelText("项目名称");
    await userEvent.clear(input);
    await userEvent.type(input, "第4话（修订）");
    await userEvent.click(within(dialog).getByRole("button", { name: "保存名称" }));

    expect(renameProjectRecordMock).toHaveBeenCalledWith("project-1", "第4话（修订）");
    expect(await screen.findByText("第4话（修订）")).toBeInTheDocument();
  });

  it("deletes a project only after the confirmation dialog", async () => {
    useProjectStore.setState({ projects: [project()] });
    renderHome();

    await userEvent.click(await screen.findByRole("button", { name: "删除项目" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/视频文件本身不会被删除/)).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole("button", { name: "删除项目" }));

    expect(deleteProjectRecordMock).toHaveBeenCalledWith("project-1");
    expect(await screen.findByText("还没有视频")).toBeInTheDocument();
  });

  it("restores a trashed project from the trash dialog", async () => {
    // The mount reads the trashed project; after the restore the trash is empty.
    listDeletedProjectsMock.mockResolvedValueOnce([project()]).mockResolvedValue([]);
    useProjectStore.setState({ projects: [], trash: [project()] });
    listProjectsMock.mockResolvedValue([project()]);
    renderHome();

    await userEvent.click(await screen.findByRole("button", { name: /回收站/ }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("12 条字幕")).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole("button", { name: "恢复" }));

    expect(restoreProjectRecordMock).toHaveBeenCalledWith("project-1");
    // The row is back in the list and the trash no longer holds it.
    expect(await screen.findByText("回收站是空的。删除项目后会先放进这里，视频文件始终不动。")).toBeInTheDocument();
    expect(useProjectStore.getState().projects).toEqual([project()]);
    expect(useProjectStore.getState().trash).toEqual([]);
  });

  it("does not present a failed trash read as an empty trash", async () => {
    listDeletedProjectsMock.mockRejectedValue(new Error("本地数据库不可用"));
    renderHome();

    await userEvent.click(await screen.findByRole("button", { name: /回收站/ }));
    const dialog = await screen.findByRole("dialog");

    expect(await within(dialog).findByText(/读取回收站失败/)).toBeInTheDocument();
    expect(within(dialog).queryByText(/回收站是空的/)).toBeNull();
  });

  it("loads every selected project before opening a batch export", async () => {
    useProjectStore.setState({
      projects: [project(), project({ id: "project-2", title: "第5話" })],
    });
    renderHome();

    const checkboxes = await screen.findAllByRole("checkbox");
    await userEvent.click(checkboxes[0]);

    await userEvent.click(screen.getByRole("button", { name: "批量导出 1" }));

    expect(loadProjectCuesMock).toHaveBeenCalledWith("project-1");
    expect(await screen.findByText("japanese_chinese.srt")).toBeInTheDocument();
  });
});
