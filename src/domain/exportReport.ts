import type { SubtitleCue } from "@/domain/types";
import { applyLineEnding } from "@/domain/subtitleText";
import type { LineEnding } from "@/domain/types";

/** What the export report counts, all measured from the stored cues. */
export interface CueSummary {
  total: number;
  withJapanese: number;
  withChinese: number;
  bilingual: number;
  missingJapanese: number;
  missingChinese: number;
  /** `endMs <= startMs`; such a cue cannot be read by any player. */
  badTiming: number;
  /** A cue that starts before the previous one ended. */
  overlaps: number;
}

export function summarizeCues(cues: SubtitleCue[]): CueSummary {
  let withJapanese = 0;
  let withChinese = 0;
  let bilingual = 0;
  let badTiming = 0;
  let overlaps = 0;
  let previousEnd: number | null = null;

  for (const cue of cues) {
    const japanese = cue.japanese.trim().length > 0;
    const chinese = cue.chinese.trim().length > 0;
    if (japanese) withJapanese += 1;
    if (chinese) withChinese += 1;
    if (japanese && chinese) bilingual += 1;
    if (cue.endMs <= cue.startMs) badTiming += 1;
    if (previousEnd !== null && cue.startMs < previousEnd) overlaps += 1;
    previousEnd = cue.endMs;
  }

  return {
    total: cues.length,
    withJapanese,
    withChinese,
    bilingual,
    missingJapanese: cues.length - withJapanese,
    missingChinese: cues.length - withChinese,
    badTiming,
    overlaps,
  };
}

/**
 * A short, factual report saved next to the subtitles: how many cues there are,
 * how much of each language is filled in, and every quality problem the export
 * could not fix. It never claims a check that was not run.
 */
export function buildExportReport(input: {
  projectTitle: string;
  cues: SubtitleCue[];
  generatedAt?: string;
  lineEnding?: LineEnding;
}): string {
  const summary = summarizeCues(input.cues);
  const generatedAt = input.generatedAt ?? new Date().toISOString();
  const warnings: string[] = [];
  if (summary.missingJapanese > 0) warnings.push(`缺少日语原文：${summary.missingJapanese} 条`);
  if (summary.missingChinese > 0) warnings.push(`缺少中文翻译：${summary.missingChinese} 条`);
  if (summary.badTiming > 0) warnings.push(`时间轴无效（结束不晚于开始）：${summary.badTiming} 条`);
  if (summary.overlaps > 0) warnings.push(`与上一条时间重叠：${summary.overlaps} 条`);

  const lines = [
    "KoeSub Studio 导出报告",
    `项目：${input.projectTitle}`,
    `生成时间：${generatedAt}`,
    "",
    `字幕条数：${summary.total}`,
    `有日语原文：${summary.withJapanese}`,
    `有中文翻译：${summary.withChinese}`,
    `日中双语齐全：${summary.bilingual}`,
    "",
    warnings.length > 0 ? "警告：" : "警告：无",
    ...warnings.map((warning) => `- ${warning}`),
    "",
    "说明：以上数字来自项目里保存的字幕，未做任何推测或补齐。",
    "",
  ];
  return applyLineEnding(lines.join("\n"), input.lineEnding);
}

/** Report file name for a project (or a batch prefix). */
export function exportReportFileName(prefix: string): string {
  const trimmed = prefix.trim();
  return trimmed ? `${trimmed}.report.txt` : "report.txt";
}
