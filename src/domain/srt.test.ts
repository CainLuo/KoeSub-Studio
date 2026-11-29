import { describe, expect, it } from "vitest";
import { buildSrt, subtitleFileName } from "@/domain/srt";
import type { SubtitleCue } from "@/domain/types";

function cue(input: Partial<SubtitleCue> & { id: string }): SubtitleCue {
  return {
    order: 1,
    startMs: 0,
    endMs: 1_000,
    japanese: "",
    chinese: "",
    status: "confirmed",
    issues: [],
    asrCandidates: [],
    ...input,
  };
}

const hello = cue({ id: "c-1", startMs: 0, endMs: 1_500, japanese: "こんにちは", chinese: "你好" });
const blank = cue({ id: "c-2", startMs: 1_600, endMs: 1_900, japanese: "   ", chinese: "" });
const bye = cue({ id: "c-3", startMs: 2_000, endMs: 3_000, japanese: "さようなら", chinese: "" });

describe("buildSrt", () => {
  it("skips blank cues and keeps the numbering contiguous", () => {
    expect(buildSrt([hello, blank, bye], "japanese")).toBe(
      "1\n00:00:00,000 --> 00:00:01,500\nこんにちは\n\n" +
        "2\n00:00:02,000 --> 00:00:03,000\nさようなら\n",
    );
  });

  it("emits only the requested language", () => {
    expect(buildSrt([hello], "chinese")).toBe(
      "1\n00:00:00,000 --> 00:00:01,500\n你好\n",
    );
  });

  it("joins both languages and drops a missing line instead of leaving a gap", () => {
    expect(buildSrt([hello], "bilingual")).toContain("こんにちは\n你好");
    expect(buildSrt([bye], "bilingual")).toContain("さようなら\n");
    expect(buildSrt([bye], "bilingual")).not.toContain("さようなら\n\n");
  });

  it("writes a BOM only when asked", () => {
    expect(buildSrt([hello], "japanese").startsWith("\uFEFF")).toBe(false);
    expect(buildSrt([hello], "japanese", true).startsWith("\uFEFF")).toBe(true);
  });
});

describe("subtitleFileName", () => {
  it("keeps the default name when the prefix is empty or blank", () => {
    expect(subtitleFileName("japanese", "")).toBe("japanese.srt");
    expect(subtitleFileName("bilingual", "   ")).toBe("japanese_chinese.srt");
  });

  it("prefixes the variant name, trimmed", () => {
    expect(subtitleFileName("chinese", " EP01 ")).toBe("EP01.chinese.srt");
  });
});
