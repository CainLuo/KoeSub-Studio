import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

/** Mirrors `InstalledModelFile` in `src-tauri/src/db/model_files.rs`. */
export interface InstalledModelFile {
  modelId: string;
  variantId: string;
  category: string;
  fileName: string;
  sizeBytes: number;
  sha256: string;
  installedAt: string;
}

export type DownloadState =
  | "downloading"
  | "verifying"
  | "completed"
  | "failed"
  | "cancelled";

/** Mirrors `ProgressPayload` in `src-tauri/src/model_commands.rs`. */
export interface ModelDownloadProgress {
  modelId: string;
  variantId: string;
  downloaded: number;
  total: number;
  state: DownloadState;
}

export interface ModelDownloadRequest {
  modelId: string;
  variantId: string;
  category: string;
  /** The user's model directory from settings; the backend expands `~`. */
  directory: string;
  /** Every file the variant is made of; the backend refuses multi-file variants. */
  files: string[];
  url: string;
  sizeBytes: number;
  sha256: string;
}

export const DOWNLOAD_PROGRESS_EVENT = "model-download-progress";

/**
 * Raised when model files cannot be managed at all, e.g. in the browser
 * preview. It is distinct from a failed download: neither is shown as success.
 */
export class ModelServiceUnavailableError extends Error {}

export type DownloadFailureKind = "cancelled" | "failed" | "rejected";

/**
 * Mirrors `DownloadFailure` in `src-tauri/src/model_commands.rs`. `cancelled` is
 * not an error: the `.part` file is kept, so the variant is paused and resumable.
 */
export class ModelDownloadError extends Error {
  readonly kind: DownloadFailureKind;

  constructor(kind: DownloadFailureKind, message: string) {
    super(message);
    this.name = "ModelDownloadError";
    this.kind = kind;
  }
}

/** True when the user's own cancel stopped the download, not a real failure. */
export function isDownloadCancelled(error: unknown): boolean {
  return error instanceof ModelDownloadError && error.kind === "cancelled";
}

/** Accepts only the typed payload the command rejects with. */
function asDownloadFailure(error: unknown): ModelDownloadError | null {
  if (typeof error !== "object" || error === null) return null;
  const payload = error as { kind?: unknown; message?: unknown };
  const kind =
    payload.kind === "cancelled" || payload.kind === "failed" || payload.kind === "rejected"
      ? payload.kind
      : null;
  if (!kind) return null;
  return new ModelDownloadError(
    kind,
    typeof payload.message === "string" ? payload.message : "下载失败。",
  );
}

function assertDesktop(): void {
  if (!isTauri()) {
    throw new ModelServiceUnavailableError(
      "浏览器预览不读写模型文件；请在桌面应用中下载与管理模型。",
    );
  }
}

/** True when the Rust backend can touch the filesystem. */
export function canManageModelFiles(): boolean {
  return isTauri();
}

/** Files recorded as installed, read from SQLite (not from the catalogue). */
export async function listModelFiles(): Promise<InstalledModelFile[]> {
  assertDesktop();
  return invoke<InstalledModelFile[]>("list_model_files");
}

/**
 * Starts or resumes a download. Resolves only when the file is on disk and its
 * SHA-256 matched; rejects with a `ModelDownloadError` otherwise, including
 * `kind: "cancelled"` for a pause the user asked for.
 */
export async function downloadModel(request: ModelDownloadRequest): Promise<void> {
  assertDesktop();
  try {
    await invoke("download_model", { request });
  } catch (error) {
    throw (
      asDownloadFailure(error) ??
      new ModelDownloadError(
        "failed",
        error instanceof Error ? error.message : String(error),
      )
    );
  }
}

/** Asks the backend to stop; the partial file is kept for a later resume. */
export async function cancelModelDownload(
  modelId: string,
  variantId: string,
): Promise<boolean> {
  assertDesktop();
  return invoke<boolean>("cancel_download", { modelId, variantId });
}

/** Deletes a variant's files and its install records. Returns the row count. */
export async function removeModelFiles(
  modelId: string,
  variantId: string,
  directory: string,
): Promise<number> {
  assertDesktop();
  return invoke<number>("remove_model_files", { modelId, variantId, directory });
}

/** Subscribes to real byte progress reported by the Rust downloader. */
export async function listenDownloadProgress(
  handler: (progress: ModelDownloadProgress) => void,
): Promise<UnlistenFn> {
  assertDesktop();
  return listen<ModelDownloadProgress>(DOWNLOAD_PROGRESS_EVENT, (event) =>
    handler(event.payload),
  );
}
