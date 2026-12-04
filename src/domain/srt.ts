import type { ExportFormat, LineEnding, SubtitleCue } from "@/domain/types";
import type { SubtitleVariant } from "@/domain/subtitleText";
import { applyLineEnding, cueText } from "@/domain/subtitleText";

export { applyLineEnding };
import { assFileNames } from "@/domain/ass";
import { formatSrtTime } from "@/lib/format";

/** Kept as its own name because the existing UI and tests refer to it. */
export type SrtVariant = SubtitleVariant;

export const srtFileNames: Record<SrtVariant, string> = {
  japanese: "japanese.srt",
  chinese: "chinese.srt",
  bilingual: "japanese_chinese.srt",
};

/** The plain-text transcript has no language split, so one name is enough. */
export const plainTextFileName = "transcript.txt";

/**
 * Default name for a variant, optionally prefixed for a batch export.
 *
 * `format` picks the extension and the language-split name; `txt` ignores the
 * variant because a transcript is Japanese-only by definition.
 */
export function subtitleFileName(
  variant: SrtVariant,
  prefix: string,
  format: ExportFormat = "srt",
): string {
  const trimmed = prefix.trim();
  const base =
    format === "ass"
      ? assFileNames[variant]
      : format === "txt"
        ? plainTextFileName
        : srtFileNames[variant];
  return trimmed ? `${trimmed}.${base}` : base;
}

/**
 * Builds an SRT document. Cues with no text for the selected variant are
 * skipped so the numbering stays contiguous, which players like Jellyfin expect.
 */
export function buildSrt(
  cues: SubtitleCue[],
  variant: SrtVariant = "japanese",
  withBom = false,
  lineEnding: LineEnding = "lf",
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
  const body = `${blocks.join("\n\n")}\n`;
  return applyLineEnding(withBom ? `\uFEFF${body}` : body, lineEnding);
}

/** Plain text transcript: one recognized Japanese line per cue, in order. */
export function buildPlainText(cues: SubtitleCue[], lineEnding: LineEnding = "lf"): string {
  const body = cues
    .map((cue) => cue.japanese.trim())
    .filter(Boolean)
    .join("\n")
    .concat("\n");
  return applyLineEnding(body, lineEnding);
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
