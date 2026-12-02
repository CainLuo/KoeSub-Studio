import type { SubtitleCue } from "@/domain/types";
import { formatSrtTime } from "@/lib/format";

export type SrtVariant = "japanese" | "chinese" | "bilingual";

export const srtFileNames: Record<SrtVariant, string> = {
  japanese: "japanese.srt",
  chinese: "chinese.srt",
  bilingual: "japanese_chinese.srt",
};

/** Default name for a variant, optionally prefixed for a batch export. */
export function subtitleFileName(variant: SrtVariant, prefix: string): string {
  const trimmed = prefix.trim();
  return trimmed ? `${trimmed}.${srtFileNames[variant]}` : srtFileNames[variant];
}

function cueText(cue: SubtitleCue, variant: SrtVariant): string {
  if (variant === "japanese") return cue.japanese.trim();
  if (variant === "chinese") return cue.chinese.trim();
  // A cue with only one side still exports that side, without a blank line.
  return [cue.japanese.trim(), cue.chinese.trim()].filter(Boolean).join("\n");
}

/**
 * Builds an SRT document. Cues with no text for the selected variant are
 * skipped so the numbering stays contiguous, which players like Jellyfin expect.
 */
export function buildSrt(
  cues: SubtitleCue[],
  variant: SrtVariant = "japanese",
  withBom = false,
): string {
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

/** Plain text transcript: one recognized Japanese line per cue, in order. */
export function buildPlainText(cues: SubtitleCue[]): string {
  return cues
    .map((cue) => cue.japanese.trim())
    .filter(Boolean)
    .join("\n")
    .concat("\n");
}

/** Turns the project title into a safe file name stem. */
export function fileStem(title: string): string {
  const cleaned = title
    .trim()
    .replace(/[\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || "koesub";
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
