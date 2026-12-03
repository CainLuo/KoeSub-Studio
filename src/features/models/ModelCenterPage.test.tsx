import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ModelRecord } from "@/domain/types";

const canManageMock = vi.fn();

vi.mock("@/services/modelService", () => ({
  canManageModelFiles: () => canManageMock(),
  listModelFiles: vi.fn().mockResolvedValue([]),
  downloadModel: vi.fn(),
  cancelModelDownload: vi.fn(),
  removeModelFiles: vi.fn(),
  listenDownloadProgress: vi.fn().mockResolvedValue(() => {}),
  isDownloadCancelled: () => false,
  ModelServiceUnavailableError: class ModelServiceUnavailableError extends Error {},
}));

import { useModelStore } from "@/store/modelStore";
import { ModelCenterPage } from "@/features/models/ModelCenterPage";

const model: ModelRecord = {
  id: "whisper-large-v3-turbo",
  name: "Whisper large-v3-turbo",
  family: "Whisper",
  category: "asr",
  version: "large-v3-turbo",
  description: "默认日语识别模型。",
  license: "MIT",
  sourceUrl: "https://huggingface.co/ggerganov/whisper.cpp",
  memoryRequirementGb: 2,
  defaultVariantId: "turbo-q5_0",
  variants: [
    {
      id: "turbo-q5_0",
      quantization: "q5_0",
      sizeBytes: 574_041_195,
      fileName: "ggml-large-v3-turbo-q5_0.bin",
      sha256: "394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2",
      downloadUrl: "https://example.invalid/ggml-large-v3-turbo-q5_0.bin",
      installed: true,
      note: "默认 · 速度优先",
    },
    {
      id: "turbo-q8_0",
      quantization: "q8_0",
      sizeBytes: 800_000_000,
      fileName: "ggml-large-v3-turbo-q8_0.bin",
      sha256: null,
      downloadUrl: "https://example.invalid/ggml-large-v3-turbo-q8_0.bin",
      installed: false,
      note: "尚未实测",
    },
  ],
};

describe("ModelCenterPage", () => {
  beforeEach(() => {
    canManageMock.mockReset().mockReturnValue(true);
    useModelStore.setState({
      models: [model],
      installedFiles: [],
      downloads: {},
      storage: "ready",
      storageError: null,
    });
  });

  it("offers the installed variant's files for removal", () => {
    render(<ModelCenterPage />);

    expect(screen.getByText("已安装")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "删除模型文件" })).toBeInTheDocument();
  });

  it("keeps an unhashed variant's download disabled and says why", () => {
    render(<ModelCenterPage />);

    expect(screen.getByText(/SHA-256 尚未实测/)).toBeInTheDocument();
    const download = screen.getByRole("button", { name: "下载" });
    expect(download).toBeDisabled();
    expect(download.getAttribute("title")).toContain("SHA-256 尚未实测");
  });

  it("disables downloads in the browser preview instead of invoking the backend", () => {
    canManageMock.mockReturnValue(false);

    render(<ModelCenterPage />);

    const download = screen.getByRole("button", { name: "下载" });
    expect(download).toBeDisabled();
    expect(download.getAttribute("title")).toBe("浏览器预览不下载模型");
  });
});
