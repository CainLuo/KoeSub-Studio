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

/** Moves a project to the trash; its cues and review status stay in the database. */
export async function deleteProjectRecord(projectId: string): Promise<void> {
  assertDesktop();
  await invoke("delete_project", { projectId });
}

/** Projects in the trash, most recently deleted first. */
export async function listDeletedProjects(): Promise<Project[]> {
  assertDesktop();
  return invoke<Project[]>("list_deleted_projects");
}

/** Restores a trashed project with its cues and review status untouched. */
export async function restoreProjectRecord(projectId: string): Promise<void> {
  assertDesktop();
  await invoke("restore_project", { projectId });
}

/** One subtitle file read as text: the picker only returns a path. */
export interface SubtitleFile {
  path: string;
  /** Raw UTF-8 text, BOM included; the parser strips what it must. */
  contents: string;
  bytes: number;
}

export async function readSubtitleFile(path: string): Promise<SubtitleFile> {
  assertDesktop();
  return invoke<SubtitleFile>("read_subtitle_file", { path });
}

/**
 * Replaces the cue list with an imported file and marks the project ready. The
 * backend never attributes a recognition model: nothing was recognized.
 */
export async function importProjectCues(
  projectId: string,
  cues: SubtitleCue[],
): Promise<number> {
  assertDesktop();
  return invoke<number>("import_project_cues", { projectId, cues });
}

/** Renames a project without touching its cues or video path. */
export async function renameProjectRecord(projectId: string, title: string): Promise<void> {
  assertDesktop();
  await invoke("rename_project", { projectId, title });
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
