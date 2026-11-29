import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { DownloadSource, RuntimeComponent } from "@/domain/types";

/** Mirrors `ProgressPayload` in `src-tauri/src/runtime_commands.rs`. */
export type RuntimeProgressStage = "downloading" | "verifying" | "installing";

export interface RuntimeProgress {
  componentId: string;
  version: string;
  downloaded: number;
  total: number;
  stage: RuntimeProgressStage;
}

export const RUNTIME_PROGRESS_EVENT = "runtime-install-progress";

/**
 * Raised when runtimes cannot be managed here at all (browser preview). It is
 * distinct from a failed install: neither is shown as success.
 */
export class RuntimeServiceUnavailableError extends Error {}

export type RuntimeFailureKind = "cancelled" | "failed";

/**
 * Mirrors `RuntimeFailure`: `cancelled` is not an error, the partial archive is
 * kept so the next click resumes instead of starting over.
 */
export class RuntimeInstallError extends Error {
  readonly kind: RuntimeFailureKind;

  constructor(kind: RuntimeFailureKind, message: string) {
    super(message);
    this.name = "RuntimeInstallError";
    this.kind = kind;
  }
}

export function isRuntimeInstallCancelled(error: unknown): boolean {
  return error instanceof RuntimeInstallError && error.kind === "cancelled";
}

function toInstallError(error: unknown): RuntimeInstallError {
  if (typeof error === "object" && error !== null) {
    const payload = error as { kind?: unknown; message?: unknown };
    if (payload.kind === "cancelled" || payload.kind === "failed") {
      return new RuntimeInstallError(
        payload.kind,
        typeof payload.message === "string" ? payload.message : "安装失败。",
      );
    }
  }
  return new RuntimeInstallError(
    "failed",
    error instanceof Error ? error.message : String(error),
  );
}

/** True when the Rust backend can download and unpack a runtime. */
export function canInstallRuntimes(): boolean {
  return isTauri();
}

function assertDesktop(): void {
  if (!isTauri()) {
    throw new RuntimeServiceUnavailableError(
      "浏览器预览不安装运行时；请在桌面应用中一键安装基础运行环境。",
    );
  }
}

/** Catalogue entries with the install state the backend measured on disk. */
export async function listRuntimes(): Promise<RuntimeComponent[]> {
  assertDesktop();
  return invoke<RuntimeComponent[]>("list_runtimes");
}

/**
 * Downloads, verifies and unpacks one runtime. Resolves only when the binaries
 * are on disk and recorded; rejects with `RuntimeInstallError` otherwise.
 *
 * `source` only chooses where the archive is fetched from; the digest in the
 * catalogue is what the backend verifies either way.
 */
export async function installRuntime(
  componentId: string,
  source: DownloadSource,
): Promise<RuntimeComponent> {
  assertDesktop();
  try {
    return await invoke<RuntimeComponent>("install_runtime", { componentId, source });
  } catch (error) {
    throw toInstallError(error);
  }
}

/** Stops an install; the partial archive stays for a later resume. */
export async function cancelRuntimeInstall(componentId: string): Promise<boolean> {
  assertDesktop();
  return invoke<boolean>("cancel_runtime_install", { componentId });
}

/** Deletes one installed runtime's directory and its record. */
export async function removeRuntime(componentId: string): Promise<void> {
  assertDesktop();
  await invoke("remove_runtime", { componentId });
}

/** Subscribes to real byte progress from the Rust installer. */
export async function listenRuntimeProgress(
  handler: (progress: RuntimeProgress) => void,
): Promise<UnlistenFn> {
  assertDesktop();
  return listen<RuntimeProgress>(RUNTIME_PROGRESS_EVENT, (event) => handler(event.payload));
}
