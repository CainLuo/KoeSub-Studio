import type {
  ModelRecord,
  ModelVariant,
  RuntimeBackend,
  TestLogLine,
  TestMetrics,
  TestRun,
} from "@/domain/types";
import { runtimeLabels } from "@/domain/labels";
import { mockHardware } from "@/data/mockData";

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

function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new LabCancelledError());
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new LabCancelledError());
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function log(
  callbacks: LabCallbacks,
  level: TestLogLine["level"],
  message: string,
): void {
  callbacks.onLog({
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    at: new Date().toISOString(),
    level,
    message,
  });
}

function makeRunId(): string {
  return `run-${Date.now().toString(36)}`;
}

const mockTranscripts: Record<string, string> = {
  "kotoba-whisper-v2.2": "おはよう。今日も早いね。\nうん、昨夜はあまり眠れなくて。",
  "qwen3-asr-1.7b": "おはよう。今日も早いね。\nうん、昨夜はあまり眠れなくて。",
  "qwen3-asr-0.6b": "おはよう。今日も早いね。\nうん、昨日はあまり眠れなくて。",
};

function successTranscript(model: ModelRecord): string {
  const byId = mockTranscripts[model.id];
  if (byId) return byId;
  if (model.category === "vad") {
    return "检测到 14 个语音区间，语音总时长 51.2 秒，静音区间 8.8 秒。";
  }
  if (model.category === "aligner") {
    return "对齐完成：15 条字幕已生成字符级时间戳（模拟结果）。";
  }
  return "（该模型的模拟推理输出尚未配置）";
}

function buildMetrics(
  request: LabRequest,
  loadMs: number,
  totalMs: number,
  audioDurationMs: number,
): TestMetrics {
  const accelerated = request.backend === "metal" || request.backend === "mlx" || request.backend === "directml";
  const baseRtf = accelerated ? 0.11 : 0.32;
  const rtf = Number((baseRtf + Math.random() * 0.06).toFixed(3));
  const sizeMb = request.variant.sizeBytes / 1024 ** 2;
  return {
    loadMs: Math.round(loadMs),
    firstTokenMs: request.mode === "inference" ? Math.round(180 + Math.random() * 380) : null,
    totalMs: Math.round(totalMs),
    audioDurationMs,
    realTimeFactor: request.mode === "inference" ? rtf : null,
    peakMemoryMb: Math.round(Math.max(64, sizeMb * 1.28 + 240 + Math.random() * 180)),
    deviceLabel: request.deviceLabel,
    cer:
      request.mode === "inference" && request.model.category === "asr"
        ? Number((0.024 + Math.random() * 0.026).toFixed(4))
        : null,
    wer:
      request.mode === "inference" && request.model.category === "asr"
        ? Number((0.055 + Math.random() * 0.04).toFixed(4))
        : null,
    missingLineRate: request.mode === "inference" && request.model.category === "asr" ? 0 : null,
    duplicateRate: request.mode === "inference" && request.model.category === "asr" ? 0.006 : null,
  };
}

function failedRun(
  request: LabRequest,
  logs: TestLogLine[],
  errorSummary: string,
  loadMs: number | null,
): TestRun {
  return {
    id: makeRunId(),
    modelId: request.model.id,
    modelName: request.model.name,
    variantId: request.variant.id,
    quantization: request.variant.quantization,
    backend: request.backend,
    deviceLabel: request.deviceLabel,
    audioName: request.audioName,
    referenceText: request.referenceText,
    startedAt: new Date().toISOString(),
    status: "failed",
    dataSource: "mock",
    transcript: "",
    errorSummary,
    metrics: {
      loadMs,
      firstTokenMs: null,
      totalMs: null,
      audioDurationMs: request.mode === "inference" ? 60_000 : null,
      realTimeFactor: null,
      peakMemoryMb: null,
      deviceLabel: null,
      cer: null,
      wer: null,
      missingLineRate: null,
      duplicateRate: null,
    },
    logs,
  };
}

/**
 * Mock test runner for Phase 1.
 *
 * It deliberately fails when the requested engine is not actually implemented,
 * instead of pretending every combination works. Every produced TestRun carries
 * `dataSource: "mock"` so the UI can label it.
 */
export async function runMockLabTest(
  request: LabRequest,
  callbacks: LabCallbacks,
): Promise<TestRun> {
  const logs: TestLogLine[] = [];
  const emit = (level: TestLogLine["level"], message: string) => {
    log(callbacks, level, message);
    logs.push({ id: `local-${logs.length}`, at: new Date().toISOString(), level, message });
  };

  const startedAt = Date.now();
  emit("info", `启动 ${request.mode === "compatibility" ? "兼容性" : "推理"}测试（模拟引擎）`);
  emit("info", `目标：${request.model.name} · ${request.variant.quantization.toUpperCase()} · ${runtimeLabels[request.backend]}`);

  callbacks.onProgress(4, "检查环境");
  await wait(220, callbacks.signal);
  emit("info", `操作系统 ${mockHardware.osName} ${mockHardware.osVersion} · ${mockHardware.cpuArchitecture}`);
  emit("info", `CPU ${mockHardware.cpuModel} · ${request.threads} 线程 · 内存 ${mockHardware.memoryGb} GB`);

  callbacks.onProgress(12, "检查运行时");
  await wait(260, callbacks.signal);
  if (!request.variant.runtimes.includes(request.backend)) {
    emit("error", `所选运行时 ${runtimeLabels[request.backend]} 与模型变体不兼容`);
    return failedRun(request, logs, `Runtime mismatch: ${runtimeLabels[request.backend]} 不在该变体的支持列表中`, null);
  }
  if (request.backend === "metal" || request.backend === "mlx" || request.backend === "coreml") {
    emit("info", `${runtimeLabels[request.backend]} 设备可用：${mockHardware.gpuModel}`);
  } else {
    emit("info", `${runtimeLabels[request.backend]} 运行时探测完成`);
  }

  callbacks.onProgress(20, "检查模型文件");
  await wait(240, callbacks.signal);
  if (!request.variant.installed) {
    emit("error", "模型文件缺失，无法加载");
    return failedRun(request, logs, "Missing model file: 请先在模型中心完成下载与校验", null);
  }
  emit("info", `模型文件校验中：${request.variant.files.length} 个文件，SHA256 ${request.variant.sha256}`);

  if (request.model.engineState === "coming_soon") {
    callbacks.onProgress(28, "检查引擎适配");
    await wait(300, callbacks.signal);
    emit("warn", `${request.model.name} 的推理 Adapter 尚未接入`);
    emit("error", "兼容性测试失败：缺少原生运行时依赖");
    return failedRun(
      request,
      logs,
      `Missing runtime dependency: ${request.model.family} engine adapter 尚未实现（Phase 4 接入）`,
      null,
    );
  }

  callbacks.onProgress(34, "加载模型");
  const loadMs = 700 + Math.random() * 1_400;
  await wait(loadMs, callbacks.signal);
  emit("info", `模型加载完成：${Math.round(loadMs)} ms`);

  if (request.mode === "compatibility") {
    callbacks.onProgress(62, "校验依赖与设备");
    await wait(320, callbacks.signal);
    emit("info", "依赖检查通过：无缺失 DLL / dylib");
    emit("info", "GPU 后端可用性检查通过");
    callbacks.onProgress(84, "读取内存占用");
    await wait(240, callbacks.signal);
    const peak = Math.round(Math.max(64, (request.variant.sizeBytes / 1024 ** 2) * 1.28 + 260));
    emit("info", `峰值内存约 ${peak} MB`);
    callbacks.onProgress(100, "完成");
    return {
      id: makeRunId(),
      modelId: request.model.id,
      modelName: request.model.name,
      variantId: request.variant.id,
      quantization: request.variant.quantization,
      backend: request.backend,
      deviceLabel: request.deviceLabel,
      audioName: request.audioName,
      startedAt: new Date(startedAt).toISOString(),
      status: "passed",
      dataSource: "mock",
      transcript: "",
      metrics: {
        loadMs: Math.round(loadMs),
        firstTokenMs: null,
        totalMs: Math.round(Date.now() - startedAt),
        audioDurationMs: null,
        realTimeFactor: null,
        peakMemoryMb: peak,
        deviceLabel: request.deviceLabel,
        cer: null,
        wer: null,
        missingLineRate: null,
        duplicateRate: null,
      },
      logs,
    };
  }

  callbacks.onProgress(42, "预热推理");
  await wait(360, callbacks.signal);
  emit("info", `预热完成（language=${request.language}, temperature=${request.temperature}）`);

  const audioDurationMs = 60_000;
  for (let chunk = 1; chunk <= 4; chunk += 1) {
    callbacks.onProgress(42 + chunk * 10, `推理音频 ${chunk}/4`);
    await wait(650 + Math.random() * 350, callbacks.signal);
    emit("debug", `切片 ${chunk}/4 推理完成`);
  }

  callbacks.onProgress(88, "汇总指标");
  await wait(280, callbacks.signal);
  const totalMs = Date.now() - startedAt;
  const metrics = buildMetrics(request, loadMs, totalMs, audioDurationMs);
  emit("info", `推理完成：RTF ${metrics.realTimeFactor} · 峰值内存 ${metrics.peakMemoryMb} MB`);
  if (metrics.cer !== null) {
    emit("info", `CER ${(metrics.cer * 100).toFixed(2)}% · WER ${((metrics.wer ?? 0) * 100).toFixed(2)}%`);
  }
  emit("warn", "以上结果由模拟引擎生成，不代表真实模型精度");

  callbacks.onProgress(100, "完成");
  return {
    id: makeRunId(),
    modelId: request.model.id,
    modelName: request.model.name,
    variantId: request.variant.id,
    quantization: request.variant.quantization,
    backend: request.backend,
    deviceLabel: request.deviceLabel,
    audioName: request.audioName,
    referenceText: request.referenceText,
    startedAt: new Date(startedAt).toISOString(),
    status: "passed",
    dataSource: "mock",
    transcript: successTranscript(request.model),
    metrics,
    logs,
  };
}
