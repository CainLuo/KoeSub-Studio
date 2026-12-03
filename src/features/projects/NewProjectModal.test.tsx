import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/projectService", () => ({
  PersistenceUnavailableError: class PersistenceUnavailableError extends Error {},
  createProjectRecord: vi.fn().mockResolvedValue(undefined),
  listProjects: vi.fn().mockResolvedValue([]),
  loadProjectCues: vi.fn().mockResolvedValue([]),
  saveProjectCues: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/services/mediaService", () => ({
  inspectMediaPath: vi.fn(),
}));

// The desktop picker is the only way the path gets in: the field is read-only
// by design, so the test goes through the same button a user clicks.
vi.mock("@/services/dialogService", () => ({
  canPickFiles: () => true,
  pickMediaFile: vi.fn(),
  pickDirectory: vi.fn(),
}));

import { createProjectRecord } from "@/services/projectService";
import { inspectMediaPath } from "@/services/mediaService";
import { pickMediaFile } from "@/services/dialogService";
import { NewProjectModal } from "@/features/projects/NewProjectModal";

const create = vi.mocked(createProjectRecord);
const inspect = vi.mocked(inspectMediaPath);
const pick = vi.mocked(pickMediaFile);

function renderModal(onClose = vi.fn()) {
  render(
    <MemoryRouter>
      <NewProjectModal open onClose={onClose} />
    </MemoryRouter>,
  );
  return onClose;
}

describe("NewProjectModal", () => {
  beforeEach(() => {
    create.mockReset().mockResolvedValue(undefined);
    inspect.mockReset();
    pick.mockReset().mockResolvedValue("/tmp/ep04.mkv");
  });

  it("keeps 导入 disabled until the picker returned a file", async () => {
    renderModal();
    expect(screen.getByRole("button", { name: "导入" })).toBeDisabled();

    await userEvent.click(screen.getByRole("button", { name: "选择文件" }));

    expect(await screen.findByDisplayValue("/tmp/ep04.mkv")).toBeInTheDocument();
    // The title is inferred from the file name, so the form is now complete.
    expect(screen.getByDisplayValue("ep04")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "导入" })).toBeEnabled();
  });

  it("says the path no longer has a file instead of creating the project", async () => {
    inspect.mockResolvedValue({ exists: false, isFile: false });
    renderModal();
    await userEvent.click(screen.getByRole("button", { name: "选择文件" }));

    await userEvent.click(screen.getByRole("button", { name: "导入" }));

    expect(await screen.findByText(/这个路径上没有文件/)).toBeInTheDocument();
    expect(create).not.toHaveBeenCalled();
  });

  it("refuses a directory instead of pretending it is a video", async () => {
    inspect.mockResolvedValue({ exists: true, isFile: false });
    renderModal();
    await userEvent.click(screen.getByRole("button", { name: "选择文件" }));

    await userEvent.click(screen.getByRole("button", { name: "导入" }));

    expect(await screen.findByText(/选中的是目录而不是文件/)).toBeInTheDocument();
    expect(create).not.toHaveBeenCalled();
  });

  it("stores the real path and closes only after the record was written", async () => {
    inspect.mockResolvedValue({ exists: true, isFile: true });
    const onClose = renderModal();
    await userEvent.click(screen.getByRole("button", { name: "选择文件" }));

    await userEvent.click(screen.getByRole("button", { name: "导入" }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(inspect).toHaveBeenCalledWith("/tmp/ep04.mkv");
    expect(create).toHaveBeenCalledTimes(1);
    const stored = create.mock.calls[0]?.[0] as { videoPath: string; title: string };
    expect(stored.videoPath).toBe("/tmp/ep04.mkv");
    expect(stored.title).toBe("ep04");
  });
});
