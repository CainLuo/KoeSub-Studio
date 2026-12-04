import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Project, SubtitleCue } from "@/domain/types";

const canTranslateMock = vi.fn();
const engineStatusMock = vi.fn();
const listenTranslationMock = vi.fn();
const translateProjectMock = vi.fn();
const cancelTranslationMock = vi.fn();

const listenTranscriptionMock = vi.fn();
const cancelTranscriptionMock = vi.fn();

const loadProjectCuesMock = vi.fn();
const saveProjectCuesMock = vi.fn();
const importProjectCuesMock = vi.fn();
const readSubtitleFileMock = vi.fn();
const pickSubtitleFileMock = vi.fn();

vi.mock("@/services/translationService", () => ({
  canTranslate: () => canTranslateMock(),
  getTranslationEngineStatus: () => engineStatusMock(),
  listenTranslationProgress: (handler: unknown) => listenTranslationMock(handler),
  translateProject: (projectId: string) => translateProjectMock(projectId),
  cancelTranslation: (projectId: string) => cancelTranslationMock(projectId),
}));

vi.mock("@/services/asrService", () => ({
  canTranscribe: () => false,
  cancelTranscription: (projectId: string) => cancelTranscriptionMock(projectId),
  getAsrEngineStatus: vi.fn(),
  listenTranscriptionProgress: (handler: unknown) => listenTranscriptionMock(handler),
  transcribeProject: vi.fn(),
}));

vi.mock("@/services/projectService", () => ({
  PersistenceUnavailableError: class PersistenceUnavailableError extends Error {},
  createProjectRecord: vi.fn(),
  deleteProjectRecord: vi.fn(),
  importProjectCues: (projectId: string, cues: unknown) =>
    importProjectCuesMock(projectId, cues),
  listDeletedProjects: vi.fn().mockResolvedValue([]),
  listProjects: vi.fn().mockResolvedValue([]),
  loadProjectCues: (projectId: string) => loadProjectCuesMock(projectId),
  readSubtitleFile: (path: string) => readSubtitleFileMock(path),
  renameProjectRecord: vi.fn(),
  restoreProjectRecord: vi.fn(),
  saveProjectCues: (projectId: string, cues: unknown) => saveProjectCuesMock(projectId, cues),
}));

vi.mock("@/services/dialogService", () => ({
  canPickFiles: () => true,
  pickDirectory: vi.fn(),
  pickMediaFile: vi.fn(),
  pickSubtitleFile: () => pickSubtitleFileMock(),
}));

import { useAppStore } from "@/store/appStore";
import { useProjectStore } from "@/store/projectStore";
import { defaultSettings } from "@/domain/defaultSettings";
import { ProjectPage } from "@/features/project/ProjectPage";
import { Toaster } from "@/components/ui/Toaster";

const pristine = useProjectStore.getState();

const project: Project = {
  id: "project-1",
  title: "夜明けのオフィス 第4話",
  originalTitle: "夜明けのオフィス 第4話",
  videoPath: "/tmp/ep04.mkv",
  durationMs: 1_440_000,
  status: "ready",
  stage: "done",
  progress: 1,
  cueCount: 1,
  updatedAt: "2026-12-04T00:00:00.000Z",
  createdAt: "2026-12-04T00:00:00.000Z",
  thumbnailHue: 12,
  asrModels: ["Whisper large-v3-turbo"],
};

function cue(overrides: Partial<SubtitleCue> & { id: string }): SubtitleCue {
  return {
    order: 1,
    startMs: 0,
    endMs: 1_800,
    japanese: "こんにちは。",
    chinese: "你好。",
    status: "needs_review",
    ...overrides,
  };
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/project/project-1"]}>
      <Routes>
        <Route path="/project/:id" element={<ProjectPage />} />
      </Routes>
      <Toaster />
    </MemoryRouter>,
  );
}

describe("ProjectPage", () => {
  beforeEach(() => {
    useProjectStore.setState(pristine, true);
    canTranslateMock.mockReset().mockReturnValue(true);
    engineStatusMock.mockReset().mockResolvedValue({
      available: true,
      serverPath: "/tmp/llama-server",
      model: {
        modelId: "qwen3-4b-gguf",
        variantId: "qwen3-4b-q4km",
        fileName: "Qwen3-4B-Q4_K_M.gguf",
        sizeBytes: 2_497_280_256,
      },
      hint: null,
    });
    listenTranslationMock.mockReset().mockResolvedValue(() => {});
    translateProjectMock.mockReset();
    cancelTranslationMock.mockReset().mockResolvedValue(true);
    listenTranscriptionMock.mockReset().mockResolvedValue(() => {});
    cancelTranscriptionMock.mockReset().mockResolvedValue(true);
    loadProjectCuesMock.mockReset().mockResolvedValue([cue({ id: "c-1" })]);
    saveProjectCuesMock.mockReset().mockResolvedValue(undefined);
    importProjectCuesMock.mockReset().mockResolvedValue(1);
    readSubtitleFileMock.mockReset();
    pickSubtitleFileMock.mockReset().mockResolvedValue(null);
    useAppStore.setState({
      settings: { ...defaultSettings },
      toasts: [],
    });
    useProjectStore.setState({
      projects: [project],
      cues: [cue({ id: "c-1" })],
      activeProjectId: "project-1",
      persistence: "ready",
      cuesLoading: false,
    });
  });

  it("shows the auto translation button once the engine is available", async () => {
    renderPage();

    expect(await screen.findByRole("button", { name: "自动翻译" })).toBeInTheDocument();
    expect(engineStatusMock).toHaveBeenCalled();
  });

  it("stops a running translation after the current batch", async () => {
    let finish: (outcome: unknown) => void = () => {};
    translateProjectMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    renderPage();

    await userEvent.click(await screen.findByRole("button", { name: "自动翻译" }));

    const cancel = await screen.findByRole("button", { name: "取消翻译" });
    await userEvent.click(cancel);

    expect(cancelTranslationMock).toHaveBeenCalledWith("project-1");
    expect(await screen.findByText("已请求停止翻译")).toBeInTheDocument();

    finish({ projectId: "project-1", translated: 1, skipped: 0, modelName: "Qwen3-4B" });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "自动翻译" })).toBeInTheDocument(),
    );
  });

  it("writes an edited start time and keeps the order valid", async () => {
    renderPage();

    const start = await screen.findByLabelText("字幕 1 开始时间");
    await userEvent.clear(start);
    await userEvent.type(start, "00:00:00,500");
    await userEvent.keyboard("{Enter}");

    await waitFor(() =>
      expect(useProjectStore.getState().cues[0].startMs).toBe(500),
    );
  });

  it("refuses an end time that is not after the start", async () => {
    renderPage();

    const end = await screen.findByLabelText("字幕 1 结束时间");
    await userEvent.clear(end);
    await userEvent.type(end, "00:00:00,000");
    await userEvent.keyboard("{Enter}");

    expect(await screen.findByText("时间轴没有修改")).toBeInTheDocument();
    expect(useProjectStore.getState().cues[0].endMs).toBe(1_800);
  });

  it("imports a subtitle file and warns that it replaces the stored cues", async () => {
    pickSubtitleFileMock.mockResolvedValue("/tmp/ep04.srt");
    readSubtitleFileMock.mockResolvedValue({
      path: "/tmp/ep04.srt",
      bytes: 64,
      contents: "1\n00:00:01,000 --> 00:00:02,500\nこんにちは。\n你好。\n",
    });
    renderPage();

    await userEvent.click(await screen.findByRole("button", { name: "导入字幕" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/会替换这个项目现有的 1 条字幕/)).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole("button", { name: "选择文件" }));
    expect(await within(dialog).findByText(/已读入 1 条字幕/)).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole("button", { name: "导入 1 条" }));

    await waitFor(() => expect(importProjectCuesMock).toHaveBeenCalledTimes(1));
    const [projectId, stored] = importProjectCuesMock.mock.calls[0] as [
      string,
      SubtitleCue[],
    ];
    expect(projectId).toBe("project-1");
    expect(stored[0]).toMatchObject({
      order: 1,
      startMs: 1_000,
      endMs: 2_500,
      japanese: "こんにちは。",
      chinese: "你好。",
      status: "needs_review",
    });
  });

  it("opens the export dialog with the stored cues", async () => {
    renderPage();

    await userEvent.click(await screen.findByRole("button", { name: "导出…" }));

    expect(await screen.findByText("japanese_chinese.srt")).toBeInTheDocument();
  });
});
