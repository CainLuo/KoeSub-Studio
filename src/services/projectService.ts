import { invoke, isTauri } from "@tauri-apps/api/core";
import type { Project, SubtitleCue } from "@/domain/types";

/**
 * Raised when persistence cannot run at all, e.g. in the browser preview. It is
 * distinct from a failed write: neither is presented as saved.
 */
export class PersistenceUnavailableError extends Error {}

function assertDesktop(): void {
  if (!isTauri()) {
    throw new PersistenceUnavailableError(
      "浏览器预览不写入本地数据库；项目与字幕只在桌面应用中保存。",
    );
  }
}

/** Projects as stored in SQLite, most recently updated first. */
export async function listProjects(): Promise<Project[]> {
  assertDesktop();
  return invoke<Project[]>("list_projects");
}

export async function createProjectRecord(project: Project): Promise<void> {
  assertDesktop();
  await invoke("create_project", { project });
}

export async function loadProjectCues(projectId: string): Promise<SubtitleCue[]> {
  assertDesktop();
  return invoke<SubtitleCue[]>("load_project_cues", { projectId });
}

/**
 * Replaces the stored cue list, including the Japanese text, the Chinese
 * translation and the review status. The backend recomputes `cueCount` in the
 * same transaction.
 */
export async function saveProjectCues(
  projectId: string,
  cues: SubtitleCue[],
): Promise<void> {
  assertDesktop();
  await invoke("save_project_cues", { projectId, cues });
}
