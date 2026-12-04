import type { SubtitleCue } from "@/domain/types";

/**
 * Reading a subtitle file back into a project.
 *
 * Two shapes exist: SRT (blocks of index, timecode, text) and ASS/SSA (an
 * `[Events]` table whose `Format:` line names the columns). Both are parsed into
 * the same neutral cue: real timings and the raw text lines. Nothing is
 * guessed — a block whose timecode cannot be read is counted as skipped, not
 * repaired, and a one-line "bilingual" cue keeps its Chinese side empty instead
 * of copying the Japanese text over.
 */

export type SubtitleImportFormat = "srt" | "ass";

/** Which side of a cue the file carries. */
export type SubtitleImportLanguage = "japanese" | "chinese" | "bilingual";

/** One block before it is assigned to a language side. */
export interface ParsedCue {
  startMs: number;
  endMs: number;
  lines: string[];
}

export interface ImportedCue {
  startMs: number;
  endMs: number;
  japanese: string;
  chinese: string;
}

export type ParseOutcome =
  | { ok: true; cues: ParsedCue[]; skipped: number }
  | { ok: false; reason: string };

export type ImportOutcome =
  | {
      ok: true;
      format: SubtitleImportFormat;
      language: SubtitleImportLanguage;
      cues: ImportedCue[];
      skipped: number;
      /** Bilingual cues that had only one line; their Chinese side stays empty. */
      chineseMissing: number;
    }
  | { ok: false; reason: string };

/** `H:MM:SS` with either a comma or a dot before the fraction. */
const CLOCK = /^(\d{1,3}):([0-5]\d):([0-5]\d)[,.](\d{1,3})$/;

/**
 * SRT counts milliseconds, ASS counts centiseconds. A short fraction is padded
 * on the right, which is how both formats mean it (`,5` is 500 ms).
 */
function parseClock(value: string, unit: "ms" | "cs"): number | null {
  const match = CLOCK.exec(value.trim());
  if (!match) return null;
  const [, hours, minutes, seconds, fraction] = match;
  const scaled = unit === "cs" ? fraction.padEnd(2, "0") : fraction;
  const milliseconds = Number(scaled.padEnd(3, "0"));
  return (
    Number(hours) * 3_600_000 +
    Number(minutes) * 60_000 +
    Number(seconds) * 1_000 +
    milliseconds
  );
}

/** BOM and every line ending become plain LF before anything is parsed. */
function normalize(text: string): string {
  return text
    .replace(/^\uFEFF/, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n");
}

/**
 * A cue needs a real interval. A zero-length or inverted one cannot be
 * reviewed or exported, and repairing it would invent a timing, so both
 * formats skip it the same way.
 */
function cueRange(
  startMs: number | null,
  endMs: number | null,
): { startMs: number; endMs: number } | null {
  if (startMs === null || endMs === null || endMs <= startMs) return null;
  return { startMs, endMs };
}

function trimmedLines(lines: string[]): string[] {
  let start = 0;
  let end = lines.length;
  while (start < end && !lines[start].trim()) start += 1;
  while (end > start && !lines[end - 1].trim()) end -= 1;
  return lines.slice(start, end);
}

export function detectSubtitleFormat(fileName: string): SubtitleImportFormat | null {
  const extension = fileName.trim().toLowerCase().split(".").pop() ?? "";
  if (extension === "srt") return "srt";
  if (extension === "ass" || extension === "ssa") return "ass";
  return null;
}

/**
 * SRT blocks are separated by a blank line; the index line is optional, and a
 * timing line may carry trailing settings after the end time.
 */
export function parseSrt(text: string): ParseOutcome {
  const cues: ParsedCue[] = [];
  let skipped = 0;

  for (const block of normalize(text).split(/\n{2,}/)) {
    // A file that ends with a blank line must not count as a broken block.
    if (!block.trim()) continue;
    const lines = block.split("\n").map((line) => line.replace(/\s+$/, ""));
    const first = lines[0]?.trim() ?? "";
    const body = /^\d+$/.test(first) ? lines.slice(1) : lines;
    const timingIndex = body.findIndex((line) => line.includes("-->"));
    if (timingIndex === -1) {
      skipped += 1;
      continue;
    }

    const [left = "", right = ""] = body[timingIndex].split("-->");
    // A cue may carry settings after the end time (`... X1:...`), so only the
    // first token is the clock.
    const range = cueRange(
      parseClock(left, "ms"),
      parseClock(right.trim().split(/\s+/)[0] ?? "", "ms"),
    );
    // `trimmedLines` drops blank edges, so an empty text is an empty list.
    const textLines = trimmedLines(body.slice(timingIndex + 1));
    if (!range || textLines.length === 0) {
      skipped += 1;
      continue;
    }
    cues.push({ ...range, lines: textLines });
  }

  return { ok: true, cues, skipped };
}

function assTextToLines(text: string): string[] {
  return text
    // `{...}` is an override block, not content.
    .replace(/\{[^}]*\}/g, "")
    .replace(/\\[Nn]/g, "\n")
    .split("\n")
    .map((line) => line.replace(/\\h/g, " ").trim())
    .filter(Boolean);
}

/**
 * ASS is read through its own `Format:` line instead of fixed column numbers,
 * because scripts reorder or drop columns. The Text column must be last: that is
 * the only order where the text can contain commas unambiguously.
 */
export function parseAss(text: string): ParseOutcome {
  const cues: ParsedCue[] = [];
  let skipped = 0;
  let section = "";
  let fields: string[] | null = null;
  let startIndex = -1;
  let endIndex = -1;
  let textIndex = -1;

  for (const raw of normalize(text).split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("[") && line.endsWith("]")) {
      section = line.slice(1, -1).trim().toLowerCase();
      continue;
    }
    if (section !== "events") continue;

    const colon = line.indexOf(":");
    if (colon === -1) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();

    if (key === "format") {
      fields = value.split(",").map((field) => field.trim().toLowerCase());
      startIndex = fields.indexOf("start");
      endIndex = fields.indexOf("end");
      textIndex = fields.indexOf("text");
      if (startIndex === -1 || endIndex === -1 || textIndex === -1) {
        return {
          ok: false,
          reason: "这个 ASS 的 Format 行缺少 Start、End 或 Text 列，无法导入。",
        };
      }
      if (textIndex !== fields.length - 1) {
        return {
          ok: false,
          reason: "这个 ASS 把 Text 放在中间列，暂不支持导入；请用 Aegisub 另存后重试。",
        };
      }
      continue;
    }

    if (key !== "dialogue") continue;
    if (!fields) {
      return {
        ok: false,
        reason: "这个 ASS 的 [Events] 里没有 Format 行，无法确定各列含义。",
      };
    }

    const parts = value.split(",");
    if (parts.length < fields.length) {
      skipped += 1;
      continue;
    }
    // Text is the last column, so every remaining comma belongs to it.
    const textField = parts.slice(fields.length - 1).join(",");
    const range = cueRange(
      parseClock(parts[startIndex], "cs"),
      parseClock(parts[endIndex], "cs"),
    );
    const lines = assTextToLines(textField);
    if (!range || lines.length === 0) {
      skipped += 1;
      continue;
    }
    cues.push({ ...range, lines });
  }

  if (!fields) {
    return {
      ok: false,
      reason: "这个文件里没有 ASS 的 [Events] + Format 行，可能不是 ASS 字幕。",
    };
  }
  return { ok: true, cues, skipped };
}

/** Splits a parsed block into the two text sides the app stores. */
function assign(
  cue: ParsedCue,
  language: SubtitleImportLanguage,
): { japanese: string; chinese: string; chineseMissing: number } {
  if (language === "japanese") {
    return { japanese: cue.lines.join("\n").trim(), chinese: "", chineseMissing: 0 };
  }
  if (language === "chinese") {
    return { japanese: "", chinese: cue.lines.join("\n").trim(), chineseMissing: 0 };
  }
  const [first = "", ...rest] = cue.lines;
  const chinese = rest.join("\n").trim();
  return {
    japanese: first.trim(),
    chinese,
    // One line means the file had no translation for this cue. Copying the
    // Japanese over would invent a translation.
    chineseMissing: chinese ? 0 : 1,
  };
}

/**
 * The one entry point the UI uses: format from the file name, timings and text
 * from the file, language from the user's explicit choice.
 */
export function importSubtitleFile(
  fileName: string,
  text: string,
  language: SubtitleImportLanguage,
): ImportOutcome {
  const format = detectSubtitleFormat(fileName);
  if (!format) {
    return { ok: false, reason: "只支持 .srt 和 .ass 字幕文件。" };
  }
  const parsed = format === "srt" ? parseSrt(text) : parseAss(text);
  if (!parsed.ok) return parsed;
  if (parsed.cues.length === 0) {
    return {
      ok: false,
      reason:
        format === "srt"
          ? "这份 SRT 里没有可读取的字幕（时间码或文本为空）。"
          : "这份 ASS 的 [Events] 里没有可读取的 Dialogue 行。",
    };
  }

  let chineseMissing = 0;
  const cues = parsed.cues.map((cue) => {
    const sides = assign(cue, language);
    chineseMissing += sides.chineseMissing;
    return {
      startMs: cue.startMs,
      endMs: cue.endMs,
      japanese: sides.japanese,
      chinese: sides.chinese,
    };
  });

  return { ok: true, format, language, cues, skipped: parsed.skipped, chineseMissing };
}

/**
 * Turns parsed cues into rows the database can store. A subtitle file carries
 * text and timing only, so every imported cue starts as `needs_review`; claiming
 * it was already confirmed would be a fact the file never contained.
 */
export function toSubtitleCues(
  imported: ImportedCue[],
  makeId: (order: number) => string,
): SubtitleCue[] {
  return imported.map((cue, index) => ({
    id: makeId(index + 1),
    order: index + 1,
    startMs: cue.startMs,
    endMs: cue.endMs,
    japanese: cue.japanese,
    chinese: cue.chinese,
    status: "needs_review",
  }));
}
