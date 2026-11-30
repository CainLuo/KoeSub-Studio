import { beforeEach, describe, expect, it, vi } from "vitest";
import { modelCatalog } from "@/data/modelCatalog";
import type { TestLogLine, TestRun } from "@/domain/types";
import {
  EngineUnavailableError,
  LabCancelledError,
  LabDesktopRequiredError,
  runCompatibilityTest,
  runLabTest,
  type LabRequest,
} from "@/services/labService";

const tauri = vi.hoisted(() => ({ available: false, invoke: vi.fn() }));

vi.mock("@tauri-apps/api/core", () => ({
  isTauri: () => tauri.available,
  invoke: tauri.invoke,
}));

function qwenRequest(mode: LabRequest["mode"] = "inference"): LabRequest {
  const model = modelCatalog.find((item) => item.id === "qwen3-4b-gguf");
  const variant = model?.variants[0];
  if (!model || !variant) throw new Error("the catalogue lost its qwen3-4b-gguf row");
  return {
    mode,
    model,
    variant,
    backend: "cpu",
    deviceLabel: "test device",
    audioName: "",
    prompt: "おはよう。今日も早いね。",
    referenceText: "",
    language: "ja",
    threads: 4,
    temperature: 0.2,
    directory: "/tmp/koesub-models",
  };
}

function engineRun(): TestRun {
  return {
    id: "run-engine-1",
    modelId: "qwen3-4b-gguf",
    modelName: "Qwen3-4B",
    variantId: "qwen3-4b-q4km",
    quantization: "q4_k_m",
    backend: "cpu",
    deviceLabel: "CPU · 4 线程",
    audioName: "",
    referenceText: "おはよう。今日も早いね。",
    startedAt: "2026-11-30T03:00:00.000Z",
    status: "passed",
    metrics: {
      loadMs: 2100,
      firstTokenMs: 240,
      totalMs: 1400,
      audioDurationMs: null,
      realTimeFactor: null,
      peakMemoryMb: 2950,
      deviceLabel: "CPU · 4 线程",
      cer: null,
      wer: null,
      missingLineRate: null,
      duplicateRate: null,
    },
    transcript: "早上好。今天也很早呢。",
    logs: [
      {
        id: "engine-1",
        at: "2026-11-30T03:00:00.000Z",
        level: "info",
        message: "模型加载 · 通过：2100 ms 内完成加载并响应 /health",
      },
    ],
    dataSource: "engine",
  };
}

function callbacks() {
  const progress: number[] = [];
  const logs: TestLogLine[] = [];
  return {
    progress,
    logs,
    callbacks: {
      signal: new AbortController().signal,
      onProgress: (value: number) => progress.push(value),
      onLog: (line: TestLogLine) => logs.push(line),
    },
  };
}

describe("runLabTest inference", () => {
  beforeEach(() => {
    tauri.available = false;
    tauri.invoke.mockReset();
  });

  it("asks for the desktop app instead of generating in the browser", async () => {
    const { progress, logs, callbacks: sink } = callbacks();

    await expect(runLabTest(qwenRequest("inference"), sink)).rejects.toBeInstanceOf(
      LabDesktopRequiredError,
    );

    expect(progress).toEqual([10, 30]);
    expect(logs.some((line) => line.message.includes("Missing runtime dependency"))).toBe(false);
  });

  it("reports a cancel when the caller aborted before the run started", async () => {
    const controller = new AbortController();
    controller.abort();
    const logs: TestLogLine[] = [];

    await expect(
      runLabTest(qwenRequest("inference"), {
        signal: controller.signal,
        onProgress: () => {},
        onLog: (line) => logs.push(line),
      }),
    ).rejects.toBeInstanceOf(LabCancelledError);

    expect(logs.some((line) => line.level === "error")).toBe(false);
  });
});

describe("the local llama.cpp path", () => {
  beforeEach(() => {
    tauri.available = true;
    tauri.invoke.mockReset();
  });

  it("sends the prompt to the backend and replays the measured log", async () => {
    const run = engineRun();
    tauri.invoke.mockResolvedValue(run);
    const { progress, logs, callbacks: sink } = callbacks();

    const result = await runLabTest(qwenRequest("inference"), sink);

    expect(tauri.invoke).toHaveBeenCalledWith(
      "run_inference_test",
      expect.objectContaining({
        request: expect.objectContaining({
          prompt: "おはよう。今日も早いね。",
          contextLength: 16384,
          timeoutSeconds: 120,
          fileName: "Qwen3-4B-Q4_K_M.gguf",
        }),
      }),
    );
    expect(result).toBe(run);
    expect(result.dataSource).toBe("engine");
    expect(progress.at(-1)).toBe(100);
    expect(logs.some((line) => line.message.includes("模型加载"))).toBe(true);
  });

  it("still refuses a family whose adapter does not exist, without calling the backend", async () => {
    const model = modelCatalog.find((item) => item.id === "kotoba-whisper-v2.2");
    const variant = model?.variants.find((item) => item.id === "kotoba-q5_1");
    if (!model || !variant) throw new Error("the catalogue lost its kotoba row");

    await expect(
      runLabTest(
        { ...qwenRequest("inference"), model, variant },
        {
          signal: new AbortController().signal,
          onProgress: () => {},
          onLog: () => {},
        },
      ),
    ).rejects.toBeInstanceOf(EngineUnavailableError);

    expect(tauri.invoke).not.toHaveBeenCalled();
  });
});

describe("the missing-model log line", () => {
  it("does not suggest a download the catalogue has disabled", async () => {
    const model = modelCatalog.find((item) => item.id === "kotoba-whisper-v2.2");
    const variant = model?.variants.find((item) => item.id === "kotoba-q5_1");
    if (!model || !variant) throw new Error("the catalogue lost its kotoba row");
    const logs: TestLogLine[] = [];

    await expect(
      runLabTest(
        { ...qwenRequest("inference"), model, variant },
        {
          signal: new AbortController().signal,
          onProgress: () => {},
          onLog: (line) => logs.push(line),
        },
      ),
    ).rejects.toBeInstanceOf(EngineUnavailableError);

    expect(logs.some((line) => line.message.includes("下载保持禁用"))).toBe(true);
    expect(logs.some((line) => line.message.includes("可在模型中心下载"))).toBe(false);
  });
});

describe("the compatibility check outside the desktop shell", () => {
  beforeEach(() => {
    tauri.available = false;
    tauri.invoke.mockReset();
  });

  it("asks for the desktop app instead of pretending to inspect files", async () => {
    const { progress, callbacks: sink } = callbacks();

    await expect(runCompatibilityTest(qwenRequest("compatibility"))).rejects.toBeInstanceOf(
      LabDesktopRequiredError,
    );
    await expect(runLabTest(qwenRequest("compatibility"), sink)).rejects.toBeInstanceOf(
      LabDesktopRequiredError,
    );

    // The run stopped before any file was read, so no result is claimed.
    expect(progress).toEqual([10, 30]);
  });

  it("never produces a test run, so nothing is stored", async () => {
    const { logs, callbacks: sink } = callbacks();

    await expect(runLabTest(qwenRequest("compatibility"), sink)).rejects.toBeInstanceOf(
      LabDesktopRequiredError,
    );

    expect(logs.some((line) => line.message.includes("与目录一致"))).toBe(false);
  });
});
