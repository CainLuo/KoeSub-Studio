import type {
  ModelRecord,
  ModelVariant,
  RuntimeBackend,
  TestLogLine,
  TestRun,
} from "@/domain/types";
import { runtimeLabels } from "@/domain/labels";

export interface LabRequest {
  mode: "compatibility" | "inference";
  model: ModelRecord;
  variant: ModelVariant;
  backend: RuntimeBackend;
  deviceLabel: string;
  audioName: string;
  referenceText: string;
  language: string;
  threads: number;
  temperature: number;
}

export interface LabCallbacks {
  signal: AbortSignal;
  onProgress: (progress: number, stageLabel: string) => void;
  onLog: (line: TestLogLine) => void;
}

export class LabCancelledError extends Error {
  constructor() {
    super("测试已取消");
    this.name = "LabCancelledError";
  }
}

/** Thrown when the requested engine has no runtime adapter yet. */
export class EngineUnavailableError extends Error {
  readonly code = "missing_runtime_dependency";
  readonly modelName: string;
  readonly family: string;

  constructor(modelName: string, family: string) {
    super(
      `Missing runtime dependency: ${family} engine adapter 尚未实现（Phase 4 接入）。本次未加载模型，也不会产出任何指标。`,
    );
    this.name = "EngineUnavailableError";
    this.modelName = modelName;
    this.family = family;
  }
}

let logSequence = 0;

function log(callbacks: LabCallbacks, level: TestLogLine["level"], message: string): void {
  logSequence += 1;
  callbacks.onLog({
    id: `log-${logSequence}`,
    at: new Date().toISOString(),
    level,
    message,
  });
}

/**
 * Test runner stub.
 *
 * No inference runtime exists yet, so this never fabricates a `TestRun`: it logs
 * only what is actually known and then throws `EngineUnavailableError`. The first
 * real implementation keeps this signature and resolves with a measured run.
 */
export async function runLabTest(
  request: LabRequest,
  callbacks: LabCallbacks,
): Promise<TestRun> {
  log(
    callbacks,
    "info",
    `目标：${request.model.name} · ${request.variant.quantization.toUpperCase()} · ${runtimeLabels[request.backend]}`,
  );
  callbacks.onProgress(10, "检查运行时");
  if (callbacks.signal.aborted) throw new LabCancelledError();

  log(
    callbacks,
    "info",
    request.variant.installed
      ? `模型文件已安装：${request.variant.files.join(", ")}`
      : "模型文件未安装（模型下载器尚未实现，download_model · Phase 2）",
  );

  const error = new EngineUnavailableError(request.model.name, request.model.family);
  log(callbacks, "error", error.message);
  // Nothing ran, so progress must not advance: a failed stub at 100% would read
  // like a completed test in the status card.
  throw error;
}
