import type { SubtitleCue } from "@/domain/types";
import { formatSrtTime } from "@/lib/format";

export type SrtVariant = "japanese" | "chinese" | "bilingual";

export const srtVariantLabels: Record<SrtVariant, string> = {
  japanese: "日语原文",
  chinese: "中文翻译",
  bilingual: "日中双语",
};

export const srtFileNames: Record<SrtVariant, string> = {
  japanese: "japanese.srt",
  chinese: "chinese.srt",
  bilingual: "japanese_chinese.srt",
};

/**
 * Default name for a variant, optionally prefixed for a batch export:
 * `ep01` becomes `ep01.japanese.srt`. An empty prefix keeps the plain name.
 */
export function subtitleFileName(variant: SrtVariant, prefix: string): string {
  const trimmed = prefix.trim();
  return trimmed ? `${trimmed}.${srtFileNames[variant]}` : srtFileNames[variant];
}

function cueText(cue: SubtitleCue, variant: SrtVariant): string {
  if (variant === "japanese") return cue.japanese.trim();
  if (variant === "chinese") return cue.chinese.trim();
  return [cue.japanese.trim(), cue.chinese.trim()].filter(Boolean).join("\n");
}

/**
 * Builds an SRT document. Cues with no text for the selected variant are
 * skipped so the numbering stays contiguous, which players like Jellyfin
 * expect.
 */
export function buildSrt(cues: SubtitleCue[], variant: SrtVariant, withBom = false): string {
  const blocks: string[] = [];
  let index = 1;
  for (const cue of cues) {
    const text = cueText(cue, variant);
    if (!text) continue;
    blocks.push(
      `${index}\n${formatSrtTime(cue.startMs)} --> ${formatSrtTime(cue.endMs)}\n${text}`,
    );
    index += 1;
  }
  const body = blocks.join("\n\n");
  return withBom ? `\uFEFF${body}\n` : `${body}\n`;
}

export function downloadTextFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
