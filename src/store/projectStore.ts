import { create } from "zustand";
import type { BackgroundJob, CueEditEntry, CueStatus, Project, SubtitleCue } from "@/domain/types";
import { demoCues, demoFixturesEnabled, demoJobs, demoProjects } from "@/fixtures";
import { clamp } from "@/lib/format";
import {
  createProjectRecord,
  loadProjectCues,
  listProjects,
  PersistenceUnavailableError,
  saveProjectCues,
} from "@/services/projectService";

const HISTORY_LIMIT = 50;
const EDIT_LOG_LIMIT = 120;
/** Coalesces keystroke-level edits into one whole-list write. */
const SAVE_DELAY_MS = 300;

export type PersistenceStatus = "loading" | "ready" | "unavailable" | "error";

interface ProjectState {
  projects: Project[];
  jobs: BackgroundJob[];
  cues: SubtitleCue[];
  activeProjectId: string;
  activeCueId: string;
  past: SubtitleCue[][];
  future: SubtitleCue[][];
  cueEditLog: CueEditEntry[];
  /** Whether projects and cues are actually backed by SQLite in this runtime. */
  persistence: PersistenceStatus;
  persistenceError: string | null;
  cuesLoading: boolean;
  hydrate: () => Promise<void>;
  setActiveProject: (projectId: string) => void;
  setActiveCue: (cueId: string) => void;
  updateCue: (cueId: string, patch: Partial<SubtitleCue>) => void;
  setCueStatus: (cueId: string, status: CueStatus) => void;
  confirmPendingCues: () => void;
  splitCue: (cueId: string, atMs: number) => void;
  mergeWithNext: (cueId: string) => void;
  insertCueAfter: (cueId: string) => string | null;
  deleteCue: (cueId: string) => void;
  undo: () => void;
  redo: () => void;
  addProject: (input: { title: string; originalTitle: string; videoPath: string }) => string;
  pauseJob: (jobId: string) => void;
  resumeJob: (jobId: string) => void;
  cancelJob: (jobId: string) => void;
}

function withHistory(
  state: Pick<ProjectState, "cues" | "past" | "future">,
  nextCues: SubtitleCue[],
): Pick<ProjectState, "cues" | "past" | "future"> {
  return {
    cues: nextCues,
    past: [...state.past, state.cues].slice(-HISTORY_LIMIT),
    future: [],
  };
}

function reorder(cues: SubtitleCue[]): SubtitleCue[] {
  return cues.map((cue, index) => ({ ...cue, order: index + 1 }));
}

/** Split Japanese text at the nearest natural boundary to the requested ratio. */
function splitJapanese(text: string, ratio: number): [string, string] {
  const boundaries = ["。", "！", "？", "、", "，", " "];
  let bestIndex = Math.round(text.length * ratio);
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let index = 2; index < text.length - 2; index += 1) {
    if (!boundaries.includes(text[index] ?? "")) continue;
    const distance = Math.abs(index / text.length - ratio);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestIndex = index + 1;
    }
  }
  return [text.slice(0, bestIndex).trim(), text.slice(bestIndex).trim()];
}

function splitChinese(text: string, ratio: number): [string, string] {
  const boundaries = ["。", "！", "？", "，", " "];
  let bestIndex = Math.round(text.length * ratio);
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let index = 1; index < text.length - 1; index += 1) {
    if (!boundaries.includes(text[index] ?? "")) continue;
    const distance = Math.abs(index / text.length - ratio);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestIndex = index + 1;
    }
  }
  return [text.slice(0, bestIndex).trim(), text.slice(bestIndex).trim()];
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function makeEditEntry(
  cueId: string,
  field: CueEditEntry["field"],
  previous: string,
  next: string,
): CueEditEntry {
  return {
    id: makeId("edit"),
    cueId,
    at: new Date().toISOString(),
    field,
    previous,
    next,
  };
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

function statusFromError(error: unknown): PersistenceStatus {
  return error instanceof PersistenceUnavailableError ? "unavailable" : "error";
}

// --- Persistence plumbing -------------------------------------------------
// Cue mutations stay synchronous for the editor; a debounced whole-list write
// follows. The snapshot is taken at schedule time so switching projects cannot
// write one project's cues into another.

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let pendingSave: { projectId: string; cues: SubtitleCue[] } | null = null;
let saveSequence = 0;
let loadSequence = 0;
/** Set while hydration replaces cues, which is a read, not an edit. */
let suppressPersist = false;

function schedulePersist(projectId: string, cues: SubtitleCue[]): void {
  if (demoFixturesEnabled || suppressPersist || !projectId) return;
  if (useProjectStore.getState().persistence !== "ready") return;
  pendingSave = { projectId, cues };
  if (saveTimer !== null) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    void flushPendingSave();
  }, SAVE_DELAY_MS);
}

async function flushPendingSave(): Promise<void> {
  if (saveTimer !== null) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  const snapshot = pendingSave;
  pendingSave = null;
  if (!snapshot) return;

  const sequence = ++saveSequence;
  try {
    await saveProjectCues(snapshot.projectId, snapshot.cues);
    // A newer save owns the counts; do not report stale totals.
    if (sequence !== saveSequence) return;
    const reviewCount = snapshot.cues.filter((cue) => cue.status === "needs_review").length;
    useProjectStore.setState((state) => ({
      persistence: "ready",
      persistenceError: null,
      projects: state.projects.map((project) =>
        project.id === snapshot.projectId
          ? {
              ...project,
              cueCount: snapshot.cues.length,
              reviewCount,
              updatedAt: new Date().toISOString(),
            }
          : project,
      ),
    }));
  } catch (error) {
    useProjectStore.setState({
      persistence: statusFromError(error),
      persistenceError: describeError(error),
    });
  }
}

async function loadCuesIntoState(projectId: string): Promise<boolean> {
  const sequence = ++loadSequence;
  useProjectStore.setState({ cuesLoading: true });
  try {
    const cues = await loadProjectCues(projectId);
    if (sequence !== loadSequence) return false;
    suppressPersist = true;
    try {
      useProjectStore.setState({
        cues,
        activeCueId: cues.find((cue) => cue.status === "needs_review")?.id ?? cues[0]?.id ?? "",
        past: [],
        future: [],
        cueEditLog: [],
        cuesLoading: false,
      });
    } finally {
      suppressPersist = false;
    }
    return true;
  } catch (error) {
    if (sequence !== loadSequence) return false;
    useProjectStore.setState({
      cuesLoading: false,
      persistence: statusFromError(error),
      persistenceError: describeError(error),
    });
    return false;
  }
}

export const useProjectStore = create<ProjectState>()((set, get) => ({
  // Real state starts empty; demo rows exist only under VITE_DEMO_FIXTURES.
  projects: demoFixturesEnabled ? demoProjects : [],
  jobs: demoFixturesEnabled ? demoJobs : [],
  cues: demoFixturesEnabled ? demoCues : [],
  activeProjectId: demoFixturesEnabled ? "p-002" : "",
  activeCueId: demoFixturesEnabled ? "c-004" : "",
  past: [],
  future: [],
  cueEditLog: [],
  persistence: demoFixturesEnabled ? "ready" : "loading",
  persistenceError: null,
  cuesLoading: false,

  hydrate: async () => {
    // Fixtures are a deliberate design-review mode and never touch the database.
    if (demoFixturesEnabled) {
      set({ persistence: "ready" });
      return;
    }
    set({ persistence: "loading", persistenceError: null });
    try {
      const projects = await listProjects();
      const activeProjectId = projects[0]?.id ?? "";
      set({ projects, activeProjectId, activeCueId: "" });
      if (activeProjectId && !(await loadCuesIntoState(activeProjectId))) return;
      set({ persistence: "ready", persistenceError: null });
    } catch (error) {
      set({
        persistence: statusFromError(error),
        persistenceError: describeError(error),
      });
    }
  },

  setActiveProject: (projectId) => {
    const state = get();
    const project = state.projects.find((item) => item.id === projectId);
    if (!project || project.id === state.activeProjectId) return;

    if (demoFixturesEnabled) {
      const cues = project.id === "p-002" ? demoCues : [];
      set({
        activeProjectId: project.id,
        cues,
        activeCueId: cues.find((cue) => cue.status === "needs_review")?.id ?? cues[0]?.id ?? "",
      });
      return;
    }

    // Save the project being left before its cues leave memory.
    void flushPendingSave();
    set({
      activeProjectId: project.id,
      cues: [],
      activeCueId: "",
      past: [],
      future: [],
      cueEditLog: [],
    });
    void loadCuesIntoState(project.id).then((loaded) => {
      if (loaded) set({ persistence: "ready", persistenceError: null });
    });
  },

  setActiveCue: (cueId) => set({ activeCueId: cueId }),

  updateCue: (cueId, patch) =>
    set((state) => {
      const existing = state.cues.find((cue) => cue.id === cueId);
      if (!existing) return state;
      const nextCues = state.cues.map((cue) =>
        cue.id === cueId ? { ...cue, ...patch } : cue,
      );
      const entries: CueEditEntry[] = [];
      if (patch.japanese !== undefined && patch.japanese !== existing.japanese) {
        entries.push(makeEditEntry(cueId, "japanese", existing.japanese, patch.japanese));
      }
      if (patch.chinese !== undefined && patch.chinese !== existing.chinese) {
        entries.push(makeEditEntry(cueId, "chinese", existing.chinese, patch.chinese));
      }
      return {
        ...withHistory(state, nextCues),
        cueEditLog: [...state.cueEditLog, ...entries].slice(-EDIT_LOG_LIMIT),
      };
    }),

  setCueStatus: (cueId, status) =>
    set((state) => {
      const existing = state.cues.find((cue) => cue.id === cueId);
      if (!existing || existing.status === status) return state;
      const nextCues = state.cues.map((cue) =>
        cue.id === cueId ? { ...cue, status } : cue,
      );
      return {
        ...withHistory(state, nextCues),
        cueEditLog: [
          ...state.cueEditLog,
          makeEditEntry(cueId, "status", existing.status, status),
        ].slice(-EDIT_LOG_LIMIT),
      };
    }),

  confirmPendingCues: () =>
    set((state) => {
      const nextCues = state.cues.map((cue) =>
        cue.status === "needs_review" ? { ...cue, status: "confirmed" as const } : cue,
      );
      return withHistory(state, nextCues);
    }),

  splitCue: (cueId, atMs) => {
    const state = get();
    const cue = state.cues.find((item) => item.id === cueId);
    if (!cue) return;
    const safeAt = clamp(atMs, cue.startMs + 200, cue.endMs - 200);
    if (safeAt <= cue.startMs || safeAt >= cue.endMs) return;
    const ratio = (safeAt - cue.startMs) / (cue.endMs - cue.startMs);
    const [japaneseHead, japaneseTail] = splitJapanese(cue.japanese, ratio);
    const [chineseHead, chineseTail] = splitChinese(cue.chinese, ratio);
    const first: SubtitleCue = {
      ...cue,
      endMs: safeAt,
      japanese: japaneseHead,
      chinese: chineseHead,
      status: "needs_review",
    };
    const second: SubtitleCue = {
      ...cue,
      id: makeId("cue"),
      startMs: safeAt,
      japanese: japaneseTail,
      chinese: chineseTail,
      status: "needs_review",
      asrCandidates: cue.asrCandidates.map((candidate) => ({
        ...candidate,
        text: splitJapanese(candidate.text, ratio)[1],
      })),
    };
    const index = state.cues.findIndex((item) => item.id === cueId);
    const nextCues = [...state.cues];
    nextCues.splice(index, 1, first, second);
    set({ ...withHistory(state, reorder(nextCues)), activeCueId: second.id });
  },

  mergeWithNext: (cueId) => {
    const state = get();
    const index = state.cues.findIndex((cue) => cue.id === cueId);
    const current = state.cues[index];
    const next = state.cues[index + 1];
    if (!current || !next) return;
    const merged: SubtitleCue = {
      ...current,
      endMs: next.endMs,
      japanese: `${current.japanese}${next.japanese}`,
      chinese: `${current.chinese}${next.chinese}`,
      status: "needs_review",
      issues: Array.from(new Set([...current.issues, ...next.issues])),
      asrCandidates: current.asrCandidates.map((candidate, candidateIndex) => ({
        ...candidate,
        text: `${candidate.text}${next.asrCandidates[candidateIndex]?.text ?? ""}`,
      })),
    };
    const nextCues = [...state.cues];
    nextCues.splice(index, 2, merged);
    set({ ...withHistory(state, reorder(nextCues)), activeCueId: merged.id });
  },

  insertCueAfter: (cueId) => {
    const state = get();
    const index = state.cues.findIndex((cue) => cue.id === cueId);
    const current = state.cues[index];
    if (!current) return null;
    const startMs = current.endMs + 100;
    const cue: SubtitleCue = {
      id: makeId("cue"),
      order: current.order + 1,
      startMs,
      endMs: startMs + 1_500,
      japanese: "",
      chinese: "",
      status: "needs_review",
      issues: [],
      asrCandidates: [],
    };
    const nextCues = [...state.cues];
    nextCues.splice(index + 1, 0, cue);
    set({ ...withHistory(state, reorder(nextCues)), activeCueId: cue.id });
    return cue.id;
  },

  deleteCue: (cueId) => {
    const state = get();
    const nextCues = state.cues.filter((cue) => cue.id !== cueId);
    if (nextCues.length === state.cues.length) return;
    const nextActive = nextCues[0]?.id ?? "";
    set({ ...withHistory(state, reorder(nextCues)), activeCueId: nextActive });
  },

  undo: () =>
    set((state) => {
      const previous = state.past[state.past.length - 1];
      if (!previous) return state;
      return {
        cues: previous,
        past: state.past.slice(0, -1),
        future: [state.cues, ...state.future].slice(0, HISTORY_LIMIT),
      };
    }),

  redo: () =>
    set((state) => {
      const next = state.future[0];
      if (!next) return state;
      return {
        cues: next,
        past: [...state.past, state.cues].slice(-HISTORY_LIMIT),
        future: state.future.slice(1),
      };
    }),

  addProject: (input) => {
    const state = get();
    const id = makeId("project");
    const now = new Date().toISOString();
    const project: Project = {
      id,
      title: input.title,
      originalTitle: input.originalTitle,
      videoPath: input.videoPath,
      durationMs: 0,
      status: "in_progress",
      stage: "import",
      progress: 0,
      cueCount: 0,
      reviewCount: 0,
      updatedAt: now,
      createdAt: now,
      thumbnailHue: Math.floor(Math.random() * 360),
      asrModels: [],
      audioTracks: [],
    };
    // Do not switch the active project here: the modal closes and the list
    // shows the new row, while the current subtitles stay in view.
    set({ projects: [project, ...state.projects] });

    if (!demoFixturesEnabled) {
      void createProjectRecord(project).catch((error) => {
        set({
          persistence: statusFromError(error),
          persistenceError: describeError(error),
        });
      });
    }
    return id;
  },

  pauseJob: (jobId) =>
    set((state) => ({
      jobs: state.jobs.map((job) =>
        job.id === jobId && job.status === "running" ? { ...job, status: "paused" } : job,
      ),
    })),

  resumeJob: (jobId) =>
    set((state) => ({
      jobs: state.jobs.map((job) =>
        job.id === jobId && job.status === "paused" ? { ...job, status: "running" } : job,
      ),
    })),

  cancelJob: (jobId) =>
    set((state) => ({
      jobs: state.jobs.map((job) =>
        job.id === jobId && (job.status === "running" || job.status === "paused" || job.status === "queued")
          ? { ...job, status: "failed", detail: "已由用户取消", etaLabel: "已取消" }
          : job,
      ),
    })),
}));

// Every cue change — text edit, split, merge, undo — funnels into one write.
useProjectStore.subscribe((state, previous) => {
  if (state.cues === previous.cues) return;
  schedulePersist(state.activeProjectId, state.cues);
});

/** Review progress for the active sample project. */
export function selectReviewSummary(cues: SubtitleCue[]) {
  const pending = cues.filter((cue) => cue.status === "needs_review").length;
  const unintelligible = cues.filter((cue) => cue.status === "unintelligible").length;
  const confirmed = cues.filter((cue) => cue.status === "confirmed").length;
  const total = cues.length;
  return {
    total,
    pending,
    unintelligible,
    confirmed,
    resolvedRatio: total === 0 ? 0 : confirmed / total,
  };
}
