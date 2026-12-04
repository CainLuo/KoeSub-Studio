import { beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.fn();

vi.mock("@tauri-apps/api/core", () => ({
  isTauri: () => Boolean((globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__),
  invoke: (...args: unknown[]) => invokeMock(...args),
}));

import {
  deleteProjectRecord,
  importProjectCues,
  listDeletedProjects,
  PersistenceUnavailableError,
  readSubtitleFile,
  renameProjectRecord,
  restoreProjectRecord,
} from "@/services/projectService";

function useDesktop(desktop: boolean) {
  if (desktop) {
    (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
  } else {
    delete (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  }
}

describe("project commands", () => {
  beforeEach(() => {
    invokeMock.mockReset();
    useDesktop(true);
  });

  it("sends the exact project id when deleting", async () => {
    invokeMock.mockResolvedValue(undefined);

    await deleteProjectRecord("project-1");

    expect(invokeMock).toHaveBeenCalledWith("delete_project", {
      projectId: "project-1",
    });
  });

  it("sends the trimmed title when renaming", async () => {
    invokeMock.mockResolvedValue(undefined);

    await renameProjectRecord("project-1", "第4话（修订）");

    expect(invokeMock).toHaveBeenCalledWith("rename_project", {
      projectId: "project-1",
      title: "第4话（修订）",
    });
  });

  it("passes the backend refusal through instead of claiming success", async () => {
    invokeMock.mockRejectedValue("项目 project-1 不存在，没有删除。");

    await expect(deleteProjectRecord("project-1")).rejects.toBe(
      "项目 project-1 不存在，没有删除。",
    );
  });

  it("sends the exact project id when restoring and lists the trash", async () => {
    invokeMock.mockResolvedValue(undefined);

    await restoreProjectRecord("project-1");

    expect(invokeMock).toHaveBeenCalledWith("restore_project", {
      projectId: "project-1",
    });

    invokeMock.mockResolvedValue([]);
    await listDeletedProjects();
    expect(invokeMock).toHaveBeenLastCalledWith("list_deleted_projects");
  });

  it("reads a subtitle file and imports its cues through their own commands", async () => {
    invokeMock.mockResolvedValue({ path: "/tmp/ep04.srt", contents: "x", bytes: 1 });
    await readSubtitleFile("/tmp/ep04.srt");
    expect(invokeMock).toHaveBeenCalledWith("read_subtitle_file", {
      path: "/tmp/ep04.srt",
    });

    const cues = [
      {
        id: "cue-1",
        order: 1,
        startMs: 0,
        endMs: 1_000,
        japanese: "はい",
        chinese: "是",
        status: "needs_review" as const,
      },
    ];
    invokeMock.mockResolvedValue(1);
    await importProjectCues("project-1", cues);
    expect(invokeMock).toHaveBeenLastCalledWith("import_project_cues", {
      projectId: "project-1",
      cues,
    });
  });

  it("refuses to touch the database in the browser preview", async () => {
    useDesktop(false);

    await expect(deleteProjectRecord("project-1")).rejects.toBeInstanceOf(
      PersistenceUnavailableError,
    );
    await expect(renameProjectRecord("project-1", "名字")).rejects.toBeInstanceOf(
      PersistenceUnavailableError,
    );
    await expect(listDeletedProjects()).rejects.toBeInstanceOf(
      PersistenceUnavailableError,
    );
    await expect(restoreProjectRecord("project-1")).rejects.toBeInstanceOf(
      PersistenceUnavailableError,
    );
    await expect(readSubtitleFile("/tmp/ep04.srt")).rejects.toBeInstanceOf(
      PersistenceUnavailableError,
    );
    expect(invokeMock).not.toHaveBeenCalled();
  });
});
