import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RuntimeComponent } from "@/domain/types";

const installMock = vi.fn();
const removeMock = vi.fn();
const listenMock = vi.fn();

vi.mock("@/services/runtimeService", () => ({
  canInstallRuntimes: () => true,
  listRuntimes: vi.fn().mockResolvedValue([]),
  installRuntime: (componentId: string, source: string) =>
    installMock(componentId, source),
  cancelRuntimeInstall: vi.fn(),
  removeRuntime: (componentId: string) => removeMock(componentId),
  listenRuntimeProgress: (handler: unknown) => listenMock(handler),
  isRuntimeInstallCancelled: () => false,
}));

import { defaultSettings } from "@/domain/defaultSettings";
import { useAppStore } from "@/store/appStore";
import { useRuntimeStore } from "@/store/runtimeStore";
import { RuntimesPanel } from "@/features/settings/RuntimesPanel";

const llama: RuntimeComponent = {
  id: "llama-cpp",
  name: "llama.cpp",
  version: "b12843",
  license: "MIT",
  summary: "本地 GGUF 推理运行时",
  sourceUrl: "https://github.com/ggml-org/llama.cpp",
  platform: "macos-aarch64",
  backend: "Metal",
  downloadBytes: 16_960_908,
  platformNote: null,
  status: "not_installed",
  installedPath: null,
  installedBytes: null,
  installedAt: null,
  managed: true,
};

const ffmpeg: RuntimeComponent = {
  ...llama,
  id: "ffmpeg",
  name: "FFmpeg",
  summary: "提取 16 kHz 单声道音频",
  platform: "macos-aarch64",
  backend: null,
  status: "missing",
  installedPath: "/Users/test/Library/Application Support/studio.koesub.app/runtimes/ffmpeg",
  installedBytes: 91_000_000,
  installedAt: "2026-12-01T09:00:00.000Z",
};

function reset() {
  useAppStore.setState({
    settings: { ...defaultSettings, downloadSource: "official" },
    settingsError: null,
  });
  useRuntimeStore.setState({
    components: [],
    status: "ready",
    error: null,
    installing: null,
    progress: null,
    componentErrors: {},
    mirrorFallbacks: {},
  });
}

describe("RuntimesPanel", () => {
  beforeEach(() => {
    installMock.mockReset();
    removeMock.mockReset();
    listenMock.mockReset().mockResolvedValue(() => {});
    reset();
  });

  it("shows installed and missing runtimes with the action each one allows", () => {
    useRuntimeStore.setState({ components: [{ ...llama, status: "installed" }, ffmpeg] });

    render(<RuntimesPanel />);

    expect(screen.getByText("已安装")).toBeInTheDocument();
    expect(screen.getByText("文件缺失")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "重新安装" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "移除" })).toHaveLength(2);
  });

  it("reports a platform without a prebuilt build instead of offering one", () => {
    useRuntimeStore.setState({
      components: [{ ...llama, status: "unsupported", platformNote: "该平台未提供预编译包" }],
    });

    render(<RuntimesPanel />);

    expect(screen.getByText("该平台未提供")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "无预编译包" })).toBeDisabled();
  });

  it("shows the browser preview reason in place of an install list", () => {
    useRuntimeStore.setState({
      status: "unavailable",
      error: "浏览器预览不安装运行时；请在桌面应用中一键安装基础运行环境。",
    });

    render(<RuntimesPanel />);

    expect(
      screen.getByText("浏览器预览不安装运行时；请在桌面应用中一键安装基础运行环境。"),
    ).toBeInTheDocument();
  });

  it("installs through the store with the saved source and adopts the result", async () => {
    installMock.mockResolvedValue({
      ...llama,
      status: "installed",
      installedPath: "/tmp/runtimes/llama-cpp/b12843",
      installedBytes: 91_000_000,
      installedAt: "2026-12-03T09:00:00.000Z",
    });
    useRuntimeStore.setState({ components: [llama] });

    render(<RuntimesPanel />);
    await userEvent.click(screen.getByRole("button", { name: "一键安装" }));

    expect(await screen.findByText("已安装")).toBeInTheDocument();
    expect(installMock).toHaveBeenCalledWith("llama-cpp", "official");
  });
});
