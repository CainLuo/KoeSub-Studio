import { beforeEach, describe, expect, it, vi } from "vitest";

const canManageMock = vi.fn();
const listFilesMock = vi.fn();
const downloadMock = vi.fn();
const cancelMock = vi.fn();
const removeMock = vi.fn();
const listenMock = vi.fn();

vi.mock("@/services/modelService", () => ({
  canManageModelFiles: () => canManageMock(),
  listModelFiles: () => listFilesMock(),
  downloadModel: (request: unknown) => downloadMock(request),
  cancelModelDownload: (modelId: string, variantId: string) => cancelMock(modelId, variantId),
  removeModelFiles: (modelId: string, variantId: string, directory: string) =>
    removeMock(modelId, variantId, directory),
  listenDownloadProgress: (handler: unknown) => listenMock(handler),
  isDownloadCancelled: (error: unknown) =>
    typeof error === "object" && error !== null && (error as { kind?: string }).kind === "cancelled",
  ModelServiceUnavailableError: class ModelServiceUnavailableError extends Error {},
}));

import { defaultSettings } from "@/domain/defaultSettings";
import { modelDownloadUrl } from "@/domain/downloadSource";
import { modelCatalog } from "@/data/modelCatalog";
import { useAppStore } from "@/store/appStore";
import { downloadKey, useModelStore } from "@/store/modelStore";

const pristine = useModelStore.getState();
const model = modelCatalog[0];
const variant = model.variants[0];
const key = downloadKey(model.id, variant.id);

function installedFile() {
  return {
    modelId: model.id,
    variantId: variant.id,
    category: model.category,
    fileName: variant.fileName,
    sizeBytes: variant.sizeBytes,
    sha256: variant.sha256 ?? "",
    installedAt: "2026-12-03T09:00:00.000Z",
  };
}

describe("useModelStore", () => {
  beforeEach(() => {
    canManageMock.mockReset().mockReturnValue(true);
    listFilesMock.mockReset().mockResolvedValue([]);
    downloadMock.mockReset().mockResolvedValue(undefined);
    cancelMock.mockReset().mockResolvedValue(true);
    removeMock.mockReset().mockResolvedValue(1);
    listenMock.mockReset().mockResolvedValue(() => {});
    useModelStore.setState(pristine, true);
    useAppStore.setState({ settings: defaultSettings });
  });

  it("reports the browser preview instead of an empty install list", async () => {
    canManageMock.mockReturnValue(false);

    await useModelStore.getState().hydrate();

    const state = useModelStore.getState();
    expect(state.storage).toBe("unavailable");
    expect(state.storageError).toContain("浏览器预览");
    expect(listFilesMock).not.toHaveBeenCalled();
  });

  it("marks exactly the variant whose file the database recorded", async () => {
    listFilesMock.mockResolvedValue([installedFile()]);

    await useModelStore.getState().hydrate();

    const state = useModelStore.getState();
    expect(state.storage).toBe("ready");
    expect(state.models[0].variants[0].installed).toBe(true);
    // The catalogue has one variant per model today; the others must stay false.
    expect(state.models.slice(1).every((item) => item.variants.every((v) => !v.installed))).toBe(true);
  });

  it("refuses to download a variant whose SHA-256 was never measured", async () => {
    useModelStore.setState({
      models: [
        {
          ...model,
          variants: [{ ...variant, sha256: null }],
        },
      ],
    });

    await expect(
      useModelStore.getState().downloadVariant(model.id, variant.id, "/tmp/models"),
    ).rejects.toThrow("SHA-256");
    expect(downloadMock).not.toHaveBeenCalled();
  });

  it("hands the mirror URL to the backend while keeping the measured digest", async () => {
    useAppStore.setState({ settings: { ...defaultSettings, downloadSource: "mirror" } });

    await useModelStore.getState().downloadVariant(model.id, variant.id, "/tmp/models");

    const request = downloadMock.mock.calls[0]?.[0] as {
      url: string;
      sha256: string;
      files: string[];
      category: string;
      sizeBytes: number;
      directory: string;
    };
    expect(request.url).toBe(modelDownloadUrl(variant.downloadUrl, "mirror"));
    expect(request.sha256).toBe(variant.sha256);
    expect(request.files).toEqual([variant.fileName]);
    expect(request.category).toBe(model.category);
    expect(request.sizeBytes).toBe(variant.sizeBytes);
    expect(request.directory).toBe("/tmp/models");
    expect(useAppStore.getState().settings.downloadSource).toBe("mirror");
  });

  it("keeps a cancel as a pause instead of throwing", async () => {
    downloadMock.mockRejectedValue({ kind: "cancelled", message: "下载已取消" });

    await expect(
      useModelStore.getState().downloadVariant(model.id, variant.id, "/tmp/models"),
    ).resolves.toBeUndefined();
    expect(useModelStore.getState().downloads[key]?.state).toBe("cancelled");
  });

  it("rethrows a real failure and marks the variant failed", async () => {
    downloadMock.mockRejectedValue(new Error("SHA-256 校验失败"));

    await expect(
      useModelStore.getState().downloadVariant(model.id, variant.id, "/tmp/models"),
    ).rejects.toThrow("SHA-256");
    expect(useModelStore.getState().downloads[key]?.state).toBe("failed");
  });

  it("removes only the chosen variant's files and re-reads the rows", async () => {
    await useModelStore.getState().uninstallVariant(model.id, variant.id, "/tmp/models");

    expect(removeMock).toHaveBeenCalledWith(model.id, variant.id, "/tmp/models");
    expect(listFilesMock).toHaveBeenCalled();
    expect(useModelStore.getState().storage).toBe("ready");
  });

  it("switches the saved source to the mirror before retrying", async () => {
    await useModelStore.getState().downloadVariantViaMirror(model.id, variant.id, "/tmp/models");

    expect(useAppStore.getState().settings.downloadSource).toBe("mirror");
    const request = downloadMock.mock.calls[0]?.[0] as { url: string };
    expect(request.url).toBe(modelDownloadUrl(variant.downloadUrl, "mirror"));
  });
});
