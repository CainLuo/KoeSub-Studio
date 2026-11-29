import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/projectService", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/projectService")>();
  return {
    ...actual,
    listProjects: vi.fn(async () => []),
    loadProjectCues: vi.fn(async () => []),
    saveProjectCues: vi.fn(async () => {}),
    createProjectRecord: vi.fn(async () => {}),
  };
});

import type { Project, SubtitleCue } from "@/domain/types";
import { PersistenceUnavailableError, saveProjectCues } from "@/services/projectService";
import { useProjectStore } from "@/store/projectStore";

const save = vi.mocked(saveProjectCues);
const pristine = useProjectStore.getState();

function projectAt(id: string): Project {
  return {
    id,
    title: `项目 ${id}`,
    originalTitle: "",
    videoPath: "",
    durationMs: 0,
    status: "in_progress",
    stage: "import",
    progress: 0,
    cueCount: 0,
    reviewCount: 0,
    updatedAt: "2026-11-28T00:00:00.000Z",
    createdAt: "2026-11-28T00:00:00.000Z",
    audioTracks: [],
    thumbnailHue: 100,
    asrModels: [],
  };
}

function cue(id: string, japanese: string): SubtitleCue {
  return {
    id,
    order: 1,
    startMs: 0,
    endMs: 1_000,
    japanese,
    chinese: "",
    status: "needs_review",
    issues: [],
    asrCandidates: [],
  };
}

/** Seeds cues while persistence is still loading, so seeding schedules no write. */
function seed(cues: SubtitleCue[]): void {
  useProjectStore.setState({
    projects: [projectAt("p-1"), projectAt("p-2")],
    activeProjectId: "p-1",
    activeCueId: cues[0]?.id ?? "",
    past: [],
    future: [],
    cueEditLog: [],
    cues,
  });
  useProjectStore.setState({ persistence: "ready", persistenceError: null });
}

describe("projectStore persistence", () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    // Drain whatever the previous test left scheduled before resetting.
    await vi.runOnlyPendingTimersAsync();
    useProjectStore.setState(pristine, true);
    save.mockClear();
  });

  it("coalesces a burst of cue edits into one write of the latest cues", async () => {
    seed([cue("c-1", "こんにちは")]);

    useProjectStore.getState().updateCue("c-1", { japanese: "こんばんは" });
    useProjectStore.getState().updateCue("c-1", { japanese: "おはよう" });
    expect(save).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(300);

    expect(save).toHaveBeenCalledTimes(1);
    const [projectId, cues] = save.mock.calls[0] ?? [];
    expect(projectId).toBe("p-1");
    expect(cues?.[0]?.japanese).toBe("おはよう");
  });

  it("writes the project being left before switching away", async () => {
    seed([cue("c-1", "こんにちは")]);

    useProjectStore.getState().updateCue("c-1", { japanese: "編集済み" });
    useProjectStore.getState().setActiveProject("p-2");
    await vi.advanceTimersByTimeAsync(0);

    expect(save).toHaveBeenCalledTimes(1);
    const [projectId, cues] = save.mock.calls[0] ?? [];
    expect(projectId).toBe("p-1");
    expect(cues?.[0]?.japanese).toBe("編集済み");
    expect(useProjectStore.getState().activeProjectId).toBe("p-2");
  });

  it("reports a failed write instead of assuming the cues were saved", async () => {
    seed([cue("c-1", "こんにちは")]);
    save.mockRejectedValueOnce(new PersistenceUnavailableError("数据库不可用"));

    useProjectStore.getState().updateCue("c-1", { japanese: "変更" });
    await vi.advanceTimersByTimeAsync(300);

    const state = useProjectStore.getState();
    expect(state.persistence).toBe("unavailable");
    expect(state.persistenceError).toContain("数据库不可用");
    expect(state.cues[0]?.japanese).toBe("変更");
  });
});
