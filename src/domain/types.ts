/**
 * Domain types shared by the UI layer and (future) Tauri command bridge.
 *
 * These mirror the intended Rust contracts. No adapter fills them with invented
 * values: unavailable data stays `null`, and missing capabilities are reported
 * as unsupported rather than simulated.
 */

export type ModelCategory = "asr" | "aligner" | "vad" | "llm" | "translation";

export type Quantization =
  | "fp32"
  | "fp16"
  | "bf16"
  | "int8"
  | "int4"
  | "q8_0"
  | "q5_1"
  | "q5_0"
  | "q4_k_m"
  | "onnx"
  | "none";

export type RuntimeBackend =
  | "cpu"
  | "metal"
  | "mlx"
  | "vulkan"
  | "cuda"
  | "directml"
  | "coreml"
  | "onnxruntime";

export type DeviceKind = "cpu" | "gpu" | "npu";

/**
 * Compatibility is a measured result, never a marketing claim. `not_tested` is
 * the default state for anything we have not actually exercised on the current
 * device.
 */
export type CompatibilityStatus =
  | "supported"
  | "supported_cpu"
  | "supported_accelerated"
  | "experimental"
  | "unsupported"
  | "not_tested"
  | "missing_dependency"
  | "insufficient_memory"
  | "coming_soon";

export interface ModelVariant {
  id: string;
  quantization: Quantization;
  sizeBytes: number;
  /** Files that make up the variant, for download + integrity display. */
  files: string[];
  /** `null` means the hash has not been verified; downloads must stay disabled. */
  sha256: string | null;
  downloadUrl: string;
  runtimes: RuntimeBackend[];
  /** Measured compatibility on the current device; unmeasured stays `not_tested`. */
  compatibility: CompatibilityStatus;
  compatibilityNote?: string;
  /** True only when `model_files` holds a verified row for this variant. */
  installed: boolean;
}

export interface ModelRecord {
  id: string;
  name: string;
  family: string;
  category: ModelCategory;
  architecture: string;
  version: string;
  description: string;
  languages: string[];
  operatingSystems: string[];
  cpuArchitectures: string[];
  runtimes: RuntimeBackend[];
  devices: DeviceKind[];
  memoryRequirementGb: number;
  license: string;
  sourceUrl: string;
  defaultVariantId: string;
  variants: ModelVariant[];
  /** Whether this entry is wired to a real engine or not built yet. */
  engineState: "available" | "coming_soon";
}

export type ProjectStatus =
  | "in_progress"
  | "needs_review"
  | "completed"
  | "paused"
  | "failed";

export type PipelineStage =
  | "import"
  | "audio_extract"
  | "vad"
  | "asr"
  | "compare"
  | "review"
  | "alignment"
  | "translation"
  | "export";

export interface AudioTrackInfo {
  index: number;
  language: string;
  codec: string;
  channels: string;
  sampleRate: number;
  offsetMs: number;
  durationMs: number;
  selected?: boolean;
}

export interface Project {
  id: string;
  title: string;
  originalTitle: string;
  videoPath: string;
  durationMs: number;
  status: ProjectStatus;
  stage: PipelineStage;
  progress: number;
  cueCount: number;
  reviewCount: number;
  updatedAt: string;
  createdAt: string;
  audioTracks: AudioTrackInfo[];
  thumbnailHue: number;
  asrModels: string[];
}

export type JobStatus = "running" | "paused" | "queued" | "completed" | "failed";

export interface BackgroundJob {
  id: string;
  projectId: string;
  projectTitle: string;
  stage: PipelineStage;
  detail: string;
  progress: number;
  status: JobStatus;
  etaLabel: string;
}

export type CueStatus =
  | "confirmed"
  | "needs_review"
  | "unintelligible"
  | "rejected";

export type CueIssue = "text_diff" | "missing_line" | "duplicate" | "timing" | "long_line" | "empty_asr";

export interface AsrCandidate {
  modelId: string;
  modelName: string;
  text: string;
  confidence: number | null;
}

export interface SubtitleCue {
  id: string;
  order: number;
  startMs: number;
  endMs: number;
  japanese: string;
  chinese: string;
  status: CueStatus;
  issues: CueIssue[];
  asrCandidates: AsrCandidate[];
  speaker?: string;
  note?: string;
}

export interface CueEditEntry {
  id: string;
  cueId: string;
  at: string;
  field: "japanese" | "chinese" | "status";
  previous: string;
  next: string;
}

export type TestRunStatus = "idle" | "running" | "passed" | "failed" | "cancelled";

export interface TestLogLine {
  id: string;
  at: string;
  level: "debug" | "info" | "warn" | "error";
  message: string;
}

export interface TestMetrics {
  loadMs: number | null;
  firstTokenMs: number | null;
  totalMs: number | null;
  audioDurationMs: number | null;
  realTimeFactor: number | null;
  peakMemoryMb: number | null;
  deviceLabel: string | null;
  cer: number | null;
  wer: number | null;
  missingLineRate: number | null;
  duplicateRate: number | null;
}

export interface TestRun {
  id: string;
  modelId: string;
  modelName: string;
  variantId: string;
  quantization: Quantization;
  backend: RuntimeBackend;
  deviceLabel: string;
  audioName: string;
  referenceText?: string;
  startedAt: string;
  status: TestRunStatus;
  metrics: TestMetrics;
  transcript: string;
  logs: TestLogLine[];
  errorSummary?: string;
  /**
   * Provenance, labelled everywhere so it can never be mistaken for something
   * else: demo data, real inference, or a compatibility check that inspected the
   * installed files without loading a runtime.
   */
  dataSource: "mock" | "engine" | "inspection";
}

/**
 * Measured device profile. Every nullable field is one the platform did not
 * report: the UI shows 「未检测」 rather than filling it in.
 */
export interface HardwareProfile {
  osName: string | null;
  osVersion: string | null;
  cpuModel: string | null;
  cpuArchitecture: string;
  cpuCores: number;
  memoryGb: number;
  gpuModel: string | null;
  /** Platform capabilities advertised by the OS, not usable runtimes. */
  acceleration: string[];
  detectedAt: string;
  dataSource: "detected";
}

/**
 * A local runtime the app installs itself (llama.cpp today). Mirrors
 * `RuntimeView` in `src-tauri/src/runtime_commands.rs`.
 *
 * `missing` means a record exists but its binaries are gone, so the app must not
 * claim it can run; `unsupported` means this platform has no pinned build and the
 * install button stays disabled.
 */
export type RuntimeStatus = "installed" | "missing" | "not_installed" | "unsupported";

export interface RuntimeComponent {
  id: string;
  name: string;
  version: string;
  license: string;
  summary: string;
  sourceUrl: string;
  /** `<os>-<arch>` of the pinned build, or `null` when this platform has none. */
  platform: string | null;
  downloadBytes: number | null;
  /** Why this platform cannot install, when it cannot. */
  platformNote: string | null;
  status: RuntimeStatus;
  installedPath: string | null;
  installedBytes: number | null;
  installedAt: string | null;
}

/**
 * Where downloads are fetched from. Both sources serve the same bytes; the
 * catalogue SHA-256 decides, so a mirror can never change what gets installed.
 */
export type DownloadSource = "official" | "mirror";

export interface AppSettings {
  theme: "dark" | "light";
  density: "comfortable" | "compact";
  modelDirectory: string;
  cacheDirectory: string;
  cpuThreads: number;
  memoryPolicy: "balanced" | "low" | "aggressive";
  concurrentJobs: number;
  maxLoadedModels: number;
  /** Local GGUF model used for translation; empty means "not chosen yet". */
  translationModelId: string;
  llmContextLength: number;
  llmTemperature: number;
  llmTimeoutSeconds: number;
  srtBom: boolean;
  /** Prefix for batch export file names; empty means the default name. */
  exportFileNamePrefix: string;
  /** Official sources, or a China mirror for users who cannot reach them. */
  downloadSource: DownloadSource;
  reduceMotion: boolean;
}
