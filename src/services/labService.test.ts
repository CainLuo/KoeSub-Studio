import { describe, expect, it } from "vitest";
import { modelCatalog } from "@/data/modelCatalog";
import type { TestLogLine } from "@/domain/types";
import {
  EngineUnavailableError,
  LabCancelledError,
  LabDesktopRequiredError,
  runCompatibilityTest,
  runLabTest,
  type LabRequest,
} from "@/services/labService";

function qwenRequest(mode: LabRequest["mode"] = "inference"): LabRequest {
  const model = modelCatalog.find((item) => item.id === "qwen3-4b-gguf");
  const variant = model?.variants[0];
  if (!model || !variant) throw new Error("the catalogue lost its qwen3-4b-gguf row");
  return {
    mode,
    model,
    variant,
    backend: "metal",
    deviceLabel: "test device",
    audioName: "",
    referenceText: "",
    language: "ja",
    threads: 4,
    temperature: 0.2,
    directory: "/tmp/koesub-models",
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

describe("runLabTest without an engine", () => {
  it("throws Missing runtime dependency and produces no run or metrics", async () => {
    const { progress, logs, callbacks: sink } = callbacks();

    await expect(runLabTest(qwenRequest("inference"), sink)).rejects.toBeInstanceOf(
      EngineUnavailableError,
    );

    expect(logs.some((line) => line.message.includes("Missing runtime dependency"))).toBe(true);
    // Nothing ran, so progress must stop at the check that produced the error.
    expect(progress).toEqual([10]);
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
