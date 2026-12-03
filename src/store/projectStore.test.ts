import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Project, SubtitleCue } from "@/domain/types";

const canTranscribeMock = vi.fn();
const cancelTranscriptionMock = vi.fn();
const listenTranscriptionMock = vi.fn();
const transcribeProjectMock = vi.fn();

const createProjectRecordMock = vi.fn();
const listProjectsMock = vi.fn();
const loadProjectCuesMock = vi.fn();
const saveProjectCuesMock = vi.fn();

vi.mock("@/services/asrService", () => ({
  canTranscribe: () => canTranscribeMock(),
  cancelTranscription: (projectId: string) => cancelTranscriptionMock(projectId),
  listenTranscriptionProgress: (handler: unknown) => listenTranscriptionMock(handler),
  transcribeProject: (projectId: string) => transcribeProjectMock(projectId),
}));

vi.mock("@/services/projectService", () => ({
  PersistenceUnavailableError: class PersistenceUnavailableError extends Error {},
  createProjectRecord: (project: unknown) => createProjectRecordMock(project),
  listProjects: () => listProjectsMock(),
  loadProjectCues: (projectId: string) => loadProjectCuesMock(projectId),
  saveProjectCues: (projectId: string, cues: unknown) =>
    saveProjectCuesMock(projectId, cues),
}));

import { PersistenceUnavailableError } from "@/services/projectService";
import { useProjectStore } from "@/store/projectStore";

const pristine = useProjectStore.getState();

const project: Project = {
  id: "project-1",
  title: "夜明けのオフィス 第4話",
  originalTitle: "夜明けのオフィス 第4話",
  videoPath: "/tmp/ep04.mkv",
  durationMs: 1_440_000,
  status: "idle",
  stage: "import",
  progress: 0,
  cueCount: 0,
  updatedAt: "2026-12-03T00:00:00.000Z",
  createdAt: "2026-12-03T00:00:00.000Z",
  thumbnailHue: 12,
  asrModels: [],
};

function cue(id: string, order: number, japanese: string): SubtitleCue {
  return {
    id,
    order,
    startMs: order * 2_000,
    endMs: order * 2_000 + 1_800,
    japanese,
    chinese: "",
    status: "needs_review",
  };
}

describe("useProjectStore", () => {
  beforeEach(() => {
    vi.useRealTimers();
    useProjectStore.setState(pristine, true);
    canTranscribeMock.mockReset().mockReturnValue(true);
    cancelTranscriptionMock.mockReset().mockResolvedValue(true);
    listenTranscriptionMock.mockReset().mockResolvedValue(() => {});
    transcribeProjectMock.mockReset();
    createProjectRecordMock.mockReset().mockResolvedValue(undefined);
    listProjectsMock.mockReset().mockResolvedValue([]);
    loadProjectCuesMock.mockReset().mockResolvedValue([]);
    saveProjectCuesMock.mockReset().mockResolvedValue(undefined);
  });

  it("reads the persisted project list", async () => {
    listProjectsMock.mockResolvedValue([project]);

    await useProjectStore.getState().hydrate();

    const state = useProjectStore.getState();
    expect(state.persistence).toBe("ready");
    expect(state.projects).toEqual([project]);
  });

  it("reports the browser preview as unavailable, not as an empty workspace", async () => {
    listProjectsMock.mockRejectedValue(
      new PersistenceUnavailableError("浏览器预览不写入本地数据库；项目与字幕只在桌面应用中保存。"),
    );

    await useProjectStore.getState().hydrate();

    const state = useProjectStore.getState();
    expect(state.persistence).toBe("unavailable");
    expect(state.persistenceError).toContain("浏览器预览");
  });

  it("stores a project record and lists it first", async () => {
    useProjectStore.setState({ projects: [{ ...project, id: "old", title: "旧项目" }] });

    const imported = await useProjectStore
      .getState()
      .importProject({ title: "第4话", originalTitle: "第4话", videoPath: "/tmp/ep04.mkv" });

    expect(imported.title).toBe("第4话");
    expect(imported.videoPath).toBe("/tmp/ep04.mkv");
    expect(imported.id.startsWith("project-")).toBe(true);
    expect(createProjectRecordMock).toHaveBeenCalledTimes(1);
    const state = useProjectStore.getState();
    expect(state.projects[0].id).toBe(imported.id);
    expect(state.projects[1].title).toBe("旧项目");
  });

  it("ignores cues that arrive after another project was opened", async () => {
    let resolveCues: (cues: SubtitleCue[]) => void = () => {};
    loadProjectCuesMock.mockImplementation(
      () =>
        new Promise<SubtitleCue[]>((resolve) => {
          resolveCues = resolve;
        }),
    );

    const pending = useProjectStore.getState().loadProject("project-1");
    // The user clicks a different project before the first read finished.
    useProjectStore.setState({ activeProjectId: "project-2", cues: [] });
    resolveCues([cue("c-1", 1, "こんにちは。")]);
    await pending;

    // The stale result must not replace the project the user moved to.
    expect(useProjectStore.getState().cues).toEqual([]);
  });

  it("coalesces a burst of cue edits into one write of the latest list", async () => {
    vi.useFakeTimers();
    const first = cue("c-1", 1, "こんにちは。");
    useProjectStore.setState({ activeProjectId: "project-1", cues: [first] });

    useProjectStore.getState().updateCue(first.id, { chinese: "你好。" });
    useProjectStore.getState().updateCue(first.id, { status: "confirmed" });
    expect(saveProjectCuesMock).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(400);

    expect(saveProjectCuesMock).toHaveBeenCalledTimes(1);
    const [projectId, saved] = saveProjectCuesMock.mock.calls[0] as [
      string,
      SubtitleCue[],
    ];
    expect(projectId).toBe("project-1");
    expect(saved[0].chinese).toBe("你好。");
    expect(saved[0].status).toBe("confirmed");
    expect(useProjectStore.getState().saveError).toBeNull();
  });

  it("keeps the edit visible and says it did not save when the write fails", async () => {
    vi.useFakeTimers();
    const first = cue("c-1", 1, "こんにちは。");
    useProjectStore.setState({ activeProjectId: "project-1", cues: [first] });
    saveProjectCuesMock.mockRejectedValue(new Error("database is locked"));

    useProjectStore.getState().updateCue(first.id, { chinese: "你好。" });
    await vi.advanceTimersByTimeAsync(400);

    const state = useProjectStore.getState();
    expect(state.cues[0].chinese).toBe("你好。");
    expect(state.saveError).toContain("字幕没有写入本地数据库");
    expect(state.saveError).toContain("database is locked");
  });

  it("refuses to recognise in the browser preview without faking progress", async () => {
    canTranscribeMock.mockReturnValue(false);

    await expect(useProjectStore.getState().transcribe("project-1")).rejects.toThrow(
      "浏览器预览",
    );
    expect(transcribeProjectMock).not.toHaveBeenCalled();
    expect(useProjectStore.getState().projects).toEqual([]);
  });

  it("refreshes the project, loads its cues and clears the live progress", async () => {
    const ready = { ...project, status: "ready" as const, stage: "done" as const, cueCount: 1 };
    transcribeProjectMock.mockResolvedValue({
      projectId: "project-1",
      cueCount: 1,
      modelName: "Whisper large-v3-turbo",
      durationMs: 1_440_000,
    });
    listProjectsMock.mockResolvedValue([ready]);
    loadProjectCuesMock.mockResolvedValue([cue("c-1", 1, "こんにちは。")]);
    useProjectStore.setState({ projects: [project], activeProjectId: "project-1" });

    await useProjectStore.getState().transcribe("project-1");

    const state = useProjectStore.getState();
    expect(transcribeProjectMock).toHaveBeenCalledWith("project-1");
    expect(state.projects[0].status).toBe("ready");
    expect(state.cues).toHaveLength(1);
    expect(state.progress).toEqual({});
  });
});
