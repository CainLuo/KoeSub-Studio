import { describe, expect, it } from "vitest";
import type { SubtitleCue } from "@/domain/types";
import { duplicateFileNames, planExportFiles } from "@/domain/exportPlan";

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

const options = {
  format: "srt" as const,
  variant: "bilingual" as const,
  bom: false,
  lineEnding: "lf" as const,
  prefix: "",
  includeReport: false,
};

const office = {
  projectId: "project-1",
  title: "夜明けのオフィス 第4話",
  cues: [cue({ id: "a" })],
};

describe("planExportFiles", () => {
  it("names one project without a title so the default name stays", () => {
    const files = planExportFiles([office], options);
    expect(files).toHaveLength(1);
    expect(files[0].fileName).toBe("japanese_chinese.srt");
    expect(files[0].contents).toContain("こんにちは。\n你好。");
  });

  it("prefixes the name with the user prefix", () => {
    const files = planExportFiles([office], { ...options, prefix: " EP01 " });
    expect(files[0].fileName).toBe("EP01.japanese_chinese.srt");
  });

  it("gives each project its own title in a batch", () => {
    const files = planExportFiles(
      [office, { projectId: "project-2", title: "第5話", cues: [cue({ id: "b", japanese: "はい" })] }],
      { ...options, prefix: "EP" },
    );
    expect(files.map((file) => file.fileName)).toEqual([
      "EP.夜明けのオフィス 第4話.japanese_chinese.srt",
      "EP.第5話.japanese_chinese.srt",
    ]);
  });

  it("builds an ASS script when that format is chosen", () => {
    const files = planExportFiles([office], { ...options, format: "ass" });
    expect(files[0].fileName).toBe("japanese_chinese.ass");
    expect(files[0].contents).toContain("[V4+ Styles]");
  });

  it("writes a Japanese-only transcript for the txt format", () => {
    const files = planExportFiles([office], { ...options, format: "txt", variant: "chinese" });
    expect(files[0].fileName).toBe("transcript.txt");
    expect(files[0].contents).toBe("こんにちは。\n");
  });

  it("adds one report per project when asked", () => {
    const files = planExportFiles([office], { ...options, includeReport: true });
    expect(files.map((file) => file.fileName)).toEqual([
      "japanese_chinese.srt",
      "report.txt",
    ]);
    expect(files[1].contents).toContain("字幕条数：1");
  });

  it("carries the chosen line ending into every file", () => {
    const files = planExportFiles([office], {
      ...options,
      lineEnding: "crlf",
      includeReport: true,
    });
    for (const file of files) {
      expect(file.contents).toContain("\r\n");
    }
  });
});

describe("duplicateFileNames", () => {
  it("reports names that would collide in one directory", () => {
    expect(
      duplicateFileNames([
        { fileName: "EP01.japanese.srt", contents: "", projectId: "a" },
        { fileName: "ep01.japanese.srt", contents: "", projectId: "b" },
      ]),
    ).toEqual(["ep01.japanese.srt"]);
    expect(
      duplicateFileNames([
        { fileName: "a.srt", contents: "", projectId: "a" },
        { fileName: "b.srt", contents: "", projectId: "b" },
      ]),
    ).toEqual([]);
  });
});
