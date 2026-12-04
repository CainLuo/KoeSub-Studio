import { describe, expect, it } from "vitest";
import { readCueTiming } from "@/domain/timeline";

describe("readCueTiming", () => {
  it("reads SRT and compact clocks into milliseconds", () => {
    expect(readCueTiming("00:00:01,500", "00:00:03.200")).toEqual({
      ok: true,
      startMs: 1_500,
      endMs: 3_200,
    });
    expect(readCueTiming("01:02.300", "01:04.000")).toEqual({
      ok: true,
      startMs: 62_300,
      endMs: 64_000,
    });
  });

  it("refuses text that is not a time", () => {
    const result = readCueTiming("abc", "00:00:02,000");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain("时间格式");
  });

  it("refuses an end that is not after the start", () => {
    const result = readCueTiming("00:00:02,000", "00:00:02,000");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain("结束时间");
  });
});
