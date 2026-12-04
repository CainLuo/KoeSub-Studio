import type { LineEnding, SubtitleCue } from "@/domain/types";

/** Which text side a subtitle file carries. */
export type SubtitleVariant = "japanese" | "chinese" | "bilingual";

/**
 * The text one cue contributes to a subtitle file.
 *
 * Bilingual joins both sides with a real newline; a cue that only has one side
 * exports that side instead of an empty line.
 */
export function cueText(cue: SubtitleCue, variant: SubtitleVariant): string {
  if (variant === "japanese") return cue.japanese.trim();
  if (variant === "chinese") return cue.chinese.trim();
  return [cue.japanese.trim(), cue.chinese.trim()].filter(Boolean).join("\n");
}

/**
 * Rewrites every line ending in `text`. Input is normalized to LF first, so
 * applying `crlf` twice cannot produce `\r\r\n`.
 */
export function applyLineEnding(text: string, lineEnding: LineEnding = "lf"): string {
  const lf = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  return lineEnding === "crlf" ? lf.replace(/\n/g, "\r\n") : lf;
}
