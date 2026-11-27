import { create } from "zustand";
import type { BackgroundJob, CueEditEntry, CueStatus, Project, SubtitleCue } from "@/domain/types";
import { demoCues, demoFixturesEnabled, demoJobs, demoProjects } from "@/fixtures";
import { clamp } from "@/lib/format";

const HISTORY_LIMIT = 50;
const EDIT_LOG_LIMIT = 120;

interface ProjectState {
  projects: Project[];
  jobs: BackgroundJob[];
  cues: SubtitleCue[];
  activeProjectId: string;
  activeCueId: string;
  past: SubtitleCue[][];
  future: SubtitleCue[][];
  cueEditLog: CueEditEntry[];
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

  setActiveProject: (projectId) =>
    set((state) => {
      const project = state.projects.find((item) => item.id === projectId);
      const nextCueId = state.cues.find((cue) => cue.status === "needs_review")?.id ?? state.cues[0]?.id ?? "";
      return {
        activeProjectId: project ? project.id : state.activeProjectId,
        activeCueId: nextCueId,
      };
    }),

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
      updatedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      thumbnailHue: Math.floor(Math.random() * 360),
      asrModels: [],
      audioTracks: [],
    };
    // Do not switch the active project: cues belong to the demo fixture only,
    // so switching would display unrelated subtitles.
    set({ projects: [project, ...state.projects] });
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
