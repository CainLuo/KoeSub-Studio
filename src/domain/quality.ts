import type { SubtitleCue } from "@/domain/types";

export type QualityIssueType =
  | "timing_reversed"
  | "timing_short"
  | "timing_long"
  | "timing_overlap"
  | "empty_japanese"
  | "empty_chinese"
  | "long_japanese";

export type QualitySeverity = "error" | "warn";

export interface QualityIssue {
  cueId: string;
  order: number;
  type: QualityIssueType;
  severity: QualitySeverity;
  message: string;
}

export interface QualityReport {
  issues: QualityIssue[];
  byCue: Map<string, QualityIssue[]>;
  errorCount: number;
  warningCount: number;
  checkedCueCount: number;
}

const MIN_DURATION_MS = 700;
const LONG_DURATION_MS = 6_000;
const LONG_TEXT_LENGTH = 42;

/**
 * Subtitle QC rules from the product spec. These run on the confirmed text, so
 * they are applicable both before export and while editing.
 */
export function analyzeSubtitleQuality(cues: SubtitleCue[]): QualityReport {
  const issues: QualityIssue[] = [];
  const byCue = new Map<string, QualityIssue[]>();

  const add = (cue: SubtitleCue, type: QualityIssueType, severity: QualitySeverity, message: string) => {
    const issue: QualityIssue = { cueId: cue.id, order: cue.order, type, severity, message };
    issues.push(issue);
    byCue.set(cue.id, [...(byCue.get(cue.id) ?? []), issue]);
  };

  cues.forEach((cue, index) => {
    const duration = cue.endMs - cue.startMs;
    if (cue.endMs <= cue.startMs) {
      add(cue, "timing_reversed", "error", "结束时间早于开始时间");
    } else if (duration < MIN_DURATION_MS) {
      add(cue, "timing_short", "warn", `字幕时长 ${(duration / 1000).toFixed(1)}s 少于 0.7s`);
    } else if (duration > LONG_DURATION_MS) {
      add(cue, "timing_long", "warn", `字幕时长 ${(duration / 1000).toFixed(1)}s 超过 6s，建议断句`);
    }

    if (!cue.japanese.trim()) {
      add(cue, "empty_japanese", "error", "日语原文为空");
    }
    if (!cue.chinese.trim()) {
      add(cue, "empty_chinese", "warn", "中文翻译为空，导出双语字幕时会留下空行");
    }
    if (cue.japanese.length > LONG_TEXT_LENGTH) {
      add(cue, "long_japanese", "warn", `日语原文 ${cue.japanese.length} 字，超过单行阅读建议`);
    }

    const next = cues[index + 1];
    if (next && cue.endMs > next.startMs) {
      add(cue, "timing_overlap", "error", `与下一条字幕重叠 ${cue.endMs - next.startMs} ms`);
    }
  });

  return {
    issues,
    byCue,
    errorCount: issues.filter((issue) => issue.severity === "error").length,
    warningCount: issues.filter((issue) => issue.severity === "warn").length,
    checkedCueCount: cues.length,
  };
}
