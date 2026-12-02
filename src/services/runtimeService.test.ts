import { beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.fn();
const listenMock = vi.fn();

vi.mock("@tauri-apps/api/core", () => ({
  isTauri: () => Boolean((globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__),
  invoke: (...args: unknown[]) => invokeMock(...args),
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: (...args: unknown[]) => listenMock(...args),
}));

import {
  cancelRuntimeInstall,
  installRuntime,
  isRuntimeInstallCancelled,
  listRuntimes,
  removeRuntime,
  RuntimeServiceUnavailableError,
} from "@/services/runtimeService";

function useDesktop(desktop: boolean) {
  if (desktop) {
    (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
  } else {
    delete (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  }
}

const llama = {
  id: "llama-cpp",
  name: "llama.cpp",
  version: "b12843",
  license: "MIT",
  summary: "本地 GGUF 推理运行时",
  sourceUrl: "https://github.com/ggml-org/llama.cpp/releases/tag/b12843",
  platform: "macos-aarch64",
  backend: "Metal",
  downloadBytes: 16_960_908,
  platformNote: null,
  status: "installed" as const,
  installedPath: "/Users/someone/Library/Application Support/studio.koesub.app/runtimes/llama-cpp/b12843",
  installedBytes: 91_000_000,
  installedAt: "2026-11-29T09:00:00.000Z",
};

describe("runtimeService", () => {
  beforeEach(() => {
    invokeMock.mockReset();
    listenMock.mockReset();
    useDesktop(false);
  });

  it("refuses to read runtimes in the browser preview instead of inventing state", async () => {
    await expect(listRuntimes()).rejects.toBeInstanceOf(RuntimeServiceUnavailableError);
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it("lists the catalogue with the state the backend measured", async () => {
    useDesktop(true);
    invokeMock.mockResolvedValue([llama]);

    await expect(listRuntimes()).resolves.toEqual([llama]);
    expect(invokeMock).toHaveBeenCalledWith("list_runtimes");
  });

  it("installs by component id and returns what landed on disk", async () => {
    useDesktop(true);
    invokeMock.mockResolvedValue(llama);

    await expect(installRuntime("llama-cpp", "official")).resolves.toEqual(llama);
    expect(invokeMock).toHaveBeenCalledWith("install_runtime", {
      componentId: "llama-cpp",
      source: "official",
    });
  });

  it("passes the chosen source through, so the mirror is a real choice", async () => {
    useDesktop(true);
    invokeMock.mockResolvedValue(llama);

    await installRuntime("llama-cpp", "mirror");

    expect(invokeMock).toHaveBeenCalledWith("install_runtime", {
      componentId: "llama-cpp",
      source: "mirror",
    });
  });

  it("keeps a cancel distinguishable from a failure", async () => {
    useDesktop(true);
    invokeMock.mockRejectedValue({ kind: "cancelled", message: "安装已取消" });

    const error = await installRuntime("llama-cpp", "official").catch(
      (thrown: unknown) => thrown,
    );

    expect(isRuntimeInstallCancelled(error)).toBe(true);
    expect((error as Error).message).toBe("安装已取消");
  });

  it("surfaces a real failure with the backend message", async () => {
    useDesktop(true);
    invokeMock.mockRejectedValue({ kind: "failed", message: "SHA-256 校验失败" });

    const error = await installRuntime("llama-cpp", "mirror").catch(
      (thrown: unknown) => thrown,
    );

    expect(isRuntimeInstallCancelled(error)).toBe(false);
    expect((error as Error).message).toContain("SHA-256");
  });

  it("cancels and removes by component id", async () => {
    useDesktop(true);
    invokeMock.mockResolvedValue(true);

    await cancelRuntimeInstall("llama-cpp");
    expect(invokeMock).toHaveBeenLastCalledWith("cancel_runtime_install", {
      componentId: "llama-cpp",
    });

    invokeMock.mockResolvedValue(undefined);
    await removeRuntime("llama-cpp");
    expect(invokeMock).toHaveBeenLastCalledWith("remove_runtime", { componentId: "llama-cpp" });
  });

  it("subscribes to the runtime progress event", async () => {
    useDesktop(true);
    const unlisten = vi.fn();
    listenMock.mockResolvedValue(unlisten);
    const { listenRuntimeProgress } = await import("@/services/runtimeService");

    const result = await listenRuntimeProgress(() => {});

    expect(listenMock).toHaveBeenCalledWith("runtime-install-progress", expect.any(Function));
    expect(result).toBe(unlisten);
  });
});
