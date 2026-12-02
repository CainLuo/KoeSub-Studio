import { beforeEach, describe, expect, it, vi } from "vitest";

const canInstallMock = vi.fn();
const listMock = vi.fn();
const installMock = vi.fn();
const removeMock = vi.fn();
const cancelMock = vi.fn();
const listenMock = vi.fn();

vi.mock("@/services/runtimeService", () => ({
  canInstallRuntimes: () => canInstallMock(),
  listRuntimes: () => listMock(),
  installRuntime: (id: string, source: string) => installMock(id, source),
  removeRuntime: (id: string) => removeMock(id),
  cancelRuntimeInstall: (id: string) => cancelMock(id),
  listenRuntimeProgress: (handler: unknown) => listenMock(handler),
  isRuntimeInstallCancelled: (error: unknown) =>
    typeof error === "object" && error !== null && (error as { kind?: string }).kind === "cancelled",
}));

import { defaultSettings } from "@/domain/defaultSettings";
import { useAppStore } from "@/store/appStore";
import { useRuntimeStore } from "@/store/runtimeStore";

const component = {
  id: "llama-cpp",
  name: "llama.cpp",
  version: "b12843",
  license: "MIT",
  summary: "本地 GGUF 推理运行时",
  sourceUrl: "https://example.invalid",
  platform: "macos-aarch64",
  backend: "Metal",
  downloadBytes: 16_960_908,
  platformNote: null,
  status: "not_installed" as const,
  installedPath: null,
  installedBytes: null,
  installedAt: null,
  managed: true,
};

const installed = {
  ...component,
  status: "installed" as const,
  installedPath: "/tmp/runtimes/llama-cpp/b12843",
  installedBytes: 91_000_000,
  installedAt: "2026-11-29T09:00:00.000Z",
};

function resetStore() {
  useRuntimeStore.setState({
    components: [],
    status: "idle",
    error: null,
    installing: null,
    progress: null,
    componentErrors: {},
    mirrorFallbacks: {},
  });
}

describe("useRuntimeStore", () => {
  beforeEach(() => {
    canInstallMock.mockReset().mockReturnValue(true);
    listMock.mockReset();
    installMock.mockReset();
    removeMock.mockReset();
    cancelMock.mockReset();
    listenMock.mockReset().mockResolvedValue(() => {});
    useAppStore.setState({ settings: defaultSettings });
    resetStore();
  });

  it("reports the browser preview as unavailable instead of an empty install list", async () => {
    canInstallMock.mockReturnValue(false);

    await useRuntimeStore.getState().hydrate();

    const state = useRuntimeStore.getState();
    expect(state.status).toBe("unavailable");
    expect(state.error).toContain("浏览器预览");
    expect(listMock).not.toHaveBeenCalled();
  });

  it("reads the catalogue state from the backend", async () => {
    listMock.mockResolvedValue([component]);

    await useRuntimeStore.getState().hydrate();

    const state = useRuntimeStore.getState();
    expect(state.status).toBe("ready");
    expect(state.components).toEqual([component]);
  });

  it("keeps the real failure message when the catalogue cannot be read", async () => {
    listMock.mockRejectedValue(new Error("本地数据库不可用"));

    await useRuntimeStore.getState().hydrate();

    const state = useRuntimeStore.getState();
    expect(state.status).toBe("failed");
    expect(state.error).toContain("本地数据库不可用");
  });

  it("records progress from the installer and adopts the installed entry", async () => {
    let emit: ((progress: unknown) => void) | null = null;
    const unlisten = vi.fn();
    listenMock.mockImplementation(async (handler: (progress: unknown) => void) => {
      emit = handler;
      return unlisten;
    });
    installMock.mockImplementation(async () => {
      emit?.({
        componentId: "llama-cpp",
        version: "b12843",
        downloaded: 8_480_454,
        total: 16_960_908,
        stage: "downloading",
      });
      return installed;
    });
    useRuntimeStore.setState({ components: [component], status: "ready" });
    useAppStore.setState({ settings: { ...defaultSettings, downloadSource: "mirror" } });

    const pending = useRuntimeStore.getState().install("llama-cpp");
    await pending;

    expect(listenMock).toHaveBeenCalled();
    expect(unlisten).toHaveBeenCalled();
    expect(installMock).toHaveBeenCalledWith("llama-cpp", "mirror");
    const state = useRuntimeStore.getState();
    expect(state.installing).toBeNull();
    expect(state.progress).toBeNull();
    expect(state.components[0].status).toBe("installed");
    expect(state.components[0].installedBytes).toBe(91_000_000);
  });

  it("offers the mirror only after a real failure on the official source", async () => {
    installMock.mockRejectedValue(new Error("无法连接下载地址"));
    useRuntimeStore.setState({ components: [component], status: "ready" });

    await useRuntimeStore.getState().install("llama-cpp");

    expect(useRuntimeStore.getState().mirrorFallbacks["llama-cpp"]).toBe(true);
  });

  it("does not offer the mirror for a cancel", async () => {
    installMock.mockRejectedValue({ kind: "cancelled", message: "安装已取消" });
    useRuntimeStore.setState({ components: [component], status: "ready" });

    await useRuntimeStore.getState().install("llama-cpp");

    expect(useRuntimeStore.getState().mirrorFallbacks["llama-cpp"]).toBe(false);
  });

  it("retryWithMirror saves the mirror source and installs again", async () => {
    installMock.mockResolvedValue(installed);
    useRuntimeStore.setState({ components: [component], status: "ready" });

    await useRuntimeStore.getState().retryWithMirror("llama-cpp");

    expect(useAppStore.getState().settings.downloadSource).toBe("mirror");
    expect(installMock).toHaveBeenCalledWith("llama-cpp", "mirror");
    expect(useRuntimeStore.getState().components[0].status).toBe("installed");
  });

  it("shows a cancel as a pause, not a failure", async () => {
    installMock.mockRejectedValue({ kind: "cancelled", message: "安装已取消" });
    useRuntimeStore.setState({ components: [component], status: "ready" });

    await useRuntimeStore.getState().install("llama-cpp");

    const state = useRuntimeStore.getState();
    expect(state.installing).toBeNull();
    expect(state.componentErrors["llama-cpp"]).toContain("可继续");
    expect(state.components[0].status).toBe("not_installed");
  });

  it("turns a removed runtime back into not installed", async () => {
    removeMock.mockResolvedValue(undefined);
    useRuntimeStore.setState({ components: [installed], status: "ready" });

    await useRuntimeStore.getState().remove("llama-cpp");

    const state = useRuntimeStore.getState();
    expect(state.components[0].status).toBe("not_installed");
    expect(state.components[0].installedPath).toBeNull();
  });

  it("keeps the backend message when removal fails", async () => {
    removeMock.mockRejectedValue(new Error("删除 /tmp/runtimes 失败"));
    useRuntimeStore.setState({ components: [installed], status: "ready" });

    await useRuntimeStore.getState().remove("llama-cpp");

    const state = useRuntimeStore.getState();
    expect(state.components[0].status).toBe("installed");
    expect(state.componentErrors["llama-cpp"]).toContain("删除");
  });
});
