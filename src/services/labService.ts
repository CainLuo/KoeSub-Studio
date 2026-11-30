import { invoke, isTauri } from "@tauri-apps/api/core";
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
  /** Japanese line handed to a local text model; unused by ASR models. */
  prompt?: string;
  contextLength?: number;
  timeoutSeconds?: number;
  /** The user's model directory; the backend expands `~`. */
  directory: string;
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
      `Missing runtime dependency: ${family} 的推理适配器尚未实现。本次未加载模型，也不会产出任何指标。`,
    );
    this.name = "EngineUnavailableError";
    this.modelName = modelName;
    this.family = family;
  }
}

/**
 * Thrown in the browser preview: the compatibility check reads files and the
 * local database, neither of which exist there. It is not a failed test.
 */
export class LabDesktopRequiredError extends Error {
  readonly code = "desktop_required";

  constructor() {
    super("浏览器预览读不到模型文件与本地数据库；请在桌面应用中运行兼容性测试。");
    this.name = "LabDesktopRequiredError";
  }
}

/**
 * Says why the variant is not installed and what the user can actually do about
 * it. A variant without a checked SHA-256 cannot be downloaded at all, so
 * telling the user to download it would be wrong advice.
 */
function missingModelLine(variant: ModelVariant): string {
  if (variant.sha256 === null) {
    return "模型文件未安装：这个变体的文件清单与 SHA-256 尚未核对，应用内下载保持禁用，因此本机无法安装，也无法测试。";
  }
  return "模型文件未安装（可在模型中心下载后再测试）";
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
 * Runs the backend compatibility check: install record, file on disk, GGUF
 * header, declared quantization, memory and runtime support. The result is
 * stored in `test_runs` by the backend (`dataSource: "inspection"`); no
 * inference metric is invented.
 */
export async function runCompatibilityTest(request: LabRequest): Promise<TestRun> {
  if (!isTauri()) throw new LabDesktopRequiredError();
  try {
    return await invoke<TestRun>("run_compatibility_test", {
      request: {
        modelId: request.model.id,
        modelName: request.model.name,
        variantId: request.variant.id,
        family: request.model.family,
        quantization: request.variant.quantization,
        backend: request.backend,
        variantRuntimes: request.variant.runtimes,
        fileName: request.variant.files[0] ?? "",
        downloadable: request.variant.sha256 !== null,
        directory: request.directory,
        deviceLabel: request.deviceLabel,
      },
    });
  } catch (error) {
    throw error instanceof Error ? error : new Error(String(error));
  }
}

/**
 * Real inference through the installed llama.cpp. The backend refuses with its
 * reason when the model or runtime is missing, and only stores a run when the
 * engine actually generated text.
 */
export async function runInferenceTest(request: LabRequest): Promise<TestRun> {
  if (!isTauri()) throw new LabDesktopRequiredError();
  return invoke<TestRun>("run_inference_test", {
    request: {
      modelId: request.model.id,
      modelName: request.model.name,
      variantId: request.variant.id,
      family: request.model.family,
      quantization: request.variant.quantization,
      backend: request.backend,
      fileName: request.variant.files[0] ?? "",
      directory: request.directory,
      deviceLabel: request.deviceLabel,
      threads: request.threads,
      temperature: request.temperature,
      contextLength: request.contextLength ?? 16384,
      prompt: request.prompt ?? "",
      language: request.language,
      timeoutSeconds: request.timeoutSeconds ?? 120,
    },
  });
}

/** Stored test runs, newest first; the desktop's `test_runs` table is the source. */
export async function listTestRuns(): Promise<TestRun[]> {
  if (!isTauri()) throw new LabDesktopRequiredError();
  return invoke<TestRun[]>("list_test_runs");
}

/** Deletes the stored history. Returns how many rows were removed. */
export async function clearTestRuns(): Promise<number> {
  if (!isTauri()) throw new LabDesktopRequiredError();
  return invoke<number>("clear_test_runs");
}

/**
 * Test runner.
 *
 * Compatibility mode asks the backend for a real inspection of the installed
 * files. Inference mode still has no runtime, so it logs only what is actually
 * known and throws `EngineUnavailableError` instead of fabricating a `TestRun`.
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
      : missingModelLine(request.variant),
  );

  if (request.mode === "compatibility") {
    callbacks.onProgress(30, "读取模型文件与 GGUF 头部");
    const run = await runCompatibilityTest(request);
    // The checks happened in the backend; replay its lines so the log panel
    // shows the same evidence that was stored.
    for (const line of run.logs) callbacks.onLog(line);
    callbacks.onProgress(run.status === "passed" ? 100 : 60, "体检结束");
    return run;
  }

  if (request.model.engineState === "available") {
    callbacks.onProgress(30, "加载本机模型并生成");
    const run = await runInferenceTest(request);
    for (const line of run.logs) callbacks.onLog(line);
    callbacks.onProgress(100, "推理结束");
    return run;
  }

  const error = new EngineUnavailableError(request.model.name, request.model.family);
  log(callbacks, "error", error.message);
  // Nothing ran, so progress must not advance: a failed stub at 100% would read
  // like a completed test in the status card.
  throw error;
}
