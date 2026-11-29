import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/modelService", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/modelService")>();
  return {
    ...actual,
    canManageModelFiles: () => true,
    downloadModel: vi.fn(),
    listModelFiles: vi.fn(async () => []),
    listenDownloadProgress: vi.fn(async () => () => {}),
    removeModelFiles: vi.fn(async () => 0),
  };
});

import { downloadModel, ModelDownloadError } from "@/services/modelService";
import { defaultSettings } from "@/domain/defaultSettings";
import { useAppStore } from "@/store/appStore";
import { downloadKey, useModelStore } from "@/store/modelStore";

const MODEL_ID = "qwen3-4b-gguf";
const VARIANT_ID = "qwen3-4b-q4km";
const KEY = downloadKey(MODEL_ID, VARIANT_ID);
const pristine = useModelStore.getState();

function downloadFailure(kind: "cancelled" | "failed"): void {
  const error = new ModelDownloadError(kind, kind === "cancelled" ? "已暂停" : "网络中断");
  vi.mocked(downloadModel).mockRejectedValue(error);
}

describe("modelStore download failure classification", () => {
  beforeEach(() => {
    useModelStore.setState(pristine, true);
    vi.mocked(downloadModel).mockReset();
  });

  it("treats a cancel as a paused variant and does not raise", async () => {
    downloadFailure("cancelled");

    await expect(
      useModelStore.getState().downloadVariant(MODEL_ID, VARIANT_ID, "/tmp/models"),
    ).resolves.toBeUndefined();

    expect(useModelStore.getState().downloads[KEY]?.state).toBe("cancelled");
  });

  it("marks a real error as failed and rethrows it so the caller can report it", async () => {
    const error = new ModelDownloadError("failed", "网络中断");
    vi.mocked(downloadModel).mockRejectedValue(error);

    await expect(
      useModelStore.getState().downloadVariant(MODEL_ID, VARIANT_ID, "/tmp/models"),
    ).rejects.toBe(error);

    expect(useModelStore.getState().downloads[KEY]?.state).toBe("failed");
  });

  it("fetches from the mirror when that source is chosen, with the same digest", async () => {
    vi.mocked(downloadModel).mockResolvedValue(undefined);
    useAppStore.setState({ settings: { ...defaultSettings, downloadSource: "mirror" } });

    await useModelStore.getState().downloadVariant(MODEL_ID, VARIANT_ID, "/tmp/models");

    const request = vi.mocked(downloadModel).mock.calls[0][0];
    expect(request.url).toContain("hf-mirror.com/Qwen/Qwen3-4B-GGUF");
    expect(request.url).not.toContain("huggingface.co");
    expect(request.sha256).toBeTruthy();
    useAppStore.setState({ settings: defaultSettings });
  });

  it("switches to the mirror and downloads again after an official-source failure", async () => {
    vi.mocked(downloadModel).mockResolvedValue(undefined);

    await useModelStore
      .getState()
      .downloadVariantViaMirror(MODEL_ID, VARIANT_ID, "/tmp/models");

    expect(useAppStore.getState().settings.downloadSource).toBe("mirror");
    expect(vi.mocked(downloadModel).mock.calls[0][0].url).toContain("hf-mirror.com");
    useAppStore.setState({ settings: defaultSettings });
  });

  it("keeps the official address when the official source is chosen", async () => {
    vi.mocked(downloadModel).mockResolvedValue(undefined);

    await useModelStore.getState().downloadVariant(MODEL_ID, VARIANT_ID, "/tmp/models");

    expect(vi.mocked(downloadModel).mock.calls[0][0].url).toContain("huggingface.co");
  });

  it("refuses a variant with no verifiable SHA-256 before calling the backend", async () => {
    const model = useModelStore
      .getState()
      .models.find((item) => item.variants.some((variant) => variant.sha256 === null));
    const variant = model?.variants.find((item) => item.sha256 === null);
    expect(model && variant).toBeTruthy();

    await expect(
      useModelStore.getState().downloadVariant(model?.id ?? "", variant?.id ?? "", "/tmp/models"),
    ).rejects.toThrow("SHA-256");
    expect(downloadModel).not.toHaveBeenCalled();
  });
});
