import { parseTimecode } from "@/lib/format";

export type CueTimingResult =
  | { ok: true; startMs: number; endMs: number }
  | { ok: false; reason: string };

/**
 * Validates an edited start/end pair before it reaches the store.
 *
 * Both fields accept `MM:SS.mmm` or `HH:MM:SS,mmm` (the SRT spelling), because
 * that is what `formatSrtTime` and the cue editor show. A pair that cannot be
 * parsed or that ends before it starts is refused with the reason to display —
 * nothing is written.
 */
export function readCueTiming(startText: string, endText: string): CueTimingResult {
  const startMs = parseTimecode(startText);
  const endMs = parseTimecode(endText);
  if (startMs === null || endMs === null) {
    return {
      ok: false,
      reason: "时间格式应为 00:01:02.300 或 01:02.300。",
    };
  }
  if (endMs <= startMs) {
    return { ok: false, reason: "结束时间必须晚于开始时间。" };
  }
  return { ok: true, startMs, endMs };
}
