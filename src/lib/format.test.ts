import { describe, expect, it } from "vitest";
import {
  clamp,
  formatBytes,
  formatClock,
  formatSrtTime,
  parseTimecode,
  truncateMiddle,
} from "@/lib/format";

describe("formatBytes", () => {
  it("prints bytes without a fractional part and scales the rest", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(-5)).toBe("0 B");
    expect(formatBytes(Number.NaN)).toBe("0 B");
    expect(formatBytes(1023)).toBe("1023 B");
    expect(formatBytes(1024)).toBe("1.00 KB");
    expect(formatBytes(1536)).toBe("1.50 KB");
    expect(formatBytes(950 * 1024 ** 2)).toBe("950 MB");
    expect(formatBytes(2.33 * 1024 ** 3)).toBe("2.33 GB");
  });
});

describe("truncateMiddle", () => {
  it("leaves short text alone and keeps both ends of long text", () => {
    expect(truncateMiddle("短片")).toBe("短片");
    expect(truncateMiddle("abcdefghijklmnop", 10)).toBe("abcde…mnop");
    expect(truncateMiddle("abcdefghijklmnop", 10)).toHaveLength(10);
  });
});

describe("timecodes", () => {
  it("prints SRT time with a comma and three millisecond digits", () => {
    expect(formatSrtTime(0)).toBe("00:00:00,000");
    expect(formatSrtTime(72_300)).toBe("00:01:12,300");
    expect(formatSrtTime(-1)).toBe("00:00:00,000");
    expect(formatClock(72_300)).toBe("01:12.3");
  });

  it("round-trips its own output and accepts the compact form", () => {
    for (const ms of [0, 999, 72_300, 3_600_000, 5_400_125]) {
      expect(parseTimecode(formatSrtTime(ms))).toBe(ms);
    }
    expect(parseTimecode("01:12.300")).toBe(72_300);
    expect(parseTimecode("  00:01:12,300  ")).toBe(72_300);
  });

  it("returns null for anything it cannot read, so the caller can revert", () => {
    for (const bad of ["", "   ", "abc", "12.300", "1:2:3:4", "-1:00", "01:-12.0"]) {
      expect(parseTimecode(bad)).toBeNull();
    }
  });
});

describe("clamp", () => {
  it("keeps a value inside the requested range", () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-1, 0, 10)).toBe(0);
    expect(clamp(11, 0, 10)).toBe(10);
  });
});
