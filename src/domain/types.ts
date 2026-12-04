/**
 * Domain types shared by the UI and the Tauri command bridge.
 *
 * The app has one job: turn the Japanese speech in a video into text. These
 * types describe only that pipeline; missing values stay `null` and unsupported
 * capabilities are reported instead of simulated.
 */

export type ModelCategory = "asr" | "translation" | "separation";

export type Quantization = "q5_0" | "q8_0" | "q4_k_m" | "fp32";

export interface ModelVariant {
  id: string;
  quantization: Quantization;
  sizeBytes: number;
  /** The single GGML file whisper.cpp loads. */
  fileName: string;
  /** `null` until the published file was hashed on this machine. */
  sha256: string | null;
  downloadUrl: string;
  /** True only when `model_files` holds a verified row for this variant. */
  installed: boolean;
  note: string;
}

export interface ModelRecord {
  id: string;
  name: string;
  family: string;
  /** `asr` by whisper.cpp, `translation` by llama.cpp, `separation` by ONNX. */
  category: ModelCategory;
  version: string;
  description: string;
  license: string;
  sourceUrl: string;
  memoryRequirementGb: number;
  defaultVariantId: string;
  variants: ModelVariant[];
}

export type ProjectStatus = "idle" | "running" | "ready" | "failed";

export type PipelineStage = "import" | "extract" | "transcribe" | "done";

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
  updatedAt: string;
  createdAt: string;
  thumbnailHue: number;
  asrModels: string[];
}

/** Whether a cue's Japanese text has been proofread. */
export type CueStatus = "needs_review" | "confirmed" | "unintelligible" | "rejected";

/** One whisper.cpp segment plus its human translation and review state. */
export interface SubtitleCue {
  id: string;
  order: number;
  startMs: number;
  endMs: number;
  japanese: string;
  /** Empty until the bilingual editor fills it in. */
  chinese: string;
  status: CueStatus;
}

/**
 * A local runtime the app installs itself (FFmpeg). Mirrors `RuntimeView` in
 * `src-tauri/src/runtime_commands.rs`.
 */
export type RuntimeStatus = "installed" | "missing" | "not_installed" | "unsupported";

export interface RuntimeComponent {
  id: string;
  name: string;
  version: string;
  license: string;
  summary: string;
  sourceUrl: string;
  platform: string | null;
  /**
   * GPU backend this machine would install: `Metal`, `CUDA`, `Vulkan`, `CPU`, or
   * `通用` for a component that does not need one. `null` when no build is
   * pinned for this platform.
   */
  backend: string | null;
  downloadBytes: number | null;
  platformNote: string | null;
  status: RuntimeStatus;
  installedPath: string | null;
  installedBytes: number | null;
  installedAt: string | null;
  /** True when the app installs it; `false` means it is only detected (whisper-cli). */
  managed: boolean;
}

export type DownloadSource = "official" | "mirror";

/** `crlf` exists for players on Windows that mangle LF-only subtitle files. */
export type LineEnding = "lf" | "crlf";

/** Formats the export dialog can build. SRT and ASS are timed, TXT is not. */
export type ExportFormat = "srt" | "ass" | "txt";

export interface AppSettings {
  theme: "dark" | "light";
  density: "comfortable" | "compact";
  modelDirectory: string;
  /**
   * `model_files.model_id` to recognize with, or `null` for "the first
   * installed one". Kept in settings so a second Whisper model can be chosen
   * without guessing which row the database returns first.
   */
  asrModelId: string | null;
  /** Bumped into every batch export file name; empty keeps the bare name. */
  exportFileNamePrefix: string;
  exportLineEnding: LineEnding;
  /** Threads handed to whisper-cli. */
  cpuThreads: number;
  /** Speech isolation before whisper.cpp: dialogue extraction, denoise, levelling. */
  vocalEnhancement: boolean;
  /** Optional Demucs vocal separation before whisper.cpp; needs its model. */
  mlSeparation: boolean;
  srtBom: boolean;
  downloadSource: DownloadSource;
  reduceMotion: boolean;
}

/** Mirrors `AsrEngineStatus` in `src-tauri/src/asr.rs`. */
export interface AsrModelInfo {
  modelId: string;
  variantId: string;
  fileName: string;
  sizeBytes: number;
}

export interface AsrEngineStatus {
  available: boolean;
  binaryPath: string | null;
  version: string | null;
  model: AsrModelInfo | null;
  ffmpegPath: string | null;
  hint: string | null;
}

/** Mirrors `TranslationEngineStatus` in `src-tauri/src/translation.rs`. */
export interface TranslationModelInfo {
  modelId: string;
  variantId: string;
  fileName: string;
  sizeBytes: number;
}

export interface TranslationEngineStatus {
  available: boolean;
  serverPath: string | null;
  model: TranslationModelInfo | null;
  hint: string | null;
}

/** Mirrors `ProgressPayload` in `src-tauri/src/translation.rs`. */
export interface TranslationProgress {
  projectId: string;
  stage: "starting" | "translating" | "done";
  done: number;
  total: number;
  message: string;
}

/** Mirrors `TranslationOutcome` in `src-tauri/src/translation.rs`. */
export interface TranslationOutcome {
  projectId: string;
  translated: number;
  skipped: number;
  modelName: string;
}

/** Mirrors `ProgressPayload` in `src-tauri/src/asr.rs`. */
export interface TranscriptionProgress {
  projectId: string;
  stage: "extracting" | "transcribing" | "done";
  /** 0–1, or `null` while whisper.cpp has not reported a percentage. */
  progress: number | null;
  message: string;
}
