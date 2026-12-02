import type { PipelineStage, ProjectStatus } from "@/domain/types";

export type Tone = "good" | "warn" | "bad" | "info" | "accent" | "neutral";

export const projectStatusMeta: Record<ProjectStatus, { label: string; tone: Tone }> = {
  idle: { label: "待识别", tone: "neutral" },
  running: { label: "识别中", tone: "info" },
  ready: { label: "已完成", tone: "good" },
  failed: { label: "识别失败", tone: "bad" },
};

export const pipelineStageLabels: Record<PipelineStage, string> = {
  import: "等待识别",
  extract: "提取音轨",
  transcribe: "日语识别",
  done: "完成",
};
