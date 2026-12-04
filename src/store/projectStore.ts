import { create } from "zustand";
import type { Project, SubtitleCue, TranscriptionProgress } from "@/domain/types";
import { toSubtitleCues, type ImportedCue } from "@/domain/importSubtitles";
import {
  canTranscribe,
  cancelTranscription,
  listenTranscriptionProgress,
  transcribeProject,
} from "@/services/asrService";
import {
  createProjectRecord,
  deleteProjectRecord,
  importProjectCues,
  listDeletedProjects,
  listProjects,
  loadProjectCues,
  PersistenceUnavailableError,
  renameProjectRecord,
  restoreProjectRecord,
  saveProjectCues,
} from "@/services/projectService";

export type PersistenceStatus = "loading" | "ready" | "unavailable" | "error";

interface ProjectState {
  projects: Project[];
  cues: SubtitleCue[];
  activeProjectId: string;
  /** Live whisper.cpp progress per project while a run is active. */
  progress: Record<string, TranscriptionProgress>;
  persistence: PersistenceStatus;
  persistenceError: string | null;
  cuesLoading: boolean;
  /** Set when a cue edit could not be written; the edit stays on screen. */
  saveError: string | null;
  hydrate: () => Promise<void>;
  refreshProjects: () => Promise<void>;
  loadProject: (projectId: string) => Promise<void>;
  importProject: (input: {
    title: string;
    originalTitle: string;
    videoPath: string;
  }) => Promise<Project>;
  transcribe: (projectId: string) => Promise<void>;
  cancel: (projectId: string) => Promise<void>;
  /** Moves a project to the trash: the row, its cues and its reviews stay. */
  removeProject: (projectId: string) => Promise<void>;
  /** Projects in the trash, most recently deleted first. */
  trash: Project[];
  trashError: string | null;
  loadTrash: () => Promise<void>;
  /** Brings a trashed project back with its cues and review status. */
  restoreProject: (projectId: string) => Promise<void>;
  /** Replaces a project's cues with a parsed subtitle file. */
  importSubtitleCues: (projectId: string, imported: ImportedCue[]) => Promise<number>;
  /** Renames a project; an empty name is refused before writing. */
  renameProject: (projectId: string, title: string) => Promise<void>;
  /** Edits the text, timing or review status of one cue. */
  updateCue: (
    cueId: string,
    patch: Partial<Pick<SubtitleCue, "japanese" | "chinese" | "status" | "startMs" | "endMs">>,
  ) => void;
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function statusFromError(error: unknown): PersistenceStatus {
  return error instanceof PersistenceUnavailableError ? "unavailable" : "error";
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

let cueSaveTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Persists the latest cue list after a short pause, so typing does not write on
 * every keystroke. A write failure is surfaced instead of pretending it saved.
 */
function scheduleCueSave(projectId: string, cues: SubtitleCue[]): void {
  if (cueSaveTimer) clearTimeout(cueSaveTimer);
  cueSaveTimer = setTimeout(() => {
    cueSaveTimer = null;
    void saveProjectCues(projectId, cues).then(
      () => useProjectStore.setState({ saveError: null }),
      (error: unknown) => {
        useProjectStore.setState({
          saveError: `字幕没有写入本地数据库：${describeError(error)}。界面上的修改只在本次运行有效。`,
        });
      },
    );
  }, 400);
}

let progressSubscription: Promise<unknown> | null = null;

/** One listener per launch; the backend emits the real whisper percentage. */
function ensureProgressSubscription(): void {
  if (!canTranscribe() || progressSubscription) return;
  progressSubscription = listenTranscriptionProgress((event) => {
    useProjectStore.setState((state) => ({
      progress: { ...state.progress, [event.projectId]: event },
      projects: state.projects.map((project) =>
        project.id !== event.projectId
          ? project
          : {
              ...project,
              status: event.stage === "done" && event.progress === null ? "failed" : "running",
              stage:
                event.stage === "extracting"
                  ? "extract"
                  : event.stage === "transcribing"
                    ? "transcribe"
                    : project.stage,
              progress: event.progress ?? project.progress,
            },
      ),
    }));
  }).catch(() => {
    // Without the event bridge the run still works; only live progress is lost.
    progressSubscription = null;
  });
}

export const useProjectStore = create<ProjectState>()((set, get) => ({
  projects: [],
  cues: [],
  activeProjectId: "",
  progress: {},
  persistence: "loading",
  persistenceError: null,
  cuesLoading: false,
  saveError: null,
  trash: [],
  trashError: null,

  hydrate: async () => {
    ensureProgressSubscription();
    set({ persistence: "loading", persistenceError: null });
    try {
      const projects = await listProjects();
      set({ projects, persistence: "ready", persistenceError: null });
    } catch (error) {
      set({
        persistence: statusFromError(error),
        persistenceError: describeError(error),
      });
    }
  },

  refreshProjects: async () => {
    if (!canTranscribe()) return;
    try {
      const projects = await listProjects();
      set({ projects, persistence: "ready", persistenceError: null });
    } catch (error) {
      set({
        persistence: statusFromError(error),
        persistenceError: describeError(error),
      });
    }
  },

  loadProject: async (projectId) => {
    set({ activeProjectId: projectId, cuesLoading: true });
    try {
      const cues = await loadProjectCues(projectId);
      if (get().activeProjectId !== projectId) return;
      set({
        cues,
        cuesLoading: false,
        saveError: null,
        persistence: "ready",
        persistenceError: null,
      });
    } catch (error) {
      set({
        cuesLoading: false,
        persistence: statusFromError(error),
        persistenceError: describeError(error),
      });
    }
  },

  importProject: async (input) => {
    const now = new Date().toISOString();
    const project: Project = {
      id: makeId("project"),
      title: input.title,
      originalTitle: input.originalTitle || input.title,
      videoPath: input.videoPath,
      durationMs: 0,
      status: "idle",
      stage: "import",
      progress: 0,
      cueCount: 0,
      updatedAt: now,
      createdAt: now,
      thumbnailHue: Math.floor(Math.random() * 360),
      asrModels: [],
    };
    await createProjectRecord(project);
    set((state) => ({ projects: [project, ...state.projects] }));
    return project;
  },

  transcribe: async (projectId) => {
    if (!canTranscribe()) {
      throw new Error("浏览器预览不能运行识别；请在桌面应用中识别。");
    }
    set((state) => ({
      projects: state.projects.map((project) =>
        project.id === projectId
          ? { ...project, status: "running", stage: "extract", progress: 0 }
          : project,
      ),
    }));
    try {
      await transcribeProject(projectId);
      await get().refreshProjects();
      if (get().activeProjectId === projectId) {
        await get().loadProject(projectId);
      }
      set((state) => {
        const progress = { ...state.progress };
        delete progress[projectId];
        return { progress };
      });
    } catch (error) {
      await get().refreshProjects();
      set((state) => {
        const progress = { ...state.progress };
        delete progress[projectId];
        return { progress };
      });
      throw error;
    }
  },

  cancel: async (projectId) => {
    await cancelTranscription(projectId);
  },

  removeProject: async (projectId) => {
    await deleteProjectRecord(projectId);
    set((state) => ({
      projects: state.projects.filter((project) => project.id !== projectId),
      cues: state.activeProjectId === projectId ? [] : state.cues,
      activeProjectId: state.activeProjectId === projectId ? "" : state.activeProjectId,
    }));
    // The trash is read back rather than assembled from the list that was just
    // removed: what the database now holds is what the trash shows.
    await get().loadTrash();
  },

  loadTrash: async () => {
    try {
      const trash = await listDeletedProjects();
      set({ trash, trashError: null });
    } catch (error) {
      set({ trash: [], trashError: describeError(error) });
    }
  },

  restoreProject: async (projectId) => {
    await restoreProjectRecord(projectId);
    await Promise.all([get().refreshProjects(), get().loadTrash()]);
  },

  importSubtitleCues: async (projectId, imported) => {
    const cues = toSubtitleCues(imported, () => makeId("cue"));
    if (cues.length === 0) {
      throw new Error("没有可导入的字幕。");
    }
    const count = await importProjectCues(projectId, cues);
    // Read the rows back instead of trusting the list that was just built: what
    // the database stored is what the editor shows.
    await get().refreshProjects();
    if (get().activeProjectId === projectId) {
      await get().loadProject(projectId);
    }
    return count;
  },

  renameProject: async (projectId, title) => {
    const trimmed = title.trim();
    if (!trimmed) throw new Error("项目名称不能为空。");
    await renameProjectRecord(projectId, trimmed);
    set((state) => ({
      projects: state.projects.map((project) =>
        project.id === projectId
          ? { ...project, title: trimmed, updatedAt: new Date().toISOString() }
          : project,
      ),
    }));
  },

  updateCue: (cueId, patch) => {
    const { activeProjectId, cues } = get();
    if (!activeProjectId) return;
    const next = cues.map((cue) => (cue.id === cueId ? { ...cue, ...patch } : cue));
    set({ cues: next });
    scheduleCueSave(activeProjectId, next);
  },
}));
