import { describe, expect, it } from "vitest";
import type { SubtitleCue } from "@/domain/types";
import { buildPlainText, buildSrt, fileStem, subtitleFileName } from "@/domain/srt";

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

describe("buildSrt", () => {
  it("numbers cues from one and writes SRT timecodes", () => {
    const srt = buildSrt([
      cue({ id: "a" }),
      cue({ id: "b", order: 2, startMs: 1_200, endMs: 3_400, japanese: "元気ですか？" }),
    ]);
    expect(srt).toBe(
      "1\n00:00:00,000 --> 00:00:01,000\nこんにちは。\n\n" +
        "2\n00:00:01,200 --> 00:00:03,400\n元気ですか？\n",
    );
  });

  it("writes both languages on a bilingual cue", () => {
    const srt = buildSrt([cue({ id: "a" })], "bilingual");
    expect(srt).toContain("こんにちは。\n你好。");
  });

  it("skips cues without a translation in the chinese variant", () => {
    const srt = buildSrt(
      [cue({ id: "a", chinese: "  " }), cue({ id: "b", order: 2, chinese: "再见。" })],
      "chinese",
    );
    expect(srt).toContain("1\n00:00:00,000");
    expect(srt).toContain("再见。");
    expect(srt).not.toContain("2\n");
  });

  it("skips empty lines without leaving a numbering gap", () => {
    const srt = buildSrt([
      cue({ id: "a", japanese: "  " }),
      cue({ id: "b", order: 2, japanese: "はい" }),
    ]);
    expect(srt).toContain("1\n00:00:00,000");
    expect(srt).not.toContain("2\n");
  });

  it("adds a BOM only when asked", () => {
    expect(buildSrt([cue({ id: "a" })], "japanese", true).startsWith("\uFEFF")).toBe(true);
    expect(buildSrt([cue({ id: "a" })], "japanese").startsWith("\uFEFF")).toBe(false);
  });
});

describe("buildPlainText", () => {
  it("writes one recognized line per cue, in order", () => {
    const text = buildPlainText([
      cue({ id: "a" }),
      cue({ id: "b", order: 2, japanese: "  " }),
      cue({ id: "c", order: 3, japanese: "またね" }),
    ]);
    expect(text).toBe("こんにちは。\nまたね\n");
  });
});

describe("subtitleFileName", () => {
  it("uses the variant name with an optional prefix", () => {
    expect(subtitleFileName("bilingual", "")).toBe("japanese_chinese.srt");
    expect(subtitleFileName("chinese", " EP01 ")).toBe("EP01.chinese.srt");
  });
});

describe("fileStem", () => {
  it("removes path separators from a project title", () => {
    expect(fileStem(" 第4话 / 夜明け ")).toBe("第4话 夜明け");
    expect(fileStem("   ")).toBe("koesub");
  });
});
