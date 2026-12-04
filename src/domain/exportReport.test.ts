import { describe, expect, it } from "vitest";
import type { SubtitleCue } from "@/domain/types";
import { buildExportReport, exportReportFileName, summarizeCues } from "@/domain/exportReport";

function cue(overrides: Partial<SubtitleCue> & { id: string }): SubtitleCue {
  return {
    order: 1,
    startMs: 0,
    endMs: 1_000,
    japanese: "こんにちは。",
    chinese: "你好。",
    status: "needs_review",
    ...overrides,
  };
}

describe("summarizeCues", () => {
  it("counts both languages, missing sides and timing problems", () => {
    const summary = summarizeCues([
      cue({ id: "a" }),
      cue({ id: "b", order: 2, startMs: 1_000, endMs: 2_000, chinese: "  " }),
      cue({ id: "c", order: 3, startMs: 1_500, endMs: 1_500, japanese: "", chinese: "" }),
    ]);

    expect(summary).toEqual({
      total: 3,
      withJapanese: 2,
      withChinese: 1,
      bilingual: 1,
      missingJapanese: 1,
      missingChinese: 2,
      badTiming: 1,
      // `c` starts at 1,500 while `b` ends at 2,000.
      overlaps: 1,
    });
  });

  it("reports a clean list without warnings", () => {
    expect(summarizeCues([cue({ id: "a" }), cue({ id: "b", order: 2, startMs: 1_000, endMs: 2_000 })])).toEqual({
      total: 2,
      withJapanese: 2,
      withChinese: 2,
      bilingual: 2,
      missingJapanese: 0,
      missingChinese: 0,
      badTiming: 0,
      overlaps: 0,
    });
  });
});

describe("buildExportReport", () => {
  it("writes the measured counts and every warning it found", () => {
    const report = buildExportReport({
      projectTitle: "夜明けのオフィス 第4話",
      cues: [
        cue({ id: "a", chinese: "" }),
        cue({ id: "b", order: 2, startMs: 900, endMs: 800 }),
      ],
      generatedAt: "2026-12-04T00:00:00.000Z",
    });

    expect(report).toContain("项目：夜明けのオフィス 第4話");
    expect(report).toContain("生成时间：2026-12-04T00:00:00.000Z");
    expect(report).toContain("字幕条数：2");
    expect(report).toContain("有中文翻译：1");
    expect(report).toContain("缺少中文翻译：1 条");
    expect(report).toContain("时间轴无效（结束不晚于开始）：1 条");
    expect(report).toContain("未做任何推测或补齐");
  });

  it("says there is no warning when the list is clean", () => {
    const report = buildExportReport({
      projectTitle: "第4话",
      cues: [cue({ id: "a" })],
      generatedAt: "2026-12-04T00:00:00.000Z",
    });
    expect(report).toContain("警告：无");
  });

  it("uses CRLF when asked", () => {
    const report = buildExportReport({
      projectTitle: "第4话",
      cues: [cue({ id: "a" })],
      lineEnding: "crlf",
    });
    expect(report).toContain("\r\n");
    expect(report).not.toMatch(/[^\r]\n/);
  });
});

describe("exportReportFileName", () => {
  it("names the report next to the subtitles", () => {
    expect(exportReportFileName("")).toBe("report.txt");
    expect(exportReportFileName("EP01")).toBe("EP01.report.txt");
  });
});
