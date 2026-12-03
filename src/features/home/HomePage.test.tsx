import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AsrEngineStatus, Project } from "@/domain/types";

const getStatusMock = vi.fn();
const canTranscribeMock = vi.fn();
const cancelMock = vi.fn();
const listenMock = vi.fn();

vi.mock("@/services/asrService", () => ({
  canTranscribe: () => canTranscribeMock(),
  getAsrEngineStatus: () => getStatusMock(),
  cancelTranscription: (projectId: string) => cancelMock(projectId),
  listenTranscriptionProgress: (handler: unknown) => listenMock(handler),
  transcribeProject: vi.fn(),
}));

import { useProjectStore } from "@/store/projectStore";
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
});
